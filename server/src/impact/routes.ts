/**
 * API cảnh báo ảnh hưởng theo không gian (P7-07).
 *
 * - `impact-rules`: Admin sửa, Read xem.
 * - `impact-flags`: Read xem; Write bấm "Đã xem" (`resolve`).
 * - `pulls/:number/impact`: dự báo của pull request, tính khi gọi, không lưu cờ.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { anonymousRateLimit } from '../auth/rateLimit.js';
import { authenticate, authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { requireVerifiedEmail } from '../auth/verified.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';
import { compareRefs } from '../read/compare.js';
import { resolveRef } from '../read/resolveRef.js';
import { snapshotOf } from '../read/snapshotCache.js';
import { findPull } from '../pulls/repository.js';

import { applyChanges, findImpacts } from './compute.js';
import { loadRules } from './service.js';

const MAX_RULES_PER_REPO = 100;
const MAX_FORECAST_ITEMS = 500;

const patternSchema = z
  .string()
  .trim()
  .min(1, 'Thiếu mẫu layer.')
  .max(100, 'Mẫu layer quá dài.')
  // eslint-disable-next-line no-control-regex
  .regex(/^[^\u0000-\u001f]*$/, 'Mẫu layer có ký tự không hợp lệ.');

const ruleSchema = z.object({
  sourcePattern: patternSchema,
  targetPattern: patternSchema,
  distance: z
    .number()
    .finite('Khoảng cách phải là số.')
    .min(0, 'Khoảng cách không được âm.')
    .max(1_000_000_000, 'Khoảng cách quá lớn.'),
});

const idSchema = z.object({ id: z.coerce.number().int().positive() });
const numberSchema = z.object({ number: z.coerce.number().int().positive() });

const flagsQuerySchema = z.object({
  ref: z.string().min(1).max(200).optional(),
  state: z.enum(['open', 'resolved', 'all']).default('open'),
  limit: z.coerce.number().int().min(1).max(5000).default(1000),
});

interface RuleRow {
  id: string;
  source_pattern: string;
  target_pattern: string;
  distance: number;
  created_at: Date;
  updated_at: Date;
}

interface FlagRow {
  id: string;
  rule_id: string | null;
  target_oid: string;
  target_layer: string | null;
  source_oid: string;
  source_layer: string | null;
  source_commit: string;
  distance: number;
  created_at: Date;
  resolved_commit: string | null;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolved_login: string | null;
}

function toRule(row: RuleRow, units: string): Record<string, unknown> {
  return {
    id: Number(row.id),
    sourcePattern: row.source_pattern,
    targetPattern: row.target_pattern,
    distance: Number(row.distance),
    units,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toFlag(row: FlagRow): Record<string, unknown> {
  return {
    id: Number(row.id),
    ruleId: row.rule_id === null ? null : Number(row.rule_id),
    targetOid: row.target_oid,
    targetLayer: row.target_layer,
    sourceOid: row.source_oid,
    sourceLayer: row.source_layer,
    sourceCommit: row.source_commit,
    distance: Number(row.distance),
    state: row.resolved_commit === null ? 'open' : 'resolved',
    createdAt: row.created_at.toISOString(),
    resolvedCommit: row.resolved_commit,
    resolvedAt: row.resolved_at === null ? null : row.resolved_at.toISOString(),
    resolvedBy:
      row.resolved_by === null
        ? null
        : { id: Number(row.resolved_by), login: row.resolved_login },
  };
}

const FLAG_SELECT = `SELECT f.id, f.rule_id, f.target_oid, f.target_layer, f.source_oid, f.source_layer,
                            f.source_commit, f.distance, f.created_at, f.resolved_commit, f.resolved_at,
                            f.resolved_by, a.login::text AS resolved_login
                       FROM impact_flags f
                       LEFT JOIN accounts a ON a.id = f.resolved_by`;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

async function repoUnits(pool: Pool, repoId: number): Promise<string> {
  const result = await pool.query<{ units: string }>('SELECT units FROM repos WHERE id = $1', [repoId]);
  return result.rows[0]?.units ?? 'm';
}

function requireRepo(req: RepoRequest): NonNullable<RepoRequest['repo']> {
  if (req.repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
  return req.repo;
}

/** Đăng ký nhóm route ảnh hưởng. */
export function impactRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos/:owner/:repo/impact-rules',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const units = await repoUnits(pool, repo.id);
      const rows = await pool.query<RuleRow>(
        `SELECT id, source_pattern, target_pattern, distance, created_at, updated_at
           FROM impact_rules WHERE repo_id = $1 ORDER BY id`,
        [repo.id],
      );
      res.json(rows.rows.map((row) => toRule(row, units)));
    },
  );

  router.post(
    '/repos/:owner/:repo/impact-rules',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'admin'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const body = parseOrThrow(ruleSchema, req.body);
      const count = await pool.query<{ n: string }>(
        'SELECT count(*)::text AS n FROM impact_rules WHERE repo_id = $1',
        [repo.id],
      );
      if (Number(count.rows[0]?.n ?? '0') >= MAX_RULES_PER_REPO) {
        throw new ApiError(422, 'validation_failed', `Mỗi kho bản vẽ có tối đa ${MAX_RULES_PER_REPO} quy tắc.`);
      }
      try {
        const inserted = await pool.query<RuleRow>(
          `INSERT INTO impact_rules (repo_id, source_pattern, target_pattern, distance, created_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, source_pattern, target_pattern, distance, created_at, updated_at`,
          [repo.id, body.sourcePattern, body.targetPattern, body.distance, req.user?.accountId ?? null],
        );
        const row = inserted.rows[0];
        if (row === undefined) throw new ApiError(500, 'internal', 'Không tạo được quy tắc.');
        res.status(201).json(toRule(row, await repoUnits(pool, repo.id)));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, 'conflict', 'Đã có quy tắc cùng cặp layer nguồn và layer phụ thuộc.');
        }
        throw error;
      }
    },
  );

  router.get(
    '/repos/:owner/:repo/impact-rules/:id',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const { id } = parseOrThrow(idSchema, req.params);
      const rows = await pool.query<RuleRow>(
        `SELECT id, source_pattern, target_pattern, distance, created_at, updated_at
           FROM impact_rules WHERE repo_id = $1 AND id = $2`,
        [repo.id, id],
      );
      const row = rows.rows[0];
      if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy quy tắc.');
      res.json(toRule(row, await repoUnits(pool, repo.id)));
    },
  );

  router.put(
    '/repos/:owner/:repo/impact-rules/:id',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'admin'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const { id } = parseOrThrow(idSchema, req.params);
      const body = parseOrThrow(ruleSchema, req.body);
      try {
        const updated = await pool.query<RuleRow>(
          `UPDATE impact_rules
              SET source_pattern = $3, target_pattern = $4, distance = $5, updated_at = now()
            WHERE repo_id = $1 AND id = $2
        RETURNING id, source_pattern, target_pattern, distance, created_at, updated_at`,
          [repo.id, id, body.sourcePattern, body.targetPattern, body.distance],
        );
        const row = updated.rows[0];
        if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy quy tắc.');
        res.json(toRule(row, await repoUnits(pool, repo.id)));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, 'conflict', 'Đã có quy tắc cùng cặp layer nguồn và layer phụ thuộc.');
        }
        throw error;
      }
    },
  );

  router.delete(
    '/repos/:owner/:repo/impact-rules/:id',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'admin'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const { id } = parseOrThrow(idSchema, req.params);
      const deleted = await pool.query('DELETE FROM impact_rules WHERE repo_id = $1 AND id = $2', [repo.id, id]);
      if ((deleted.rowCount ?? 0) === 0) throw new ApiError(404, 'not_found', 'Không tìm thấy quy tắc.');
      res.status(204).end();
    },
  );

  router.get(
    '/repos/:owner/:repo/impact-flags',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const query = parseOrThrow(flagsQuerySchema, req.query);
      const resolved = await resolveRef(pool, repo.id, query.ref, repo.defaultBranch);
      const snapshot = await snapshotOf(pool, repo.id, resolved.tree);

      const filter =
        query.state === 'open'
          ? 'AND f.resolved_commit IS NULL'
          : query.state === 'resolved'
            ? 'AND f.resolved_commit IS NOT NULL'
            : '';
      const rows = await pool.query<FlagRow>(
        `${FLAG_SELECT} WHERE f.repo_id = $1 ${filter} ORDER BY f.created_at DESC, f.id DESC`,
        [repo.id],
      );
      // Cờ đang mở chỉ tính cho object còn có mặt ở `ref` được xem.
      const flags = rows.rows
        .filter((row) => row.resolved_commit !== null || snapshot.objects[row.target_oid] !== undefined)
        .map(toFlag);
      res.json({ total: flags.length, flags: flags.slice(0, query.limit) });
    },
  );

  router.post(
    '/repos/:owner/:repo/impact-flags/:id/resolve',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'write'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      if (req.user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
      const { id } = parseOrThrow(idSchema, req.params);
      const head = await resolveRef(pool, repo.id, undefined, repo.defaultBranch);
      await pool.query(
        `UPDATE impact_flags
            SET resolved_commit = $3, resolved_by = $4, resolved_at = now()
          WHERE repo_id = $1 AND id = $2 AND resolved_commit IS NULL`,
        [repo.id, id, head.commit, req.user.accountId],
      );
      const rows = await pool.query<FlagRow>(`${FLAG_SELECT} WHERE f.repo_id = $1 AND f.id = $2`, [repo.id, id]);
      const row = rows.rows[0];
      if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy cờ.');
      res.json(toFlag(row));
    },
  );

  router.get(
    '/repos/:owner/:repo/pulls/:number/impact',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = requireRepo(req);
      const { number } = parseOrThrow(numberSchema, req.params);
      const pull = await findPull(pool, repo.id, number);
      if (pull === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');

      const empty = { applicable: false, count: 0, truncated: false, items: [] as unknown[] };
      // Chỉ cảnh báo khi PR đang mở vào nhánh mặc định.
      if (pull.state !== 'open' || pull.base_ref !== repo.defaultBranch) {
        res.json(empty);
        return;
      }
      const rules = await loadRules(pool, repo.id);
      if (rules.length === 0) {
        res.json({ ...empty, applicable: true });
        return;
      }

      let comparison;
      let base;
      try {
        comparison = await compareRefs(pool, repo.id, repo.defaultBranch, pull.base_ref, pull.head_ref);
        base = await resolveRef(pool, repo.id, pull.base_ref, repo.defaultBranch);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          res.json(empty);
          return;
        }
        throw error;
      }
      const baseSnapshot = await snapshotOf(pool, repo.id, base.tree);
      const targets = applyChanges(new Map(Object.entries(baseSnapshot.objects)), comparison.changes);
      const pairs = await findImpacts(pool, repo.id, rules, comparison.changes, targets);

      // Mỗi object đích một dòng (nguồn gần nhất).
      const byTarget = new Map<string, (typeof pairs)[number]>();
      for (const pair of pairs) {
        const existing = byTarget.get(pair.targetOid);
        if (existing === undefined || pair.distance < existing.distance) byTarget.set(pair.targetOid, pair);
      }
      const items = [...byTarget.values()].sort((a, b) =>
        a.distance !== b.distance ? a.distance - b.distance : a.targetOid < b.targetOid ? -1 : 1,
      );
      res.json({
        applicable: true,
        count: items.length,
        truncated: items.length > MAX_FORECAST_ITEMS,
        items: items.slice(0, MAX_FORECAST_ITEMS),
      });
    },
  );

  return router;
}


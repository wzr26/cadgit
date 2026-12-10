/**
 * API chủ sở hữu layer (P7-05, D48).
 *
 * Chỉ để cảnh báo: không route nào của task này (và không route ghi nào khác)
 * từ chối push hay merge vì quyền sở hữu layer.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { findUserByLogin } from '../accounts/repository.js';
import { authenticate, authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { withTransaction } from '../db.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { findTeam } from '../orgs/teams.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import {
  PATTERN_MAX_LENGTH,
  foreignLayersOf,
  loadRules,
  normalizePattern,
  type OwnerRule,
} from './owners.js';

const ownerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('user'), login: z.string().min(1).max(100) }),
  z.object({ kind: z.literal('team'), slug: z.string().min(1).max(100) }),
]);

const putSchema = z.object({
  owners: z.array(ownerSchema).min(1, 'Cần ít nhất một chủ.').max(50, 'Quá nhiều chủ.'),
});

const checkSchema = z.object({
  layers: z.array(z.string().min(1).max(PATTERN_MAX_LENGTH)).max(1000, 'Quá nhiều layer.'),
});

function ruleBody(rule: OwnerRule): {
  pattern: string;
  owners: Array<{ kind: 'user' | 'team'; id: number; name: string }>;
} {
  return {
    pattern: rule.pattern,
    owners: rule.owners.map((owner) => ({ kind: owner.kind, id: owner.id, name: owner.name })),
  };
}

function patternParam(raw: unknown): string {
  const pattern = normalizePattern(String(raw ?? ''));
  if (pattern === null) {
    throw new ApiError(422, 'validation_failed', 'Mẫu layer không hợp lệ.', {
      fields: [{ path: 'pattern', message: 'Mẫu chỉ được có một dấu * và phải ở cuối.' }],
    });
  }
  return pattern;
}

/** Route chủ sở hữu layer. */
export function layerOwnerRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos/:owner/:repo/layer-owners',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      res.json((await loadRules(pool, repo.id)).map(ruleBody));
    },
  );

  router.post(
    '/repos/:owner/:repo/layer-owners/check',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined || req.user === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      const body = parseOrThrow(checkSchema, req.body);
      const rules = await loadRules(pool, repo.id);
      const keys = body.layers.map((name) => normalizePattern(name.replaceAll('*', '')) ?? '').filter(Boolean);
      const foreign = foreignLayersOf(rules, req.user.accountId, keys);
      res.json({ layers: foreign.map((item) => ({ layer: item.layer, owners: item.ownerSummary })) });
    },
  );

  router.get(
    '/repos/:owner/:repo/layer-owners/:pattern',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const pattern = patternParam(req.params.pattern);
      const rule = (await loadRules(pool, repo.id)).find((item) => item.pattern === pattern);
      if (rule === undefined) throw new ApiError(404, 'not_found', 'Mẫu layer chưa có chủ.');
      res.json(ruleBody(rule));
    },
  );

  router.put(
    '/repos/:owner/:repo/layer-owners/:pattern',
    authenticate(pool),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const pattern = patternParam(req.params.pattern);
      const body = parseOrThrow(putSchema, req.body);

      const resolved = new Map<string, { kind: 'user' | 'team'; id: number }>();
      for (const owner of body.owners) {
        if (owner.kind === 'user') {
          const user = await findUserByLogin(pool, owner.login);
          if (user === undefined) {
            throw new ApiError(422, 'validation_failed', 'Người dùng chưa có tài khoản.', {
              fields: [{ path: 'owners', message: `Không có người dùng ${owner.login}.` }],
            });
          }
          resolved.set(`user:${user.id}`, { kind: 'user', id: user.id });
        } else {
          const team =
            repo.orgId === null ? undefined : await findTeam(pool, repo.orgId, owner.slug);
          if (team === undefined) {
            throw new ApiError(422, 'validation_failed', 'Team không thuộc tổ chức sở hữu kho bản vẽ.', {
              fields: [{ path: 'owners', message: `Không có team ${owner.slug} trong tổ chức.` }],
            });
          }
          resolved.set(`team:${team.id}`, { kind: 'team', id: team.id });
        }
      }

      await withTransaction(pool, async (client) => {
        await client.query('DELETE FROM layer_owners WHERE repo_id = $1 AND pattern = $2', [
          repo.id,
          pattern,
        ]);
        for (const owner of resolved.values()) {
          await client.query(
            'INSERT INTO layer_owners (repo_id, pattern, owner_kind, owner_id) VALUES ($1, $2, $3, $4)',
            [repo.id, pattern, owner.kind, owner.id],
          );
        }
      });
      const rule = (await loadRules(pool, repo.id)).find((item) => item.pattern === pattern);
      if (rule === undefined) throw new ApiError(500, 'internal_error', 'Không đọc lại được quy tắc.');
      res.json(ruleBody(rule));
    },
  );

  router.delete(
    '/repos/:owner/:repo/layer-owners/:pattern',
    authenticate(pool),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const pattern = patternParam(req.params.pattern);
      const result = await pool.query(
        'DELETE FROM layer_owners WHERE repo_id = $1 AND pattern = $2',
        [repo.id, pattern],
      );
      if ((result.rowCount ?? 0) === 0) throw new ApiError(404, 'not_found', 'Mẫu layer chưa có chủ.');
      res.status(204).end();
    },
  );

  return router;
}

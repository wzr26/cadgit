/**
 * API pull request (P7-01).
 *
 * Mọi route dưới `/repos/:owner/:repo/pulls` đi qua `repoAccess`; repo private
 * mà người gọi không có Read trả 404. Không có route bình luận (P7-04).
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { anonymousRateLimit } from '../auth/rateLimit.js';
import { authenticate, authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { requireVerifiedEmail } from '../auth/verified.js';
import { withTransaction } from '../db.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { permissionRank } from '../permissions/levels.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';
import { writeEvent } from '../git/events.js';
import { compareRefs } from '../read/compare.js';
import { listRules } from '../protection/repository.js';
import { ruleFor } from '../protection/rules.js';

import { executeMerge, planMerge, resolveBranch, type MergePlan } from './merge.js';
import {
  findPull,
  insertPull,
  isUniqueViolation,
  listPulls,
  lockPull,
  markMerged,
  toPullBody,
  updatePull,
  type PullConflict,
  type PullExtra,
  type PullRow,
} from './repository.js';

const openSchema = z.object({
  title: z.string().min(1, 'Thiếu tiêu đề.').max(200, 'Tiêu đề quá dài.'),
  body: z.string().max(20000, 'Mô tả quá dài.').optional(),
  head: z.string().min(1, 'Thiếu nhánh nguồn.').max(200),
  base: z.string().min(1, 'Thiếu nhánh đích.').max(200),
});

const patchSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  body: z.string().max(20000).nullable().optional(),
  state: z.enum(['open', 'closed']).optional(),
});

const listQuerySchema = z.object({
  state: z.enum(['open', 'closed', 'merged', 'all']).default('open'),
});

const numberSchema = z.object({
  number: z.coerce.number().int().positive(),
});

/** Bỏ tiền tố `refs/heads/` để lưu tên nhánh thuần. */
function branchName(value: string): string {
  return value.startsWith('refs/heads/') ? value.slice('refs/heads/'.length) : value;
}

function requireUser(req: RepoRequest): { accountId: number; login: string; isSiteAdmin: boolean } {
  if (req.user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
  return {
    accountId: req.user.accountId,
    login: req.user.login,
    isSiteAdmin: req.user.isSiteAdmin,
  };
}

/**
 * Tính các trường động của PR. Nhánh đã xóa sau khi mở PR thì `mergeable = null`.
 */
async function pullExtra(
  pool: Pool,
  repoId: number,
  defaultBranch: string,
  row: PullRow,
  detailed: boolean,
): Promise<PullExtra> {
  if (row.state === 'merged') return { mergeable: null };
  // Danh sách không tính mergeable cho PR đã đóng (P7-02, review P7-01 mục 2).
  if (row.state === 'closed' && !detailed) return { mergeable: null };

  // Thả kết nối trước khi compareRefs lấy kết nối khác (review P7-01 mục 3).
  const extra = await mergeInfo(pool, repoId, row, detailed);
  if (extra === undefined) return { mergeable: null };
  if (detailed) {
    const comparison = await compareRefs(pool, repoId, defaultBranch, row.base_ref, row.head_ref);
    extra.changes = comparison.changes;
  }
  return extra;
}

/** Tối đa 50 xung đột, theo thứ tự của `planMerge` (P7-02a, dùng chung với lỗi 409). */
function toPullConflicts(conflicts: MergePlan['conflicts']): PullConflict[] {
  return conflicts.slice(0, 50).map((conflict) => ({
    oid: conflict.oid,
    layer: conflict.layer,
    kind: conflict.kind,
  }));
}

/**
 * Tính mergeable, ahead, behind; `undefined` khi nhánh đã bị xóa. Chỉ chi tiết PR
 * (`detailed`) mới có `conflicts`, và chỉ khi có xung đột.
 */
async function mergeInfo(
  pool: Pool,
  repoId: number,
  row: PullRow,
  detailed: boolean,
): Promise<PullExtra | undefined> {
  const client = await pool.connect();
  try {
    let base;
    let head;
    try {
      base = await resolveBranch(client, repoId, row.base_ref);
      head = await resolveBranch(client, repoId, row.head_ref);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    }
    const plan = await planMerge(client, repoId, base, head);
    const info: PullExtra = {
      mergeable: plan.conflicts.length === 0,
      ahead: plan.ahead,
      behind: plan.behind,
    };
    if (detailed && plan.conflicts.length > 0) info.conflicts = toPullConflicts(plan.conflicts);
    return info;
  } finally {
    client.release();
  }
}

/** Đăng ký nhóm route pulls. */
export function pullsRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos/:owner/:repo/pulls',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const query = parseOrThrow(listQuerySchema, req.query);
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const rows = await listPulls(pool, repo.id, query.state);
      const result = await Promise.all(
        rows.map(async (row) => toPullBody(row, await pullExtra(pool, repo.id, repo.defaultBranch, row, false))),
      );
      res.json(result);
    },
  );

  router.post(
    '/repos/:owner/:repo/pulls',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'write'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const user = requireUser(req);
      const body = parseOrThrow(openSchema, req.body);
      const head = branchName(body.head);
      const base = branchName(body.base);
      if (head === base || head.length === 0 || base.length === 0) {
        throw new ApiError(422, 'validation_failed', 'Hai nhánh phải tồn tại và khác nhau.', {
          fields: [{ path: 'head/base', message: 'Hai nhánh phải khác nhau.' }],
        });
      }

      const row = await withTransaction(pool, async (client) => {
        const baseHead = await resolveBranch(client, repo.id, base);
        const headHead = await resolveBranch(client, repo.id, head);
        if (baseHead.commit === headHead.commit) {
          throw new ApiError(422, 'validation_failed', 'Hai nhánh đang trỏ cùng một commit.', {
            fields: [{ path: 'head', message: 'Hai nhánh phải có nội dung khác nhau.' }],
          });
        }
        const created = await insertPull(client, {
          repoId: repo.id,
          authorId: user.accountId,
          title: body.title,
          body: body.body ?? null,
          head,
          base,
        });
        await writeEvent(client, {
          repoId: repo.id,
          type: 'pull_open',
          actorId: user.accountId,
          ref: `refs/heads/${head}`,
          data: { number: created.number, title: created.title, head, base },
        });
        return created;
      });
      res.status(201).json(toPullBody(row, await pullExtra(pool, repo.id, repo.defaultBranch, row, false)));
    },
  );

  router.get(
    '/repos/:owner/:repo/pulls/:number',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const { number } = parseOrThrow(numberSchema, req.params);
      const row = await findPull(pool, repo.id, number);
      if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');
      res.json(toPullBody(row, await pullExtra(pool, repo.id, repo.defaultBranch, row, true)));
    },
  );

  router.patch(
    '/repos/:owner/:repo/pulls/:number',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const user = requireUser(req);
      const { number } = parseOrThrow(numberSchema, req.params);
      const patch = parseOrThrow(patchSchema, req.body);
      const row = await findPull(pool, repo.id, number);
      if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');

      // Người tạo có thể sửa PR của mình; sửa của người khác cần Triage.
      if (row.author_id !== user.accountId && permissionRank(req.permission ?? null) < permissionRank('triage')) {
        throw new ApiError(403, 'forbidden', 'Không đủ quyền sửa pull request này.', {
          required: 'triage',
        });
      }
      if (row.state === 'merged' && patch.state !== undefined) {
        throw new ApiError(422, 'validation_failed', 'Pull request đã merge không thể đóng hoặc mở lại.', {
          fields: [{ path: 'state', message: 'PR đã merge.' }],
        });
      }

      try {
        const updated = await withTransaction(pool, async (client) => {
          await updatePull(client, row.id, {
            title: patch.title,
            body: patch.body,
            state: patch.state,
          });
          return findPull(client, repo.id, number);
        });
        if (updated === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');
        res.json(toPullBody(updated));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiError(409, 'conflict', 'Đã có pull request mở cùng cặp nhánh này.');
        }
        throw error;
      }
    },
  );

  router.post(
    '/repos/:owner/:repo/pulls/:number/merge',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'write'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const user = requireUser(req);
      const { number } = parseOrThrow(numberSchema, req.params);
      const asSiteAdmin =
        user.isSiteAdmin && (req.sources ?? []).every((source) => source === 'site-admin');

      const updated = await withTransaction(pool, async (client) => {
        const row = await lockPull(client, repo.id, number);
        if (row === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');
        if (row.state !== 'open') {
          throw new ApiError(422, 'validation_failed', 'Pull request đã đóng hoặc đã merge.', {
            fields: [{ path: 'state', message: 'Chỉ merge được PR đang mở.' }],
          });
        }

        // P7-03: quy tắc của nhánh đích có yêu cầu lượt duyệt thì không merge.
        // Chưa có tính năng duyệt (review) nên mọi giá trị > 0 đều không đạt được.
        const rule = ruleFor(await listRules(client, repo.id), row.base_ref);
        if (rule !== undefined && rule.requiredApprovals > 0) {
          throw new ApiError(403, 'protected_branch', `Nhánh cần ${rule.requiredApprovals} lượt duyệt trước khi merge; tính năng duyệt chưa có nên chưa merge được.`, {
            pattern: rule.pattern,
            requiredApprovals: rule.requiredApprovals,
            reason: 'approvals_required',
          });
        }

        const baseHead = await resolveBranch(client, repo.id, row.base_ref);
        const headHead = await resolveBranch(client, repo.id, row.head_ref);
        const plan = await planMerge(client, repo.id, baseHead, headHead);
        if (plan.conflicts.length > 0) {
          throw new ApiError(409, 'merge_conflict', 'Pull request có xung đột, hãy pull về giải trong AutoCAD.', {
            conflicts: toPullConflicts(plan.conflicts),
            count: plan.conflicts.length,
          });
        }

        let mergeCommit: string;
        if (plan.upToDate) {
          mergeCommit = baseHead.commit;
          await writeEvent(client, {
            repoId: repo.id,
            type: 'pull_merge',
            actorId: user.accountId,
            ref: baseHead.refName,
            data: { number, head: row.head_ref, base: row.base_ref, mergeCommit, fastForward: false },
          });
        } else {
          const merged = await executeMerge(client, {
            repoId: repo.id,
            number,
            head: row.head_ref,
            base: row.base_ref,
            defaultBranch: repo.defaultBranch,
            plan,
            baseHead,
            headHead,
            userId: user.accountId,
            userName: user.login,
            asSiteAdmin,
          });
          mergeCommit = merged.mergeCommit;
        }

        await markMerged(client, row.id, mergeCommit, user.accountId);
        return findPull(client, repo.id, number);
      });

      if (updated === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy pull request.');
      res.json(toPullBody(updated, { mergeable: null }));
    },
  );

  return router;
}

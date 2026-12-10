/**
 * Theo dõi layer (P7-06): mỗi người theo dõi các mẫu layer của một kho. Chỉ chủ
 * tài khoản đọc và ghi mẫu của mình; cần quyền Read vào kho.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';

import { authenticate, type RouteOptions } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import { normalizePattern } from './owners.js';

/** Số mẫu tối đa một người theo dõi trong một kho. */
export const MAX_SUBSCRIPTIONS_PER_REPO = 200;

interface Row {
  readonly pattern: string;
  readonly created_at: Date;
}

function body(row: Row): { pattern: string; createdAt: string } {
  return { pattern: row.pattern, createdAt: row.created_at.toISOString() };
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

/** Route theo dõi layer. */
export function layerSubscriptionRoutes(pool: Pool, _options: RouteOptions): Router {
  const router = Router();

  const context = (req: RepoRequest): { repoId: number; userId: number } => {
    if (req.repo === undefined || req.user === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
    }
    return { repoId: req.repo.id, userId: req.user.accountId };
  };

  router.get(
    '/repos/:owner/:repo/layer-subscriptions',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const { repoId, userId } = context(req);
      const result = await pool.query<Row>(
        'SELECT pattern, created_at FROM layer_subscriptions WHERE repo_id = $1 AND user_id = $2 ORDER BY pattern',
        [repoId, userId],
      );
      res.json(result.rows.map(body));
    },
  );

  router.get(
    '/repos/:owner/:repo/layer-subscriptions/:pattern',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const { repoId, userId } = context(req);
      const pattern = patternParam(req.params.pattern);
      const result = await pool.query<Row>(
        'SELECT pattern, created_at FROM layer_subscriptions WHERE repo_id = $1 AND user_id = $2 AND pattern = $3',
        [repoId, userId, pattern],
      );
      const row = result.rows[0];
      if (row === undefined) throw new ApiError(404, 'not_found', 'Bạn chưa theo dõi mẫu layer này.');
      res.json(body(row));
    },
  );

  router.put(
    '/repos/:owner/:repo/layer-subscriptions/:pattern',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const { repoId, userId } = context(req);
      const pattern = patternParam(req.params.pattern);
      const count = await pool.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM layer_subscriptions WHERE repo_id = $1 AND user_id = $2 AND pattern <> $3',
        [repoId, userId, pattern],
      );
      if (Number(count.rows[0]?.count ?? '0') >= MAX_SUBSCRIPTIONS_PER_REPO) {
        throw new ApiError(422, 'validation_failed', 'Theo dõi quá nhiều mẫu layer trong kho này.', {
          fields: [{ path: 'pattern', message: `Tối đa ${MAX_SUBSCRIPTIONS_PER_REPO} mẫu.` }],
        });
      }
      const result = await pool.query<Row>(
        `INSERT INTO layer_subscriptions (user_id, repo_id, pattern) VALUES ($1, $2, $3)
           ON CONFLICT (user_id, repo_id, pattern) DO UPDATE SET pattern = EXCLUDED.pattern
         RETURNING pattern, created_at`,
        [userId, repoId, pattern],
      );
      const row = result.rows[0];
      if (row === undefined) throw new ApiError(500, 'internal_error', 'Không ghi được theo dõi.');
      res.json(body(row));
    },
  );

  // Xóa là idempotent: bỏ theo dõi mẫu chưa theo dõi cũng trả 204.
  router.delete(
    '/repos/:owner/:repo/layer-subscriptions/:pattern',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const { repoId, userId } = context(req);
      const pattern = patternParam(req.params.pattern);
      await pool.query(
        'DELETE FROM layer_subscriptions WHERE repo_id = $1 AND user_id = $2 AND pattern = $3',
        [repoId, userId, pattern],
      );
      res.status(204).end();
    },
  );

  return router;
}

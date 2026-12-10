/**
 * Sự kiện của repo — `GET …/events` (P3-10).
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

const eventsQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** Tạo router sự kiện. */
export function eventsRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos/:owner/:repo/events',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(eventsQuerySchema, req.query);

      const limit = query.limit ?? 30;
      const result = await pool.query<{
        id: number;
        type: string;
        actor_id: number | null;
        actor_login: string | null;
        actor_display_name: string | null;
        at: Date;
        ref: string | null;
        data: Record<string, unknown> | null;
      }>(
        `SELECT e.id, e.type, e.actor_id, e.at, e.ref, e.data,
                a.login::text AS actor_login, a.display_name AS actor_display_name
           FROM events e
           LEFT JOIN accounts a ON a.id = e.actor_id
          WHERE e.repo_id = $1 AND ($2::bigint IS NULL OR e.id < $2)
          ORDER BY e.id DESC
          LIMIT $3`,
        [repo.id, query.before ?? null, limit],
      );

      const items = result.rows.map((row) => ({
        id: row.id,
        type: row.type,
        ...(row.actor_id === null
          ? {}
          : {
              actor: {
                id: row.actor_id,
                login: row.actor_login,
                name: row.actor_display_name ?? row.actor_login ?? '',
              },
            }),
        at: row.at.toISOString(),
        ref: row.ref,
        ...(row.data !== null ? { data: row.data } : {}),
      }));

      res.json(items);
    },
  );

  return router;
}

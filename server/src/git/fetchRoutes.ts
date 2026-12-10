/**
 * Route `POST …/git/fetch` — `spec/protocol.md` §5.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import { DEFAULT_MAX_BYTES, MAX_MAX_BYTES, planFetch } from './fetchPlanner.js';

const fetchSchema = z.object({
  want: z.array(z.string()).default([]),
  have: z.array(z.string()).default([]),
  maxBytes: z.number().int().min(1).max(MAX_MAX_BYTES).optional(),
});

/** Tạo router fetch. */
export function fetchRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.post(
    '/repos/:owner/:repo/git/fetch',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const body = parseOrThrow(fetchSchema, req.body);

      const result = await planFetch(pool, repo.id, {
        want: body.want,
        have: body.have,
        maxBytes: body.maxBytes ?? DEFAULT_MAX_BYTES,
      });

      res.json({
        objects: result.objects,
        commits: result.commits,
        complete: result.complete,
      });
    },
  );

  return router;
}

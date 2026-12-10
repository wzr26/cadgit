/**
 * API bảo vệ nhánh (P7-03): `GET` (Read), `PUT` và `DELETE` (Admin).
 *
 * Mọi route dưới `/repos/:owner/:repo` đi qua `repoAccess`; repo private mà
 * người gọi không có Read trả 404. Mẫu nhánh nằm trong path và được mã hóa URL
 * (ví dụ `release%2F*` cho `release/*`).
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { authenticate, authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import { deleteRule, findRule, listRules, upsertRule } from './repository.js';
import { patternProblem, type ProtectionRule } from './rules.js';

const putSchema = z.object({
  requirePullRequest: z.boolean(),
  requiredApprovals: z.number().int().min(0).max(100).default(0),
});

function toBody(rule: ProtectionRule): Record<string, unknown> {
  return {
    pattern: rule.pattern,
    requirePullRequest: rule.requirePullRequest,
    requiredApprovals: rule.requiredApprovals,
  };
}

function checkedPattern(raw: unknown): string {
  const pattern = String(raw ?? '');
  const problem = patternProblem(pattern);
  if (problem !== null) {
    throw new ApiError(422, 'validation_failed', problem, {
      fields: [{ path: 'pattern', message: problem }],
    });
  }
  return pattern;
}

/** Đăng ký route bảo vệ nhánh. */
export function protectionRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos/:owner/:repo/branch-protection',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const rules = await listRules(pool, repo.id);
      res.json(rules.map(toBody));
    },
  );

  router.get(
    '/repos/:owner/:repo/branch-protection/:pattern',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const pattern = checkedPattern(req.params.pattern);
      const rule = await findRule(pool, repo.id, pattern);
      if (rule === undefined) throw new ApiError(404, 'not_found', 'Chưa có quy tắc cho mẫu nhánh này.');
      res.json(toBody(rule));
    },
  );

  router.put(
    '/repos/:owner/:repo/branch-protection/:pattern',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const pattern = checkedPattern(req.params.pattern);
      const body = parseOrThrow(putSchema, req.body);
      await upsertRule(pool, repo.id, {
        pattern,
        requirePullRequest: body.requirePullRequest,
        requiredApprovals: body.requiredApprovals,
      });
      res.json(toBody({ pattern, requirePullRequest: body.requirePullRequest, requiredApprovals: body.requiredApprovals }));
    },
  );

  router.delete(
    '/repos/:owner/:repo/branch-protection/:pattern',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const pattern = checkedPattern(req.params.pattern);
      const removed = await deleteRule(pool, repo.id, pattern);
      if (!removed) throw new ApiError(404, 'not_found', 'Chưa có quy tắc cho mẫu nhánh này.');
      res.status(204).end();
    },
  );

  return router;
}

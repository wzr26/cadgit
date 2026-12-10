/**
 * Route repo, cộng tác viên và quyền của team.
 *
 * Mọi route dưới `/repos/:owner/:repo` đi qua `repoAccess` — **không** kiểm tra
 * quyền rải rác trong từng route.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { countPersonalRepos, findUserByLogin } from '../accounts/repository.js';
import { authenticate, authenticateOptional, type AuthenticatedRequest, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { requireVerifiedEmail } from '../auth/verified.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { findOrg, listOrgsForUser, orgRole } from '../orgs/repository.js';
import { findTeam } from '../orgs/teams.js';
import { effectivePermission } from '../permissions/effective.js';
import { permissionRank, type Permission } from '../permissions/levels.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';
import { georefSchema, validateGeoref } from '../read/georef.js';
import { writeEvent } from '../git/events.js';

import {
  listCollaborators,
  removeCollaborator,
  removeTeamAccess,
  setCollaborator,
  setTeamAccess,
} from './collaborators.js';
import {
  createRepo,
  deleteRepo,
  findRepoByFullName,
  findRepoById,
  listOrgRepos,
  listReposWithPermission,
  listTeamRepos,
  updateRepo,
  type RepoRow,
  type Units,
} from './repository.js';

const REPO_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const UNITS = ['mm', 'cm', 'm', 'km', 'in', 'ft'] as const;

const listReposQuerySchema = z.object({
  q: z.string().optional(),
  owner: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const createRepoSchema = z.object({
  name: z.string().min(1, 'Thiếu tên kho bản vẽ.'),
  description: z.string().max(500, 'Mô tả quá dài.').optional(),
  visibility: z.enum(['private', 'public']).default('private'),
  units: z.enum(UNITS, { message: 'Đơn vị bản vẽ không hợp lệ.' }),
});

const patchRepoSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500, 'Mô tả quá dài.').optional(),
  visibility: z.enum(['private', 'public']).optional(),
  defaultBranch: z.string().min(1).max(100).optional(),
  units: z.enum(UNITS).optional(),
  georef: z.union([georefSchema, z.null()]).optional(),
});

const collaboratorSchema = z.object({
  permission: z.enum(['read', 'triage', 'write', 'maintain', 'admin']),
  outsideCollaborator: z.boolean().optional(),
});

const teamAccessSchema = z.object({
  permission: z.enum(['read', 'triage', 'write', 'maintain', 'admin']),
});

function requireUser(req: AuthenticatedRequest): { accountId: number; isSiteAdmin: boolean } {
  if (req.user === undefined) {
    throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
  }
  return { accountId: req.user.accountId, isSiteAdmin: req.user.isSiteAdmin };
}

function toRepoBody(repo: RepoRow, permission: Permission | null | undefined): Record<string, unknown> {
  return {
    id: repo.id,
    owner: { id: repo.ownerId, login: repo.owner, kind: repo.ownerKind },
    name: repo.name,
    fullName: `${repo.owner}/${repo.name}`,
    ...(repo.description !== null ? { description: repo.description } : {}),
    visibility: repo.visibility,
    defaultBranch: repo.defaultBranch,
    units: repo.units,
    georef: repo.georef,
    createdAt: repo.createdAt.toISOString(),
    ...(permission !== undefined && permission !== null ? { myPermission: permission } : {}),
    empty: repo.empty,
  };
}

/** Đòi mức quyền tối thiểu (dùng khi mức phụ thuộc nội dung body). */
function requireLevel(req: RepoRequest, min: Permission): void {
  const current = req.permission ?? null;
  if (permissionRank(current) < permissionRank(min)) {
    throw new ApiError(403, 'forbidden', 'Không đủ quyền cho thao tác này.', { required: min });
  }
}

/** Nạp tổ chức và kiểm tra quyền Owner (hoặc site admin). */
async function requireOrgOwner(
  pool: Pool,
  req: AuthenticatedRequest,
): Promise<{ id: number; login: string }> {
  const user = requireUser(req);
  const org = await findOrg(pool, String(req.params.org ?? ''));
  if (org === undefined) {
    throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
  }
  const role = await orgRole(pool, org.id, user.accountId);
  if (role !== 'owner' && !user.isSiteAdmin) {
    throw new ApiError(403, 'forbidden', 'Cần quyền Owner của tổ chức.');
  }
  return { id: org.id, login: org.login };
}

/** Tạo router repo. */
export function repoRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get(
    '/repos',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user;
      const query = parseOrThrow(listReposQuerySchema, req.query);
      let repos = await listReposWithPermission(pool, user?.accountId ?? null, user?.isSiteAdmin ?? false);
      if (query.owner !== undefined && query.owner.trim() !== '') {
        const wanted = query.owner.trim().toLowerCase();
        repos = repos.filter(entry => entry.repo.owner.toLowerCase() === wanted);
      }
      if (query.q !== undefined && query.q.trim() !== '') {
        const needle = query.q.trim().toLowerCase();
        repos = repos.filter(entry =>
          `${entry.repo.owner}/${entry.repo.name}`.toLowerCase().includes(needle),
        );
      }
      res.json(
        repos
          .slice(0, query.limit ?? 50)
          .map((entry) => toRepoBody(entry.repo, entry.permission)),
      );
    },
  );

  router.post('/repos', authenticate(pool), requireVerifiedEmail(pool), async (req: AuthenticatedRequest, res: Response) => {
    requireUser(req);
    const body = parseOrThrow(createRepoSchema, req.body);
    if (!REPO_NAME_PATTERN.test(body.name)) {
      throw new ApiError(422, 'validation_failed', 'Tên kho bản vẽ không hợp lệ.', {
        fields: [{ path: 'name', message: 'Tên kho bản vẽ không hợp lệ.' }],
      });
    }
    const account = await findUserByLogin(pool, req.user?.login ?? '');
    if (account === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản.');
    }
    // Hạn mức repo cá nhân (site admin miễn).
    if (!account.isSiteAdmin) {
      const owned = await countPersonalRepos(pool, account.id);
      const limit = account.repoLimit ?? options.newAccountRepoLimit;
      if (owned >= limit) {
        throw new ApiError(422, 'validation_failed', 'Tài khoản đã đạt hạn mức kho bản vẽ. Liên hệ site admin để nâng hạn mức.', {
          limit,
        });
      }
    }
    if (!account.isSiteAdmin) {
      const owned = await countPersonalRepos(pool, account.id);
      const limit = account.repoLimit ?? options.newAccountRepoLimit;
      if (owned >= limit) {
        throw new ApiError(422, 'validation_failed', 'Tài khoản đã đạt hạn mức kho bản vẽ. Liên hệ site admin để nâng hạn mức.', {
          limit,
        });
      }
    }
    const created = await createRepo(pool, {
      ownerId: account.id,
      ownerKind: 'user',
      name: body.name,
      description: body.description,
      visibility: body.visibility,
      units: body.units as Units,
      orgId: null,
    });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Tên kho bản vẽ đã tồn tại.');
    }
    res.status(201).json(toRepoBody(created, 'admin'));
  });

  router.get('/orgs/:org/repos', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = requireUser(req);
    const org = await findOrg(pool, String(req.params.org ?? ''));
    if (org === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
    }
    const role = await orgRole(pool, org.id, user.accountId);
    if (role === null && !user.isSiteAdmin) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
    }
    const repos = await listOrgRepos(pool, org.id);
    const result = [];
    for (const repo of repos) {
      const effective = await effectivePermission(pool, user.accountId, repo.id, user.isSiteAdmin);
      result.push(toRepoBody(repo, effective.permission));
    }
    res.json(result);
  });

  router.post('/orgs/:org/repos', authenticate(pool), requireVerifiedEmail(pool), async (req: AuthenticatedRequest, res: Response) => {
    const org = await requireOrgOwner(pool, req);
    const body = parseOrThrow(createRepoSchema, req.body);
    if (!REPO_NAME_PATTERN.test(body.name)) {
      throw new ApiError(422, 'validation_failed', 'Tên kho bản vẽ không hợp lệ.', {
        fields: [{ path: 'name', message: 'Tên kho bản vẽ không hợp lệ.' }],
      });
    }
    const created = await createRepo(pool, {
      ownerId: org.id,
      ownerKind: 'org',
      name: body.name,
      description: body.description,
      visibility: body.visibility,
      units: body.units as Units,
      orgId: org.id,
    });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Tên kho bản vẽ đã tồn tại.');
    }
    res.status(201).json(toRepoBody(created, 'admin'));
  });

  // ---------------------------------------------------------------- repo
  router.get(
    '/repos/:owner/:repo',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = await findRepoByFullName(
        pool,
        String(req.params.owner ?? ''),
        String(req.params.repo ?? ''),
      );
      if (repo === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      res.json(toRepoBody(repo, req.permission ?? null));
    },
  );

  router.get(
    '/repos/:owner/:repo/permission',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      // `spec/openapi.yaml`: `{permission, sources}`; `sources` thuoc enum
      // [owner, org-owner, site-admin, org-base, team, collaborator, public].
      res.json({ permission: req.permission ?? null, sources: req.sources ?? [] });
    },
  );

  router.patch(
    '/repos/:owner/:repo',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const body = parseOrThrow(patchRepoSchema, req.body);
      if (body.units !== undefined) {
        throw new ApiError(422, 'validation_failed', 'Không thể đổi đơn vị bản vẽ.', {
          fields: [{ path: 'units', message: 'Đơn vị bản vẽ không đổi được.' }],
        });
      }
      // Mo ta / georeference can Maintain; doi ten / visibility / default branch can Admin.
      if (body.description !== undefined || body.georef !== undefined) requireLevel(req, 'maintain');
      if (body.name !== undefined || body.visibility !== undefined || body.defaultBranch !== undefined) {
        requireLevel(req, 'admin');
      }
      const repo = req.repo;
      if (repo === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      if (body.georef !== undefined && body.georef !== null) {
        await validateGeoref(pool, body.georef);
      }
      await updateRepo(pool, repo.id, {
        name: body.name,
        description: body.description,
        visibility: body.visibility,
        defaultBranch: body.defaultBranch,
        georef: body.georef,
      });
      const changes: Record<string, unknown> = {};
      if (body.name !== undefined) changes.name = body.name;
      if (body.visibility !== undefined) changes.visibility = body.visibility;
      if (body.defaultBranch !== undefined) changes.defaultBranch = body.defaultBranch;
      if (body.georef !== undefined) changes.georef = body.georef;
      if (Object.keys(changes).length > 0) {
        await writeEvent(pool, {
          repoId: repo.id,
          type: 'repo_update',
          actorId: req.user?.accountId ?? null,
          data: changes,
        });
      }
      const updated = await findRepoById(pool, repo.id);
      if (updated === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      res.json(toRepoBody(updated, req.permission ?? null));
    },
  );

  router.delete(
    '/repos/:owner/:repo',
    authenticate(pool),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      const expected = `${repo.owner}/${repo.name}`.toLowerCase();
      const confirm = String(req.query.confirm ?? '').toLowerCase();
      if (confirm !== expected) {
        throw new ApiError(422, 'validation_failed', 'Tham số `confirm` phải trùng `owner/repo`.', {
          fields: [{ path: 'confirm', message: 'Phải trùng owner/repo.' }],
        });
      }
      await deleteRepo(pool, repo.id);
      res.status(204).end();
    },
  );

  // ---------------------------------------------------------------- collaborator
  router.get(
    '/repos/:owner/:repo/collaborators',
    authenticate(pool),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const collaborators = await listCollaborators(pool, repo.id);
      res.json(
        collaborators.map((collaborator) => ({
          user: {
            id: collaborator.userId,
            login: collaborator.login,
            kind: 'user',
            ...(collaborator.displayName !== null ? { displayName: collaborator.displayName } : {}),
          },
          permission: collaborator.permission,
          outsideCollaborator: collaborator.outsideCollaborator,
        })),
      );
    },
  );

  router.put(
    '/repos/:owner/:repo/collaborators/:login',
    authenticate(pool),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const body = parseOrThrow(collaboratorSchema, req.body);
      const target = await findUserByLogin(pool, String(req.params.login ?? ''));
      if (target === undefined) {
        throw new ApiError(422, 'validation_failed', 'Người dùng cần thêm chưa có tài khoản.', {
          fields: [{ path: 'login', message: 'Người dùng chưa có tài khoản.' }],
        });
      }
      // Nguoi khong thuoc to chuc la "outside collaborator".
      const member = repo.orgId === null ? null : await orgRole(pool, repo.orgId, target.id);
      const outside = body.outsideCollaborator ?? member === null;
      await setCollaborator(pool, repo.id, target.id, body.permission as Permission, outside);
      await writeEvent(pool, {
        repoId: repo.id,
        type: 'permission_change',
        actorId: req.user?.accountId ?? null,
        data: { target: target.login, permission: body.permission, action: 'set' },
      });
      res.status(200).json({
        user: { id: target.id, login: target.login, kind: target.kind },
        permission: body.permission,
        outsideCollaborator: outside,
      });
    },
  );

  router.delete(
    '/repos/:owner/:repo/collaborators/:login',
    authenticate(pool),
    repoAccess(pool, 'admin'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const target = await findUserByLogin(pool, String(req.params.login ?? ''));
      if (target === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy cộng tác viên.');
      }
      const removed = await removeCollaborator(pool, repo.id, target.id);
      if (!removed) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy cộng tác viên.');
      }
      res.status(204).end();
    },
  );

  // ---------------------------------------------------------------- team access
  router.get(
    '/orgs/:org/teams/:slug/repos',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const org = await requireOrgOwner(pool, req);
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const access = await listTeamRepos(pool, team.id);
      res.json(
        access.map((entry) => ({
          repo: toRepoBody(entry.repo, null),
          permission: entry.permission,
        })),
      );
    },
  );

  router.put(
    '/orgs/:org/teams/:slug/repos/:owner/:repo',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const org = await requireOrgOwner(pool, req);
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const body = parseOrThrow(teamAccessSchema, req.body);
      const repo = await findRepoByFullName(
        pool,
        String(req.params.owner ?? ''),
        String(req.params.repo ?? ''),
      );
      if (repo === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      // Team phai cung to chuc voi repo.
      if (repo.orgId !== org.id) {
        throw new ApiError(422, 'validation_failed', 'Team và kho bản vẽ phải cùng một tổ chức.', {
          fields: [{ path: 'repo', message: 'Team và kho bản vẽ khác tổ chức.' }],
        });
      }
      await setTeamAccess(pool, repo.id, team.id, body.permission as Permission);
      await writeEvent(pool, {
        repoId: repo.id,
        type: 'permission_change',
        actorId: req.user?.accountId ?? null,
        data: { team: team.slug, permission: body.permission, action: 'set' },
      });
      res.status(200).json({ team: { id: team.id, slug: team.slug, name: team.name }, permission: body.permission });
    },
  );

  router.delete(
    '/orgs/:org/teams/:slug/repos/:owner/:repo',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const org = await requireOrgOwner(pool, req);
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const repo = await findRepoByFullName(
        pool,
        String(req.params.owner ?? ''),
        String(req.params.repo ?? ''),
      );
      if (repo === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }
      const removed = await removeTeamAccess(pool, repo.id, team.id);
      if (!removed) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy quyền của team.');
      }
      res.status(204).end();
    },
  );

  return router;
}

/** Danh sách tổ chức mà người dùng thấy (dùng cho mở rộng ở P3-04). */
export async function visibleOrgs(pool: Pool, userId: number): Promise<string[]> {
  const orgs = await listOrgsForUser(pool, userId);
  return orgs.map((org) => org.login);
}

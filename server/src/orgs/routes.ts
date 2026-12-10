/**
 * Route tổ chức, thành viên và team.
 *
 * Quyền (theo `docs/plan/plan.md` §6.14):
 *  - **người ngoài** tổ chức không biết tổ chức tồn tại → `404` (không phải 403);
 *  - **thành viên** nhưng không phải Owner, gọi hành động của Owner → `403`;
 *  - **site admin** có quyền như Owner với mọi tổ chức.
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { findUserByLogin, type AccountRow } from '../accounts/repository.js';
import { isValidLogin } from '../accounts/reserved.js';
import { authenticate, authenticateOptional, type AuthenticatedRequest, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { requireVerifiedEmail } from '../auth/verified.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';

import {
  createOrg,
  deleteOrg,
  findOrg,
  listOrgMembers,
  listOrgsForUser,
  orgRole,
  removeOrgMember,
  setOrgMember,
  updateOrg,
  type BasePermission,
  type OrgRole,
  type OrgRow,
} from './repository.js';
import {
  addTeamMember,
  createTeam,
  deleteTeam,
  findTeam,
  listTeamMembers,
  listTeams,
  removeTeamMember,
  slugify,
  updateTeam,
  type TeamRow,
} from './teams.js';

const createOrgSchema = z.object({
  login: z.string().min(1, 'Thiếu tên tổ chức.'),
  description: z.string().max(500, 'Mô tả quá dài.').optional(),
  defaultRepoPermission: z.enum(['none', 'read', 'write', 'admin']).default('read'),
});

const patchOrgSchema = z.object({
  description: z.string().max(500, 'Mô tả quá dài.').optional(),
  defaultRepoPermission: z.enum(['none', 'read', 'write', 'admin']).optional(),
});

const memberSchema = z.object({
  role: z.enum(['owner', 'member']),
});

const createTeamSchema = z.object({
  name: z.string().min(1, 'Thiếu tên team.').max(100, 'Tên team quá dài.'),
  slug: z.string().min(1).max(100).optional(),
  description: z.string().max(500, 'Mô tả quá dài.').optional(),
});

const patchTeamSchema = z.object({
  name: z.string().min(1, 'Thiếu tên team.').max(100, 'Tên team quá dài.').optional(),
  description: z.string().max(500, 'Mô tả quá dài.').optional(),
});

/** Ngữ cảnh tổ chức sau khi kiểm tra quyền. */
interface OrgContext {
  readonly org: OrgRow;
  readonly role: OrgRole | null;
  readonly isOwner: boolean;
}

function requireUser(req: AuthenticatedRequest): { accountId: number; isSiteAdmin: boolean } {
  if (req.user === undefined) {
    throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
  }
  return { accountId: req.user.accountId, isSiteAdmin: req.user.isSiteAdmin };
}

/**
 * Nạp tổ chức và kiểm tra quyền.
 *
 * `min = 'read'`: thành viên, hoặc người đọc được ít nhất một repo của tổ chức.
 * `min = 'member'`: chỉ thành viên hoặc site admin (P3-03a: danh sách thành viên và team).
 * `min = 'owner'`: phải là Owner (site admin được coi như Owner).
 *
 * Người ngoài luôn nhận `404` — không tiết lộ tổ chức có tồn tại hay không.
 */
async function loadOrg(
  pool: Pool,
  req: AuthenticatedRequest,
  min: 'read' | 'member' | 'owner',
): Promise<OrgContext> {
  const user = req.user === undefined ? undefined : { accountId: req.user.accountId, isSiteAdmin: req.user.isSiteAdmin };
  const org = await findOrg(pool, String(req.params.org ?? ''));
  if (org === undefined) {
    throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
  }

  if (user === undefined) {
    if (min !== 'read') {
      throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    }
    const visible = await pool.query<{ id: string }>(
      `SELECT r.id FROM repos r WHERE r.org_id = $1 AND r.visibility = 'public' LIMIT 1`,
      [org.id],
    );
    if (visible.rows.length === 0) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
    }
    return { org, role: null, isOwner: false };
  }
  const role = await orgRole(pool, org.id, user.accountId);
  const isMember = role !== null;
  const isOwner = role === 'owner' || user.isSiteAdmin;

  if (!isMember && !user.isSiteAdmin) {
    // Mở rộng (P3-04): người không phải thành viên nhưng đọc được ít nhất một
    // repo của tổ chức thì vẫn thấy tổ chức (chỉ mức đọc).
    const visible = await canReadAnyOrgRepo(pool, user.accountId, org.id);
    if (!visible) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
    }
    if (min !== 'read') {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tổ chức.');
    }
    return { org, role, isOwner: false };
  }

  if (min === 'owner' && !isOwner) {
    throw new ApiError(403, 'forbidden', 'Cần quyền Owner của tổ chức.');
  }

  return { org, role, isOwner };
}

/** Người đọc được ít nhất một repo của tổ chức không. */
async function canReadAnyOrgRepo(pool: Pool, userId: number, orgId: number): Promise<boolean> {
  const result = await pool.query<{ id: string }>(
    `SELECT r.id FROM repos r
     WHERE r.org_id = $2
       AND (r.visibility = 'public'
            OR EXISTS (SELECT 1 FROM repo_collaborators c WHERE c.repo_id = r.id AND c.user_id = $1)
            OR EXISTS (SELECT 1 FROM team_members tm
                       JOIN team_repo_permissions p ON p.team_id = tm.team_id
                       WHERE p.repo_id = r.id AND tm.user_id = $1))`,
    [userId, orgId],
  );
  return result.rows.length > 0;
}

function toOrgBody(org: OrgRow, role: OrgRole | null): Record<string, unknown> {
  return {
    id: org.id,
    login: org.login,
    kind: 'org',
    ...(org.displayName !== null ? { displayName: org.displayName } : {}),
    ...(org.description !== null ? { description: org.description } : {}),
    defaultRepoPermission: org.defaultRepoPermission,
    myRole: role,
  };
}

function toTeamBody(team: TeamRow): Record<string, unknown> {
  return {
    id: team.id,
    slug: team.slug,
    name: team.name,
    ...(team.description !== null ? { description: team.description } : {}),
    memberCount: team.memberCount,
    repoCount: team.repoCount,
  };
}

function toAccountBody(account: AccountRow): Record<string, unknown> {
  return {
    id: account.id,
    login: account.login,
    kind: account.kind,
    ...(account.displayName !== null ? { displayName: account.displayName } : {}),
  };
}

/** Tạo router tổ chức và team. */
export function orgRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get('/orgs', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = requireUser(req);
    const orgs = await listOrgsForUser(pool, user.accountId);
    const result = [];
    for (const org of orgs) {
      const role = await orgRole(pool, org.id, user.accountId);
      result.push(toOrgBody(org, role));
    }
    res.json(result);
  });

  router.post('/orgs', authenticate(pool), requireVerifiedEmail(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = requireUser(req);
    const body = parseOrThrow(createOrgSchema, req.body);
    if (!isValidLogin(body.login)) {
      throw new ApiError(422, 'validation_failed', 'Tên tổ chức không hợp lệ hoặc dành riêng.', {
        fields: [{ path: 'login', message: 'Tên tổ chức không hợp lệ hoặc dành riêng.' }],
      });
    }
    const created = await createOrg(pool, {
      login: body.login,
      description: body.description,
      defaultRepoPermission: body.defaultRepoPermission as BasePermission,
      ownerId: user.accountId,
    });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Tên đăng nhập đã tồn tại.');
    }
    res.status(201).json(toOrgBody(created, 'owner'));
  });

  router.get(
    '/orgs/:org',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org, role } = await loadOrg(pool, req, 'read');
      res.json(toOrgBody(org, role));
    },
  );

  router.patch('/orgs/:org', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const { org, role } = await loadOrg(pool, req, 'owner');
    const body = parseOrThrow(patchOrgSchema, req.body);
    await updateOrg(pool, org.id, {
      defaultRepoPermission: body.defaultRepoPermission as BasePermission | undefined,
      description: body.description,
    });
    const updated = await findOrg(pool, org.login);
    res.json(toOrgBody(updated ?? org, role));
  });

  router.delete('/orgs/:org', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const { org } = await loadOrg(pool, req, 'owner');
    const confirm = String(req.query.confirm ?? '');
    if (confirm.toLowerCase() !== org.login.toLowerCase()) {
      throw new ApiError(422, 'validation_failed', 'Tham số `confirm` phải trùng tên tổ chức.', {
        fields: [{ path: 'confirm', message: 'Phải trùng tên tổ chức.' }],
      });
    }
    await deleteOrg(pool, org.id);
    res.status(204).end();
  });

  router.get('/orgs/:org/members', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const { org } = await loadOrg(pool, req, 'member');
    const members = await listOrgMembers(pool, org.id);
    const accounts = await Promise.all(
      members.map(async (member) => {
        const account = await findUserByLogin(pool, member.login);
        return {
          user: account === undefined ? { id: member.userId, login: member.login, kind: 'user' } : toAccountBody(account),
          role: member.role,
        };
      }),
    );
    res.json(accounts);
  });

  router.put(
    '/orgs/:org/members/:login',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'owner');
      const body = parseOrThrow(memberSchema, req.body);
      const target = await findUserByLogin(pool, String(req.params.login ?? ''));
      if (target === undefined) {
        throw new ApiError(422, 'validation_failed', 'Người dùng cần thêm chưa có tài khoản.', {
          fields: [{ path: 'login', message: 'Người dùng chưa có tài khoản.' }],
        });
      }
      const result = await setOrgMember(pool, org.id, target.id, body.role as OrgRole);
      if (result === 'last-owner') {
        throw new ApiError(409, 'conflict', 'Tổ chức phải còn ít nhất một Owner.');
      }
      res.status(200).json({ user: toAccountBody(target), role: body.role });
    },
  );

  router.delete(
    '/orgs/:org/members/:login',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const user = requireUser(req);
      const { org, role } = await loadOrg(pool, req, 'read');
      const target = await findUserByLogin(pool, String(req.params.login ?? ''));
      if (target === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy thành viên.');
      }
      // Thành viên tự rời được; người khác chỉ Owner mới bỏ được.
      const isSelf = target.id === user.accountId;
      if (!isSelf && role !== 'owner' && !user.isSiteAdmin) {
        throw new ApiError(403, 'forbidden', 'Cần quyền Owner của tổ chức.');
      }
      const result = await removeOrgMember(pool, org.id, target.id);
      if (result === 'last-owner') {
        throw new ApiError(409, 'conflict', 'Tổ chức phải còn ít nhất một Owner.');
      }
      if (result === 'not-member') {
        throw new ApiError(404, 'not_found', 'Không tìm thấy thành viên.');
      }
      res.status(204).end();
    },
  );

  // ---------------------------------------------------------------- team
  router.get('/orgs/:org/teams', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const { org } = await loadOrg(pool, req, 'member');
    const teams = await listTeams(pool, org.id);
    res.json(teams.map(toTeamBody));
  });

  router.post('/orgs/:org/teams', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const { org } = await loadOrg(pool, req, 'owner');
    const body = parseOrThrow(createTeamSchema, req.body);
    const slug = slugify(body.slug ?? body.name);
    if (slug.length === 0) {
      throw new ApiError(422, 'validation_failed', 'Slug không hợp lệ.', {
        fields: [{ path: 'name', message: 'Không tạo được slug từ tên này.' }],
      });
    }
    const created = await createTeam(pool, {
      orgId: org.id,
      slug,
      name: body.name,
      description: body.description,
    });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Slug của team đã tồn tại trong tổ chức.');
    }
    res.status(201).json(toTeamBody(created));
  });

  router.get(
    '/orgs/:org/teams/:slug',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'member');
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      res.json(toTeamBody(team));
    },
  );

  router.patch(
    '/orgs/:org/teams/:slug',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'owner');
      const body = parseOrThrow(patchTeamSchema, req.body);
      const slug = String(req.params.slug ?? '');
      const existing = await findTeam(pool, org.id, slug);
      if (existing === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const updated = await updateTeam(pool, org.id, slug, {
        name: body.name,
        description: body.description,
      });
      res.json(toTeamBody(updated ?? existing));
    },
  );

  router.delete(
    '/orgs/:org/teams/:slug',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'owner');
      const removed = await deleteTeam(pool, org.id, String(req.params.slug ?? ''));
      if (!removed) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      res.status(204).end();
    },
  );

  router.get(
    '/orgs/:org/teams/:slug/members',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'member');
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const members = await listTeamMembers(pool, team.id);
      const accounts = await Promise.all(
        members.map(async (member) => {
          const account = await findUserByLogin(pool, member.login);
          return account === undefined
            ? { id: member.userId, login: member.login, kind: 'user' }
            : toAccountBody(account);
        }),
      );
      res.json(accounts);
    },
  );

  router.put(
    '/orgs/:org/teams/:slug/members/:login',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'owner');
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const target = await findUserByLogin(pool, String(req.params.login ?? ''));
      if (target === undefined) {
        throw new ApiError(422, 'validation_failed', 'Người dùng cần thêm chưa có tài khoản.', {
          fields: [{ path: 'login', message: 'Người dùng chưa có tài khoản.' }],
        });
      }
      const role = await orgRole(pool, org.id, target.id);
      if (role === null) {
        throw new ApiError(422, 'validation_failed', 'Người dùng phải là thành viên của tổ chức.', {
          fields: [{ path: 'login', message: 'Chưa là thành viên của tổ chức.' }],
        });
      }
      await addTeamMember(pool, team.id, target.id);
      res.status(200).json(toAccountBody(target));
    },
  );

  router.delete(
    '/orgs/:org/teams/:slug/members/:login',
    authenticate(pool),
    async (req: AuthenticatedRequest, res: Response) => {
      const { org } = await loadOrg(pool, req, 'owner');
      const team = await findTeam(pool, org.id, String(req.params.slug ?? ''));
      if (team === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy team.');
      }
      const target = await findUserByLogin(pool, String(req.params.login ?? ''));
      if (target === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy thành viên team.');
      }
      const removed = await removeTeamMember(pool, team.id, target.id);
      if (!removed) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy thành viên team.');
      }
      res.status(204).end();
    },
  );

  return router;
}

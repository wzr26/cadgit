import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { REPO_ACCESS_MARKER } from '../src/permissions/middleware.js';
import { createOrg } from '../src/orgs/repository.js';
import { createTeam } from '../src/orgs/teams.js';
import { createUser, findUserByLogin } from '../src/accounts/repository.js';
import { hashPassword } from '../src/auth/password.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

interface RouteInfo {
  readonly path: string;
  readonly protectedByRepoAccess: boolean;
}

/**
 * Thu thap tat ca route cua app (duyet qua cac router con).
 *
 * `target` co the la app Express (`app.router.stack`) hoac mot router con
 * (`router.stack`).
 */
function collectRoutes(target: unknown, prefix = ''): RouteInfo[] {
  const result: RouteInfo[] = [];
  const holder = target as {
    stack?: unknown[];
    router?: { stack?: unknown[] };
    _router?: { stack?: unknown[] };
  };
  const stack = holder.stack ?? holder.router?.stack ?? holder._router?.stack;
  if (stack === undefined) return result;

  for (const layer of stack as Array<{
    route?: { path: string; stack?: Array<{ handle?: unknown }> };
    handle?: { stack?: unknown[] };
    path?: string;
  }>) {
    if (layer.route !== undefined) {
      const handlers = layer.route.stack ?? [];
      const protectedByRepoAccess = handlers.some(
        (handler) =>
          typeof handler.handle === 'function' &&
          (handler.handle as unknown as Record<symbol, unknown>)[REPO_ACCESS_MARKER] === true,
      );
      result.push({ path: `${prefix}${layer.route.path}`, protectedByRepoAccess });
      continue;
    }
    const handle = layer.handle;
    if (handle !== undefined && Array.isArray(handle.stack)) {
      // Router con duoc gan o mot duong dan: dung `layer.path` lam tien to.
      result.push(...collectRoutes(handle, `${prefix}${layer.path ?? ''}`));
    }
  }
  return result;
}

describe('route repo va kich ban (P3-04)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;

  beforeAll(() => {
    pool = testPool();
    app = createTestApp(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await resetDb(pool);
    resetRateLimit();
  });

  async function loginAs(login: string, password = 'mat-khau-123456'): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: login, password });
    return String(response.headers['set-cookie']);
  }

  it('MOI route duoi /repos/:owner/:repo deu di qua repoAccess', () => {
    const routes = collectRoutes(app, '/api/v1');
    // Chi cac route DUOI /repos/:owner/:repo (route team<->repo nam duoi
    // /orgs/:org/teams/... va duoc bao ve bang quyen Owner cua to chuc).
    const repoRoutes = routes.filter((route) => route.path.startsWith('/api/v1/repos/:owner/:repo'));
    expect(repoRoutes.length).toBeGreaterThan(0);
    for (const route of repoRoutes) {
      expect(route.protectedByRepoAccess, `route ${route.path} phai qua repoAccess`).toBe(true);
    }
  });

  it('S18: repo private ma nguoi goi moi route deu tra 404', async () => {
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    const repo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'khu',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');
    const cookie = await loginAs('ngoai');
    const response = await request(app).get('/api/v1/repos/chu/khu').set('Cookie', cookie);
    expect(response.status).toBe(404);
  });

  it('S16: member co quyen mac dinh none nhung team co Write thi duoc', async () => {
    const orgOwner = await createUser(pool, {
      login: 'orgowner',
      passwordHash: hashPassword('mat-khau-123456'),
      isSiteAdmin: false,
    });
    if (orgOwner === undefined) throw new Error('khong tao duoc user');
    await createTestUser(pool, { login: 'member', password: 'mat-khau-123456' });
    const member = await findUserByLogin(pool, 'member');
    if (member === undefined) throw new Error('thieu user');

    const org = await createOrg(pool, {
      login: 'cty',
      defaultRepoPermission: 'none',
      ownerId: orgOwner.id,
    });
    if (org === undefined) throw new Error('khong tao duoc org');
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [
      org.id,
      member.id,
      'member',
    ]);
    const team = await createTeam(pool, { orgId: org.id, slug: 'team-w', name: 'Team Write' });
    if (team === undefined) throw new Error('khong tao duoc team');
    await pool.query('INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)', [
      team.id,
      member.id,
    ]);
    const repo = await createRepo(pool, {
      ownerId: org.id,
      ownerKind: 'org',
      name: 'repo-s16',
      visibility: 'private',
      units: 'm',
      orgId: org.id,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');
    await pool.query(
      'INSERT INTO team_repo_permissions (team_id, repo_id, permission) VALUES ($1, $2, $3)',
      [team.id, repo.id, 'write'],
    );

    const memberCookie = await loginAs('member');
    const response = await request(app).get('/api/v1/repos/cty/repo-s16').set('Cookie', memberCookie);
    expect(response.status).toBe(200);
    expect(response.body.myPermission).toBe('write');
  });

  it('S17: outside collaborator co Read thi clone/fetch duoc, khong thay repo khac', async () => {
    await createTestUser(pool, { login: 'chu2', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ngoai2', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu2');
    const other = await findUserByLogin(pool, 'ngoai2');
    if (owner === undefined || other === undefined) throw new Error('thieu user');
    const repo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo-s17',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    const otherRepo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo-khac',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (repo === undefined || otherRepo === undefined) throw new Error('khong tao duoc repo');
    await pool.query(
      'INSERT INTO repo_collaborators (repo_id, user_id, permission, outside_collaborator) VALUES ($1, $2, $3, true)',
      [repo.id, other.id, 'read'],
    );

    const cookie = await loginAs('ngoai2');
    const allowed = await request(app).get('/api/v1/repos/chu2/repo-s17').set('Cookie', cookie);
    expect(allowed.status).toBe(200);
    expect(allowed.body.myPermission).toBe('read');

    const hidden = await request(app).get('/api/v1/repos/chu2/repo-khac').set('Cookie', cookie);
    expect(hidden.status).toBe(404);
  });

  it('S19: site admin co Admin tren moi repo', async () => {
    await createTestUser(pool, { login: 'siteadmin', password: 'mat-khau-123456', isSiteAdmin: true });
    await createTestUser(pool, { login: 'chu3', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu3');
    if (owner === undefined) throw new Error('thieu user');
    await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo-s19',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });

    const cookie = await loginAs('siteadmin');
    const response = await request(app).get('/api/v1/repos/chu3/repo-s19').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.myPermission).toBe('admin');
  });
});

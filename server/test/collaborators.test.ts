import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createOrg } from '../src/orgs/repository.js';
import { createTeam } from '../src/orgs/teams.js';
import { createUser, findUserByLogin } from '../src/accounts/repository.js';
import { hashPassword } from '../src/auth/password.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('cong tac vien va quyen team (P3-04)', () => {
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

  it('chi Admin quan ly cong tac vien', async () => {
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'member', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu');
    const other = await findUserByLogin(pool, 'member');
    if (owner === undefined || other === undefined) throw new Error('thieu user');
    const repo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo1',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');
    await pool.query(
      'INSERT INTO repo_collaborators (repo_id, user_id, permission) VALUES ($1, $2, $3)',
      [repo.id, other.id, 'read'],
    );

    const memberCookie = await loginAs('member');
    const forbidden = await request(app)
      .put('/api/v1/repos/chu/repo1/collaborators/member')
      .set('Cookie', memberCookie)
      .send({ permission: 'write' });
    expect(forbidden.status).toBe(403);

    const ownerCookie = await loginAs('chu');
    const ok = await request(app)
      .put('/api/v1/repos/chu/repo1/collaborators/member')
      .set('Cookie', ownerCookie)
      .send({ permission: 'write' });
    expect(ok.status).toBe(200);
    expect(ok.body.permission).toBe('write');
  });

  it('nguoi khong thuoc to chuc duoc them voi outsideCollaborator', async () => {
    await createTestUser(pool, { login: 'chu2', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu2');
    if (owner === undefined) throw new Error('thieu user');
    const repo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo2',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');

    const ownerCookie = await loginAs('chu2');
    const added = await request(app)
      .put('/api/v1/repos/chu2/repo2/collaborators/ngoai')
      .set('Cookie', ownerCookie)
      .send({ permission: 'read' });
    expect(added.status).toBe(200);
    expect(added.body.outsideCollaborator).toBe(true);

    // Quyen co hieu luc ngay.
    const outsiderCookie = await loginAs('ngoai');
    const seen = await request(app).get('/api/v1/repos/chu2/repo2').set('Cookie', outsiderCookie);
    expect(seen.status).toBe(200);
    expect(seen.body.myPermission).toBe('read');

    // Bo cong tac vien thi quyen bien mat ngay.
    const removed = await request(app)
      .delete('/api/v1/repos/chu2/repo2/collaborators/ngoai')
      .set('Cookie', ownerCookie);
    expect(removed.status).toBe(204);

    const after = await request(app).get('/api/v1/repos/chu2/repo2').set('Cookie', outsiderCookie);
    expect(after.status).toBe(404);
  });

  it('them nguoi chua co tai khoan: 422', async () => {
    await createTestUser(pool, { login: 'chu3', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu3');
    if (owner === undefined) throw new Error('thieu user');
    const repo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo3',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');
    const ownerCookie = await loginAs('chu3');
    const response = await request(app)
      .put('/api/v1/repos/chu3/repo3/collaborators/khong-ton-tai')
      .set('Cookie', ownerCookie)
      .send({ permission: 'read' });
    expect(response.status).toBe(422);
  });

  it('quyen team: team phai cung to chuc voi repo (422), doi muc co hieu luc ngay', async () => {
    const orgOwner = await createUser(pool, {
      login: 'orgowner',
      passwordHash: hashPassword('mat-khau-123456'),
      isSiteAdmin: false,
    });
    if (orgOwner === undefined) throw new Error('khong tao duoc user');
    await createTestUser(pool, { login: 'thanhvien', password: 'mat-khau-123456' });
    const member = await findUserByLogin(pool, 'thanhvien');
    if (member === undefined) throw new Error('thieu user');

    const org = await createOrg(pool, {
      login: 'cty',
      defaultRepoPermission: 'none',
      ownerId: orgOwner.id,
    });
    if (org === undefined) throw new Error('khong tao duoc org');
    // `createOrg` đã tự thêm người tạo làm Owner.
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [
      org.id,
      member.id,
      'member',
    ]);
    const team = await createTeam(pool, { orgId: org.id, slug: 'team-a', name: 'Team A' });
    if (team === undefined) throw new Error('khong tao duoc team');
    await pool.query('INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)', [
      team.id,
      member.id,
    ]);
    const repo = await createRepo(pool, {
      ownerId: org.id,
      ownerKind: 'org',
      name: 'repo-to-chuc',
      visibility: 'private',
      units: 'm',
      orgId: org.id,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');

    // Repo ca nhan: khong cung to chuc voi team -> 422.
    const ownerCookie = await loginAs('orgowner');
    const personal = await createRepo(pool, {
      ownerId: orgOwner.id,
      ownerKind: 'user',
      name: 'repo-ca-nhan',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (personal === undefined) throw new Error('khong tao duoc repo');
    const wrongOrg = await request(app)
      .put('/api/v1/orgs/cty/teams/team-a/repos/orgowner/repo-ca-nhan')
      .set('Cookie', ownerCookie)
      .send({ permission: 'read' });
    expect(wrongOrg.status).toBe(422);

    // Dung to chuc: team co quyen read.
    const ok = await request(app)
      .put('/api/v1/orgs/cty/teams/team-a/repos/cty/repo-to-chuc')
      .set('Cookie', ownerCookie)
      .send({ permission: 'read' });
    expect(ok.status).toBe(200);

    // Thanh vien co quyen read ngay.
    const memberCookie = await loginAs('thanhvien');
    const seen = await request(app).get('/api/v1/repos/cty/repo-to-chuc').set('Cookie', memberCookie);
    expect(seen.status).toBe(200);
    expect(seen.body.myPermission).toBe('read');

    // Nang quyen len write thi co hieu luc ngay.
    await request(app)
      .put('/api/v1/orgs/cty/teams/team-a/repos/cty/repo-to-chuc')
      .set('Cookie', ownerCookie)
      .send({ permission: 'write' });
    const seen2 = await request(app).get('/api/v1/repos/cty/repo-to-chuc').set('Cookie', memberCookie);
    expect(seen2.body.myPermission).toBe('write');
  });

  it('liet ke repo cua team dung dang {repo, permission} (hop dong)', async () => {
    await createTestUser(pool, { login: 'chu3', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu3');
    if (owner === undefined) throw new Error('thieu user');
    const org = await createOrg(pool, {
      login: 'cty3',
      defaultRepoPermission: 'none',
      ownerId: owner.id,
    });
    if (org === undefined) throw new Error('khong tao duoc org');
    const team = await createTeam(pool, { orgId: org.id, slug: 'team-b', name: 'Team B' });
    if (team === undefined) throw new Error('khong tao duoc team');
    const repo = await createRepo(pool, {
      ownerId: org.id,
      ownerKind: 'org',
      name: 'repo-x',
      visibility: 'private',
      units: 'm',
      orgId: org.id,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');

    const ownerCookie = await loginAs('chu3');
    await request(app)
      .put('/api/v1/orgs/cty3/teams/team-b/repos/cty3/repo-x')
      .set('Cookie', ownerCookie)
      .send({ permission: 'read' });

    const list = await request(app)
      .get('/api/v1/orgs/cty3/teams/team-b/repos')
      .set('Cookie', ownerCookie);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].permission).toBe('read');
    expect(list.body[0].repo.name).toBe('repo-x');
    expect(list.body[0].repo.owner.login).toBe('cty3');
    expect(list.body[0].team).toBeUndefined();
  });
});

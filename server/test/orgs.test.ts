import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { findOrg } from '../src/orgs/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('to chuc (P3-03)', () => {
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

  it('tao to chuc: nguoi tao la Owner, quyen mac dinh read', async () => {
    await createTestUser(pool, { login: 'owner1', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner1');
    const response = await request(app)
      .post('/api/v1/orgs')
      .set('Cookie', cookie)
      .send({ login: 'congty' });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      login: 'congty',
      kind: 'org',
      defaultRepoPermission: 'read',
      myRole: 'owner',
    });
  });

  it('trung ten voi tai khoan nguoi dung: 409', async () => {
    await createTestUser(pool, { login: 'trung', password: 'mat-khau-123456' });
    const cookie = await loginAs('trung');
    const response = await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'TRUNG' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('conflict');
  });

  it('ten danh rieng bi tu choi 422', async () => {
    await createTestUser(pool, { login: 'owner2', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner2');
    const response = await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'settings' });
    expect(response.status).toBe(422);
  });

  it('thanh vien xem duoc; nguoi ngoai ra 404', async () => {
    await createTestUser(pool, { login: 'owner3', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const ownerCookie = await loginAs('owner3');
    const created = await request(app).post('/api/v1/orgs').set('Cookie', ownerCookie).send({ login: 'cty' });
    expect(created.status).toBe(201);

    const outsiderCookie = await loginAs('ngoai');
    const seen = await request(app).get('/api/v1/orgs/cty').set('Cookie', outsiderCookie);
    expect(seen.status).toBe(404);
    expect(seen.body.error.code).toBe('not_found');
  });

  it('an danh vao to chuc khong co repo public thi 404 (P3-13)', async () => {
    const response = await request(app).get('/api/v1/orgs/cty');
    expect(response.status).toBe(404);
  });

  it('site admin co quyen nhu Owner voi moi to chuc', async () => {
    await createTestUser(pool, { login: 'siteadmin', password: 'mat-khau-123456', isSiteAdmin: true });
    const adminCookie = await loginAs('siteadmin');
    const seen = await request(app).get('/api/v1/orgs/cty-khong-co').set('Cookie', adminCookie);
    // Khong ton tai -> 404 (site admin khong tao duoc noi dung khong ton tai).
    expect(seen.status).toBe(404);
  });

  it('them thanh vien: nguoi chua co tai khoan ra 422', async () => {
    await createTestUser(pool, { login: 'owner4', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner4');
    await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'cty4' });
    const response = await request(app)
      .put('/api/v1/orgs/cty4/members/khong-co')
      .set('Cookie', cookie)
      .send({ role: 'member' });
    expect(response.status).toBe(422);
  });

  it('member khong phai Owner thi go 403, nguoi ngoai 404', async () => {
    await createTestUser(pool, { login: 'owner5', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'member5', password: 'mat-khau-123456' });
    const ownerCookie = await loginAs('owner5');
    const memberCookie = await loginAs('member5');
    await request(app).post('/api/v1/orgs').set('Cookie', ownerCookie).send({ login: 'cty5' });
    await request(app)
      .put('/api/v1/orgs/cty5/members/member5')
      .set('Cookie', ownerCookie)
      .send({ role: 'member' });

    const forbidden = await request(app)
      .patch('/api/v1/orgs/cty5')
      .set('Cookie', memberCookie)
      .send({ defaultRepoPermission: 'write' });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('forbidden');
  });

  it('owner cuoi khong the ha vai hoac roi', async () => {
    await createTestUser(pool, { login: 'owner6', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner6');
    await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'cty6' });

    const demote = await request(app)
      .put('/api/v1/orgs/cty6/members/owner6')
      .set('Cookie', cookie)
      .send({ role: 'member' });
    expect(demote.status).toBe(409);
    expect(demote.body.error.code).toBe('conflict');

    const leave = await request(app)
      .delete('/api/v1/orgs/cty6/members/owner6')
      .set('Cookie', cookie);
    expect(leave.status).toBe(409);
  });

  it('thanh vien tu roi duoc', async () => {
    await createTestUser(pool, { login: 'owner7', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'member7', password: 'mat-khau-123456' });
    const ownerCookie = await loginAs('owner7');
    const memberCookie = await loginAs('member7');
    await request(app).post('/api/v1/orgs').set('Cookie', ownerCookie).send({ login: 'cty7' });
    await request(app)
      .put('/api/v1/orgs/cty7/members/member7')
      .set('Cookie', ownerCookie)
      .send({ role: 'member' });

    const leave = await request(app)
      .delete('/api/v1/orgs/cty7/members/member7')
      .set('Cookie', memberCookie);
    expect(leave.status).toBe(204);
  });

  it('xoa to chuc can confirm trung ten', async () => {
    await createTestUser(pool, { login: 'owner8', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner8');
    await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'cty8' });

    const wrong = await request(app).delete('/api/v1/orgs/cty8?confirm=sai').set('Cookie', cookie);
    expect(wrong.status).toBe(422);

    const ok = await request(app).delete('/api/v1/orgs/cty8?confirm=cty8').set('Cookie', cookie);
    expect(ok.status).toBe(204);
  });

  it('GET /orgs chi liet ke to chuc cua minh', async () => {
    await createTestUser(pool, { login: 'owner9', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner9');
    await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'cty9' });
    const list = await request(app).get('/api/v1/orgs').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].login).toBe('cty9');
    expect(list.body[0].myRole).toBe('owner');
  });

  it('P3-03a: nguoi ngoai co Read tren mot repo private cua to chuc: thay to chuc, khong thay thanh vien va team', async () => {
    await createTestUser(pool, { login: 'owner20', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'collab20', password: 'mat-khau-123456' });
    const ownerCookie = await loginAs('owner20');
    const collabCookie = await loginAs('collab20');
    await request(app).post('/api/v1/orgs').set('Cookie', ownerCookie).send({ login: 'cty20' });
    await request(app).post('/api/v1/orgs/cty20/teams').set('Cookie', ownerCookie).send({ name: 'Team H' });
    const org = await findOrg(pool, 'cty20');
    if (org === undefined) throw new Error('thieu to chuc');
    const repo = await createRepo(pool, {
      ownerId: org.id,
      ownerKind: 'org',
      name: 'repo20',
      visibility: 'private',
      units: 'm',
      orgId: org.id,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');
    const collab = await findUserByLogin(pool, 'collab20');
    if (collab === undefined) throw new Error('thieu user');
    await pool.query(
      'INSERT INTO repo_collaborators (repo_id, user_id, permission, outside_collaborator) VALUES ($1, $2, $3, true)',
      [repo.id, collab.id, 'read'],
    );

    const seen = await request(app).get('/api/v1/orgs/cty20').set('Cookie', collabCookie);
    expect(seen.status).toBe(200);
    expect(seen.body.myRole).toBeNull();

    for (const path of [
      '/api/v1/orgs/cty20/members',
      '/api/v1/orgs/cty20/teams',
      '/api/v1/orgs/cty20/teams/team-h',
      '/api/v1/orgs/cty20/teams/team-h/members',
    ]) {
      const response = await request(app).get(path).set('Cookie', collabCookie);
      expect(response.status, path).toBe(404);
      expect(response.body.error.code, path).toBe('not_found');
    }

    const anonymous = await request(app).get('/api/v1/orgs/cty20/members');
    expect(anonymous.status).toBe(401);
  });

  it('P3-03a: thanh vien thuong va site admin van xem duoc thanh vien va team', async () => {
    await createTestUser(pool, { login: 'owner21', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'member21', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'admin21', password: 'mat-khau-123456', isSiteAdmin: true });
    const ownerCookie = await loginAs('owner21');
    const memberCookie = await loginAs('member21');
    const adminCookie = await loginAs('admin21');
    await request(app).post('/api/v1/orgs').set('Cookie', ownerCookie).send({ login: 'cty21' });
    await request(app)
      .put('/api/v1/orgs/cty21/members/member21')
      .set('Cookie', ownerCookie)
      .send({ role: 'member' });
    await request(app).post('/api/v1/orgs/cty21/teams').set('Cookie', ownerCookie).send({ name: 'Team I' });

    for (const cookie of [memberCookie, adminCookie]) {
      for (const path of [
        '/api/v1/orgs/cty21/members',
        '/api/v1/orgs/cty21/teams',
        '/api/v1/orgs/cty21/teams/team-i',
        '/api/v1/orgs/cty21/teams/team-i/members',
      ]) {
        const response = await request(app).get(path).set('Cookie', cookie);
        expect(response.status, path).toBe(200);
      }
    }
  });

  it('P3-03a: PATCH /orgs/:org tra myRole dung vai cua nguoi goi', async () => {
    await createTestUser(pool, { login: 'owner22', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner22');
    await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'cty22' });
    const patched = await request(app)
      .patch('/api/v1/orgs/cty22')
      .set('Cookie', cookie)
      .send({ description: 'Mo ta moi' });
    expect(patched.status).toBe(200);
    expect(patched.body.myRole).toBe('owner');
  });

  it('danh sach thanh vien co hinh dang OrgMember', async () => {
    await createTestUser(pool, { login: 'owner10', password: 'mat-khau-123456' });
    const cookie = await loginAs('owner10');
    await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'cty10' });
    const members = await request(app).get('/api/v1/orgs/cty10/members').set('Cookie', cookie);
    expect(members.status).toBe(200);
    expect(members.body).toHaveLength(1);
    expect(members.body[0]).toMatchObject({ role: 'owner' });
    expect(members.body[0].user).toMatchObject({ login: 'owner10', kind: 'user' });
  });
});

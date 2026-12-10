import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { createOrg } from '../src/orgs/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('repo (P3-04)', () => {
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

  async function makeRepo(
    ownerLogin: string,
    name: string,
    visibility: 'private' | 'public' = 'private',
  ): Promise<number> {
    const owner = await findUserByLogin(pool, ownerLogin);
    if (owner === undefined) throw new Error('khong tim thay owner');
    const repo = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name,
      visibility,
      units: 'm',
      orgId: null,
    });
    if (repo === undefined) throw new Error('khong tao duoc repo');
    return repo.id;
  }

  it('empty: true khi chua co ref nhanh, false sau khi co ref', async () => {
    await createTestUser(pool, { login: 'trong1', password: 'mat-khau-123456' });
    const repoId = await makeRepo('trong1', 'ban-ve-trong');
    const cookie = await loginAs('trong1');

    const before = await request(app).get('/api/v1/repos/trong1/ban-ve-trong').set('Cookie', cookie);
    expect(before.status).toBe(200);
    expect(before.body.empty).toBe(true);

    const listBefore = await request(app).get('/api/v1/repos').set('Cookie', cookie);
    expect(listBefore.status).toBe(200);
    const itemBefore = (listBefore.body as Array<{ fullName: string; empty: boolean }>).find(
      (item) => item.fullName === 'trong1/ban-ve-trong',
    );
    expect(itemBefore?.empty).toBe(true);

    await pool.query(
      `INSERT INTO refs (repo_id, name, commit_hash) VALUES ($1, 'refs/heads/main', $2)`,
      [repoId, '0'.repeat(64)],
    );

    const after = await request(app).get('/api/v1/repos/trong1/ban-ve-trong').set('Cookie', cookie);
    expect(after.status).toBe(200);
    expect(after.body.empty).toBe(false);

    const listAfter = await request(app).get('/api/v1/repos').set('Cookie', cookie);
    expect(listAfter.status).toBe(200);
    const itemAfter = (listAfter.body as Array<{ fullName: string; empty: boolean }>).find(
      (item) => item.fullName === 'trong1/ban-ve-trong',
    );
    expect(itemAfter?.empty).toBe(false);
  });

  it('tao repo cho chinh minh', async () => {
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    const cookie = await loginAs('chu');
    const response = await request(app)
      .post('/api/v1/repos')
      .set('Cookie', cookie)
      .send({ name: 'ban-ve', units: 'm' });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ name: 'ban-ve', visibility: 'private', units: 'm' });
    expect(response.body.fullName).toBe('chu/ban-ve');
  });

  it('ten repo trung: 409; ten khong hop le: 422; thieu units: 422', async () => {
    await createTestUser(pool, { login: 'chu2', password: 'mat-khau-123456' });
    const cookie = await loginAs('chu2');
    await request(app).post('/api/v1/repos').set('Cookie', cookie).send({ name: 'ban-ve', units: 'm' });

    const duplicate = await request(app)
      .post('/api/v1/repos')
      .set('Cookie', cookie)
      .send({ name: 'BAN-VE', units: 'm' });
    expect(duplicate.status).toBe(409);

    const bad = await request(app)
      .post('/api/v1/repos')
      .set('Cookie', cookie)
      .send({ name: 'khong hop le!', units: 'm' });
    expect(bad.status).toBe(422);

    const noUnits = await request(app)
      .post('/api/v1/repos')
      .set('Cookie', cookie)
      .send({ name: 'x' });
    expect(noUnits.status).toBe(422);
  });

  it('repo private: nguoi ngoai ra 404 (khong phai 403) o MOI route con', async () => {
    await createTestUser(pool, { login: 'chu3', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ngoai2', password: 'mat-khau-123456' });
    await makeRepo('chu3', 'rieng-tu');
    const outsider = await loginAs('ngoai2');

    const routes = [
      ['get', '/api/v1/repos/chu3/rieng-tu'],
      ['get', '/api/v1/repos/chu3/rieng-tu/permission'],
      ['patch', '/api/v1/repos/chu3/rieng-tu'],
      ['delete', '/api/v1/repos/chu3/rieng-tu'],
      ['get', '/api/v1/repos/chu3/rieng-tu/collaborators'],
      ['put', '/api/v1/repos/chu3/rieng-tu/collaborators/ngoai2'],
      ['delete', '/api/v1/repos/chu3/rieng-tu/collaborators/ngoai2'],
    ] as const;

    for (const [method, path] of routes) {
      const response = await request(app)[method](path).set('Cookie', outsider).send({});
      expect(response.status, `${method} ${path}`).toBe(404);
      expect(response.body.error.code, `${method} ${path}`).toBe('not_found');
    }
  });

  it('repo private: chu repo doc duoc (200)', async () => {
    await createTestUser(pool, { login: 'chu4', password: 'mat-khau-123456' });
    await makeRepo('chu4', 'cua-toi');
    const cookie = await loginAs('chu4');
    const response = await request(app).get('/api/v1/repos/chu4/cua-toi').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.myPermission).toBe('admin');
  });

  it('repo public: nguoi ngoai da dang nhap doc duoc', async () => {
    await createTestUser(pool, { login: 'chu5', password: 'mat-khau-123456' });
    await makeRepo('chu5', 'cong-khai', 'public');
    await createTestUser(pool, { login: 'nguoi3', password: 'mat-khau-123456' });
    const cookie = await loginAs('nguoi3');
    const response = await request(app).get('/api/v1/repos/chu5/cong-khai').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.myPermission).toBe('read');
  });

  it('an danh vao repo private: 404 (P3-13 doi 401 thanh 404)', async () => {
    await createTestUser(pool, { login: 'chu6', password: 'mat-khau-123456' });
    await makeRepo('chu6', 'canh-bao');
    const response = await request(app).get('/api/v1/repos/chu6/canh-bao');
    expect(response.status).toBe(404);
  });

  it('thiếu muc quyen: 403 kem details.required', async () => {
    await createTestUser(pool, { login: 'chu7', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'nguoi2', password: 'mat-khau-123456' });
    await makeRepo('chu7', 'canh-bao2');
    // Nguoi2 la cong tac vien voi quyen read.
    const owner = await findUserByLogin(pool, 'chu7');
    const other = await findUserByLogin(pool, 'nguoi2');
    const repoId = await makeRepo('chu7', 'canh-bao3');
    if (owner === undefined || other === undefined) throw new Error('thieu user');
    await pool.query(
      'INSERT INTO repo_collaborators (repo_id, user_id, permission) VALUES ($1, $2, $3)',
      [repoId, other.id, 'read'],
    );
    void owner;

    const cookie = await loginAs('nguoi2');
    const response = await request(app)
      .patch('/api/v1/repos/chu7/canh-bao3')
      .set('Cookie', cookie)
      .send({ visibility: 'public' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
    expect(response.body.error.details.required).toBe('admin');
  });

  it('doi ten, doi visibility, doi units', async () => {
    await createTestUser(pool, { login: 'chu8', password: 'mat-khau-123456' });
    await makeRepo('chu8', 'ten-cu');
    const cookie = await loginAs('chu8');

    const renamed = await request(app)
      .patch('/api/v1/repos/chu8/ten-cu')
      .set('Cookie', cookie)
      .send({ name: 'ten-moi' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe('ten-moi');

    const visibility = await request(app)
      .patch('/api/v1/repos/chu8/ten-moi')
      .set('Cookie', cookie)
      .send({ visibility: 'public' });
    expect(visibility.status).toBe(200);
    expect(visibility.body.visibility).toBe('public');

    const units = await request(app)
      .patch('/api/v1/repos/chu8/ten-moi')
      .set('Cookie', cookie)
      .send({ units: 'cm' });
    expect(units.status).toBe(422);
  });

  it('owner khong ton tai: 404', async () => {
    await createTestUser(pool, { login: 'chu9', password: 'mat-khau-123456' });
    await makeRepo('chu9', 'ok');
    const cookie = await loginAs('chu9');
    const response = await request(app).get('/api/v1/repos/khong-co/ok').set('Cookie', cookie);
    expect(response.status).toBe(404);
  });

  it('xoa repo can confirm dung owner/repo', async () => {
    await createTestUser(pool, { login: 'chu10', password: 'mat-khau-123456' });
    await makeRepo('chu10', 'can-xoa');
    const cookie = await loginAs('chu10');

    const wrong = await request(app)
      .delete('/api/v1/repos/chu10/can-xoa?confirm=sai')
      .set('Cookie', cookie);
    expect(wrong.status).toBe(422);

    const ok = await request(app)
      .delete('/api/v1/repos/chu10/can-xoa?confirm=chu10/can-xoa')
      .set('Cookie', cookie);
    expect(ok.status).toBe(204);
  });

  it('GET /repos chi liet ke repo doc duoc, kem myPermission', async () => {
    await createTestUser(pool, { login: 'chu11', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'khac4', password: 'mat-khau-123456' });
    await makeRepo('chu11', 'cua-chu11');
    await makeRepo('khac4', 'cua-khac4', 'public');

    const cookie = await loginAs('chu11');
    const list = await request(app).get('/api/v1/repos').set('Cookie', cookie);
    expect(list.status).toBe(200);
    const names = (list.body as Array<{ fullName: string; myPermission?: string }>).map((r) => r.fullName);
    expect(names).toContain('chu11/cua-chu11');
    expect(names).toContain('khac4/cua-khac4');
    expect(names).not.toContain('khac4/rieng');
  });

  it('GET /repos loc theo q va owner, mac dinh 50, toi da 200', async () => {
    await createTestUser(pool, { login: 'chu12', password: 'mat-khau-123456' });
    await makeRepo('chu12', 'ban-do-mau');
    await makeRepo('chu12', 'ban-do-moi');
    await makeRepo('chu12', 'ke-hoach', 'public');

    const cookie = await loginAs('chu12');
    const byQ = await request(app).get('/api/v1/repos').query({ q: 'ban-do' }).set('Cookie', cookie);
    expect(byQ.status).toBe(200);
    const qNames = (byQ.body as Array<{ fullName: string }>).map((r) => r.fullName);
    expect(qNames).toContain('chu12/ban-do-mau');
    expect(qNames).toContain('chu12/ban-do-moi');
    expect(qNames).not.toContain('chu12/ke-hoach');

    const byOwner = await request(app).get('/api/v1/repos').query({ owner: 'CHU12' }).set('Cookie', cookie);
    expect(byOwner.status).toBe(200);
    const ownerNames = (byOwner.body as Array<{ fullName: string }>).map((r) => r.fullName);
    expect(ownerNames).toContain('chu12/ban-do-mau');
    expect(byOwner.body).toHaveLength(3);

    const unknown = await request(app).get('/api/v1/repos').query({ owner: 'khong-co' }).set('Cookie', cookie);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual([]);

    const tooBig = await request(app).get('/api/v1/repos').query({ limit: 201 }).set('Cookie', cookie);
    expect(tooBig.status).toBe(422);
  });

  it('tao repo cho to chuc: chi Owner', async () => {
    const owner = await createTestUser(pool, {
      login: 'orgowner2',
      password: 'mat-khau-123456',
      isSiteAdmin: false,
    });
    await createTestUser(pool, { login: 'member2', password: 'mat-khau-123456' });
    if (owner === undefined) throw new Error('khong tao duoc user');
    const org = await createOrg(pool, {
      login: 'cty2',
      defaultRepoPermission: 'read',
      ownerId: owner.id,
    });
    if (org === undefined) throw new Error('khong tao duoc org');
    // `createOrg` đã tự thêm người tạo làm Owner.
    const memberAccount = await findUserByLogin(pool, 'member2');
    if (memberAccount === undefined) throw new Error('thieu user');
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [
      org.id,
      memberAccount.id,
      'member',
    ]);

    const memberCookie = await loginAs('member2');
    const forbidden = await request(app)
      .post('/api/v1/orgs/cty2/repos')
      .set('Cookie', memberCookie)
      .send({ name: 'x', units: 'm' });
    expect(forbidden.status).toBe(403);

    const ownerCookie = await loginAs('orgowner2');
    const created = await request(app)
      .post('/api/v1/orgs/cty2/repos')
      .set('Cookie', ownerCookie)
      .send({ name: 'repo-to-chuc', units: 'm' });
    expect(created.status).toBe(201);
    expect(created.body.owner.kind).toBe('org');
  });
});

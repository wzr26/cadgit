/**
 * Xóa tài khoản (D31, P3-13): bia mộ, giải phóng tên, thu hồi quyền,
 * chủ duy nhất của tổ chức bị chặn.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit, resetRateLimits } from '../src/auth/rateLimit.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { findUserByLogin } from '../src/accounts/repository.js';

let pool: Pool;
let app: ReturnType<typeof createTestApp>;

async function loginAs(login: string, password: string): Promise<string> {
  const response = await request(app).post('/api/v1/auth/login').send({ username: login, password });
  expect(response.status).toBe(200);
  return String(response.headers['set-cookie']);
}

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
  resetRateLimits();
});

describe('xoa tai khoan', () => {
  it('xoa bang mat khau: het dang nhap, het token, ten duoc giai phong', async () => {
    await createTestUser(pool, { login: 'xoa1', password: 'Mat-khau-xoa-01', email: 'xoa-1@example.test', verified: true });
    const cookie = await loginAs('xoa1', 'Mat-khau-xoa-01');
    const token = await request(app).post('/api/v1/me/tokens').set('Cookie', cookie).send({ name: 'cli' });
    const bearer = token.body.token as string;
    expect(bearer.length).toBeGreaterThan(0);

    const deleted = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ password: 'Mat-khau-xoa-01' });
    expect(deleted.status).toBe(202);
    expect(deleted.body.deletedRepos).toBe(0);

    const afterCookie = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(afterCookie.status).toBe(401);

    const afterToken = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${bearer}`);
    expect(afterToken.status).toBe(401);

    const relogin = await request(app).post('/api/v1/auth/login').send({ username: 'xoa1', password: 'Mat-khau-xoa-01' });
    expect(relogin.status).toBe(401);

    // Ten duoc giai phong: dang ky lai duoc.
    const signup = await request(app).post('/api/v1/auth/signup').send({
      login: 'xoa1',
      email: 'xoa-moi-1@example.test',
      password: 'Mat-khau-xoa-02',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(signup.status).toBe(201);
  });

  it('sai mat khau thi 401, khong mat khau thi 422', async () => {
    await createTestUser(pool, { login: 'xoa2', password: 'Mat-khau-xoa-03', email: 'xoa-2@example.test', verified: true });
    const cookie = await loginAs('xoa2', 'Mat-khau-xoa-03');
    const wrong = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ password: 'sai-roi' });
    expect(wrong.status).toBe(401);

    const missing = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({});
    expect(missing.status).toBe(422);
  });

  it('tai khoan chi dang nhap OAuth dung confirmLogin', async () => {
    const created = await createTestUser(pool, { login: 'xoa3', password: 'Mat-khau-xoa-04', email: 'xoa-3@example.test', verified: false });
    await pool.query('UPDATE users SET password_hash = NULL, email_verified_at = now() WHERE account_id = $1', [created.id]);
    await pool.query(`INSERT INTO identities (account_id, provider, subject, email) VALUES ($1, 'google', 'gg-xoa', 'xoa-3@example.test')`, [
      created.id,
    ]);
    const { createSession } = await import('../src/auth/sessions.js');
    const session = await createSession(pool, created.id);
    const cookie = `cadgit_session=${session.token}`;

    const wrong = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ confirmLogin: 'sai-ten' });
    expect(wrong.status).toBe(422);

    const done = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ confirmLogin: 'xoa3' });
    expect(done.status).toBe(202);
    const after = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(after.status).toBe(401);
  });

  it('la Owner duy nhat cua to chuc thi 409 sole_org_owner', async () => {
    await createTestUser(pool, { login: 'chutochuc', password: 'Mat-khau-xoa-05', email: 'chu-to-chuc@example.test', verified: true });
    const cookie = await loginAs('chutochuc', 'Mat-khau-xoa-05');
    const org = await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'tochucduy' });
    expect(org.status).toBe(201);
    const deleted = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ password: 'Mat-khau-xoa-05' });
    expect(deleted.status).toBe(409);
    expect(deleted.body.error.code).toBe('sole_org_owner');
    expect(deleted.body.error.details.orgs).toContain('tochucduy');
  });

  it('xoa repo ca nhan theo, commit cu o repo nguoi khac van doc duoc', async () => {
    await createTestUser(pool, { login: 'xoa4', password: 'Mat-khau-xoa-06', email: 'xoa-4@example.test', verified: true });
    const cookie = await loginAs('xoa4', 'Mat-khau-xoa-06');
    const repo = await request(app).post('/api/v1/repos').set('Cookie', cookie).send({ name: 'repo-cua-xoa4', units: 'm' });
    expect(repo.status).toBe(201);
    const deleted = await request(app).delete('/api/v1/me').set('Cookie', cookie).send({ password: 'Mat-khau-xoa-06' });
    expect(deleted.status).toBe(202);
    expect(deleted.body.deletedRepos).toBe(1);

    const old = await findUserByLogin(pool, 'xoa4');
    expect(old).toBeUndefined();

    const tomb = await pool.query<{ login: string }>(`SELECT login::text AS login FROM accounts WHERE login LIKE 'deleted-%'`);
    expect(tomb.rows.length).toBe(1);

    const gone = await request(app).get('/api/v1/repos/xoa4/repo-cua-xoa4');
    expect(gone.status).toBe(404);
  });

  it('commit cua nguoi da xoa trong repo nguoi khac van doc duoc', async () => {
    const tacgia = await createTestUser(pool, { login: 'tacgia', password: 'Mat-khau-xoa-07', email: 'tac-gia@example.test', verified: true });
    await createTestUser(pool, { login: 'chukho', password: 'Mat-khau-xoa-08', email: 'chu-kho@example.test', verified: true });
    const cookieChu = await loginAs('chukho', 'Mat-khau-xoa-08');
    const repo = await request(app).post('/api/v1/repos').set('Cookie', cookieChu).send({ name: 'kho-chung', units: 'm', visibility: 'public' });
    expect(repo.status).toBe(201);
    const addCollab = await request(app)
      .put('/api/v1/repos/chukho/kho-chung/collaborators/tacgia')
      .set('Cookie', cookieChu)
      .send({ permission: 'write' });
    expect(addCollab.status).toBe(200);
    const cookieTacgia = await loginAs('tacgia', 'Mat-khau-xoa-07');
    const { canonicalize, hashObject } = await import('@cadgit/core');
    const { blobOf, lineEntity } = await import('./factories.js');
    const { buildTree } = await import('./readFixtures.js');
    const blob = blobOf(lineEntity(0, 0, 10, 0));
    const tree = buildTree([{ name: 'A', objects: [['3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f', blob.hash]] }]);
    const commitBody = canonicalize({
      author: { id: tacgia.id, name: 'tacgia' },
      message: 'commit cua tacgia',
      parents: [],
      time: '2026-10-16T09:00:00Z',
      tree: tree.rootHash,
      v: 1,
    });
    const commitHash = hashObject('commit', commitBody);
    const upload = await request(app)
      .post('/api/v1/repos/chukho/kho-chung/git/objects')
      .set('Cookie', cookieTacgia)
      .send({
        objects: [
          { kind: 'blob', body: blob.body, hash: blob.hash },
          ...tree.objects,
          { kind: 'commit', body: commitBody, hash: commitHash },
        ],
      });
    expect(upload.status).toBe(200);
    const updateRef = await request(app)
      .post('/api/v1/repos/chukho/kho-chung/git/refs/update')
      .set('Cookie', cookieTacgia)
      .send({ ref: 'refs/heads/main', old: null, new: commitHash });
    expect(updateRef.status).toBe(200);
    const deleted = await request(app).delete('/api/v1/me').set('Cookie', cookieTacgia).send({ password: 'Mat-khau-xoa-07' });
    expect(deleted.status).toBe(202);

    const detail = await request(app).get(`/api/v1/repos/chukho/kho-chung/commits/${commitHash}`);
    expect(detail.status).toBe(200);
    expect(detail.body.hash).toBe(commitHash);
  });
});

describe('han muc repo', () => {
  it('repo thu 21 bi 422; admin nang han muc thi tao duoc', async () => {
    await createTestUser(pool, { login: 'gioihan', password: 'Mat-khau-gh-01', email: 'gioi-han@example.test', verified: true });
    const cookie = await loginAs('gioihan', 'Mat-khau-gh-01');
    for (let i = 0; i < 20; i += 1) {
      const created = await request(app).post('/api/v1/repos').set('Cookie', cookie).send({ name: `repo-${i}`, units: 'm' });
      expect(created.status, `repo-${i}`).toBe(201);
    }
    const vuot = await request(app).post('/api/v1/repos').set('Cookie', cookie).send({ name: 'repo-20', units: 'm' });
    expect(vuot.status).toBe(422);
    expect(vuot.body.error.code).toBe('validation_failed');
    expect(vuot.body.error.details.limit).toBe(20);

    await createTestUser(pool, { login: 'quantri', password: 'Mat-khau-qt-01', email: 'quan-tri@example.test', verified: true, isSiteAdmin: true });
    const adminCookie = await loginAs('quantri', 'Mat-khau-qt-01');
    const nang = await request(app).patch('/api/v1/admin/users/gioihan').set('Cookie', adminCookie).send({ repoLimit: 25 });
    expect(nang.status).toBe(200);
    const them = await request(app).post('/api/v1/repos').set('Cookie', cookie).send({ name: 'repo-20', units: 'm' });
    expect(them.status).toBe(201);
  });
});

/**
 * Luồng hoạt động của người dùng — `GET /me/events` (P6-11).
 *
 * Chỉ sự kiện của repo người gọi có quyền Read (kể cả repo public); site
 * admin không thấy hết chỉ vì là site admin; chưa đăng nhập thì 401.
 * Phân trang bằng `before` + `limit`.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('luong hoat dong (P6-11)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;

  beforeAll(() => {
    pool = testPool();
    app = createTestApp(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function loginAs(login: string): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: login, password: 'mat-khau-123456' });
    return String(response.headers['set-cookie']);
  }

  async function makeRepo(ownerLogin: string, name: string, visibility: 'private' | 'public'): Promise<number> {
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

  async function addEvent(repoId: number, actorLogin: string | null, type: string): Promise<number> {
    const actor = actorLogin === null ? null : await findUserByLogin(pool, actorLogin);
    const rows = await pool.query<{ id: number }>(
      'INSERT INTO events (repo_id, type, actor_id, at, ref) VALUES ($1, $2, $3, now(), $4) RETURNING id',
      [repoId, type, actor?.id ?? null, 'refs/heads/main'],
    );
    const id = rows.rows[0]?.id;
    if (id === undefined) throw new Error('khong chen duoc event');
    return id;
  }

  beforeEach(async () => {
    await resetDb(pool);
    resetRateLimit();
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'boss', password: 'mat-khau-123456', isSiteAdmin: true });
  });

  it('chi su kien cua repo minh doc duoc, moi nhat truoc', async () => {
    const repoA = await makeRepo('chu', 'repo-a', 'private');
    const repoB = await makeRepo('ngoai', 'repo-b', 'private');
    const repoPub = await makeRepo('chu', 'repo-pub', 'public');
    const e1 = await addEvent(repoA, 'chu', 'push');
    const e2 = await addEvent(repoB, 'ngoai', 'push');
    const e3 = await addEvent(repoPub, 'chu', 'branch_create');

    const cookie = await loginAs('chu');
    const response = await request(app).get('/api/v1/me/events').set('Cookie', cookie);
    expect(response.status).toBe(200);
    const items = response.body as Array<{ id: number; repo: { fullName: string } }>;
    expect(items.map(item => item.id)).toEqual([e3, e1]);
    expect(items.every(item => item.repo.fullName !== 'ngoai/repo-b')).toBe(true);
    expect(items[0]?.repo.fullName).toBe('chu/repo-pub');
    void e2;
  });

  it('site admin khong thay het chi vi la site admin', async () => {
    const repoA = await makeRepo('chu', 'repo-a', 'private');
    const repoPub = await makeRepo('chu', 'repo-pub', 'public');
    await addEvent(repoA, 'chu', 'push');
    const ePub = await addEvent(repoPub, 'chu', 'push');

    const cookie = await loginAs('boss');
    const response = await request(app).get('/api/v1/me/events').set('Cookie', cookie);
    expect(response.status).toBe(200);
    const items = response.body as Array<{ id: number; repo: { fullName: string } }>;
    expect(items.map(item => item.id)).toEqual([ePub]);
  });

  it('phan trang bang before va limit', async () => {
    const repoA = await makeRepo('chu', 'repo-a', 'private');
    const ids: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      ids.push(await addEvent(repoA, 'chu', 'push'));
    }
    const cookie = await loginAs('chu');
    const first = await request(app).get('/api/v1/me/events').query({ limit: 2 }).set('Cookie', cookie);
    expect(first.status).toBe(200);
    expect((first.body as Array<{ id: number }>).map(item => item.id)).toEqual([ids[4], ids[3]]);
    const second = await request(app)
      .get('/api/v1/me/events')
      .query({ before: ids[3], limit: 2 })
      .set('Cookie', cookie);
    expect(second.status).toBe(200);
    expect((second.body as Array<{ id: number }>).map(item => item.id)).toEqual([ids[2], ids[1]]);
  });

  it('chua dang nhap thi 401; limit qua lon thi 422', async () => {
    const anonymous = await request(app).get('/api/v1/me/events');
    expect(anonymous.status).toBe(401);

    const cookie = await loginAs('chu');
    const tooBig = await request(app).get('/api/v1/me/events').query({ limit: 101 }).set('Cookie', cookie);
    expect(tooBig.status).toBe(422);
  });

  it('repo khong co su kien nao thi mang rong', async () => {
    await makeRepo('chu', 'repo-a', 'private');
    const cookie = await loginAs('chu');
    const response = await request(app).get('/api/v1/me/events').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('50 repo x 200 su kien: GET /me/events duoi 300 ms', async () => {
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('khong tim thay owner');
    const repoValues: string[] = [];
    for (let i = 0; i < 50; i += 1) {
      repoValues.push(`(${owner.id}, 'user', 'feed-${i}', 'private', 'm', NULL)`);
    }
    const repoRows = await pool.query<{ id: number }>(
      `INSERT INTO repos (owner_id, owner_kind, name, visibility, units, org_id) VALUES ${repoValues.join(', ')} RETURNING id`,
    );
    const eventValues: string[] = [];
    for (const row of repoRows.rows) {
      for (let i = 0; i < 200; i += 1) {
        eventValues.push(`(${row.id}, 'push', ${owner.id}, now(), 'refs/heads/main')`);
      }
    }
    for (let start = 0; start < eventValues.length; start += 2000) {
      await pool.query(
        `INSERT INTO events (repo_id, type, actor_id, at, ref) VALUES ${eventValues.slice(start, start + 2000).join(', ')}`,
      );
    }
    const cookie = await loginAs('chu');
    const started = Date.now();
    const response = await request(app).get('/api/v1/me/events').query({ limit: 30 }).set('Cookie', cookie);
    const elapsed = Date.now() - started;
    expect(response.status).toBe(200);
    expect((response.body as unknown[]).length).toBe(30);
    console.log(`GET /me/events 50 repo x 200 su kien: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(300);
  }, 120000);
});

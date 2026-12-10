/**
 * Đọc công khai khi chưa đăng nhập (D31, P3-13).
 *
 * Repo public: mọi trang đọc + clone/fetch được, không cần đăng nhập.
 * Repo private: 404 ở MỌI route (kể cả fetch và route công khai), không 401
 * (không để lộ repo tồn tại). Ghi khi ẩn danh: 401.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit, resetRateLimits } from '../src/auth/rateLimit.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createRepo } from '../src/repos/repository.js';
import { buildSampleHistory } from './readFixtures.js';

let pool: Pool;
let app: ReturnType<typeof createTestApp>;

beforeAll(() => {
  pool = testPool();
  app = createTestApp(pool);
});

afterAll(async () => {
  await pool.end();
});

async function setupPublicRepo(): Promise<{ commit: string }> {
  await resetDb(pool);
  resetRateLimit();
  resetRateLimits();
  const created = await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
  await createRepo(pool, {
    ownerId: created.id,
    ownerKind: 'user',
    name: 'repo',
    visibility: 'public',
    units: 'm',
    orgId: null,
  });
  const login = await request(app).post('/api/v1/auth/login').send({ username: 'chu', password: 'mat-khau-123456' });
  const cookie = String(login.headers['set-cookie']);
  const history = await buildSampleHistory(app, cookie, created.id);
  for (const [name, commit] of [
    ['main', history.main],
    ['feature', history.feature],
  ] as Array<[string, string]>) {
    await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: `refs/heads/${name}`, old: null, new: commit });
  }
  return { commit: history.main as string };
}

describe('doc cong khai khong can dang nhap', () => {
  it('repo public: doc duoc branches, commits, compare, features, layers, diff, lich su object', async () => {
    const { commit } = await setupPublicRepo();

    const branches = await request(app).get('/api/v1/repos/chu/repo/branches');
    expect(branches.status).toBe(200);
    expect(Array.isArray(branches.body)).toBe(true);

    const commits = await request(app).get('/api/v1/repos/chu/repo/commits?ref=main');
    expect(commits.status).toBe(200);

    const detail = await request(app).get(`/api/v1/repos/chu/repo/commits/${commit}`);
    expect(detail.status).toBe(200);

    const compare = await request(app).get('/api/v1/repos/chu/repo/compare/main...feature');
    expect(compare.status).toBe(200);

    const features = await request(app).get('/api/v1/repos/chu/repo/features');
    expect(features.status).toBe(200);

    const layers = await request(app).get('/api/v1/repos/chu/repo/layers');
    expect(layers.status).toBe(200);

    const diff = await request(app).get(`/api/v1/repos/chu/repo/commits/${commit}/diff`);
    expect(diff.status).toBe(200);

    const events = await request(app).get('/api/v1/repos/chu/repo/events');
    expect(events.status).toBe(200);

    const repo = await request(app).get('/api/v1/repos/chu/repo');
    expect(repo.status).toBe(200);
    expect(repo.body.visibility).toBe('public');
  });

  it('repo public: fetch duoc ma khong can dang nhap', async () => {
    const { commit } = await setupPublicRepo();
    const fetched = await request(app).post('/api/v1/repos/chu/repo/git/fetch').send({
      want: [commit],
      have: [],
    });
    expect(fetched.status).toBe(200);
    expect(fetched.body.complete).toBe(true);
    expect((fetched.body.objects as unknown[]).length).toBeGreaterThan(0);
  });

  it('repo private: an danh nhan 404 o moi route, ke ca fetch', async () => {
    await resetDb(pool);
    resetRateLimit();
    resetRateLimits();
    const created = await createTestUser(pool, { login: 'chukin', password: 'mat-khau-123456' });
    await createRepo(pool, {
      ownerId: created.id,
      ownerKind: 'user',
      name: 'rieng-tu',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    const paths = [
      '/api/v1/repos/chukin/rieng-tu',
      '/api/v1/repos/chukin/rieng-tu/branches',
      `/api/v1/repos/chukin/rieng-tu/commits/${'a'.repeat(64)}`,
      '/api/v1/repos/chukin/rieng-tu/compare/main...feature',
      '/api/v1/repos/chukin/rieng-tu/features',
      '/api/v1/repos/chukin/rieng-tu/events',
    ];
    for (const path of paths) {
      const response = await request(app).get(path);
      expect(response.status, path).toBe(404);
    }
    const fetched = await request(app).post('/api/v1/repos/chukin/rieng-tu/git/fetch').send({ want: [], have: [] });
    expect(fetched.status).toBe(404);
  });

  it('ghi khi an danh thi 401', async () => {
    await setupPublicRepo();
    const update = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .send({ ref: 'refs/heads/main', old: 'a'.repeat(64), new: 'b'.repeat(64) });
    expect(update.status).toBe(401);

    const upload = await request(app).post('/api/v1/repos/chu/repo/git/objects').send({ objects: [] });
    expect(upload.status).toBe(401);
  });

  it('ho so cong khai doc duoc, danh sach repo chi hien public', async () => {
    await setupPublicRepo();
    await createTestUser(pool, { login: 'nguoi-la', password: 'mat-khau-123456' });
    const profile = await request(app).get('/api/v1/users/chu');
    expect(profile.status).toBe(200);
    expect(profile.body.login).toBe('chu');

    const list = await request(app).get('/api/v1/repos');
    expect(list.status).toBe(200);
    const fullNames = (list.body as Array<{ fullName: string }>).map((repo) => repo.fullName);
    expect(fullNames).toContain('chu/repo');
  });

  it('qua han muc an danh thi 429 co Retry-After; dang nhap thi khong bi', async () => {
    await setupPublicRepo();
    let limited = false;
    for (let i = 0; i < 130; i += 1) {
      const response = await request(app).get('/api/v1/repos/chu/repo/branches');
      if (response.status === 429) {
        limited = true;
        expect(response.body.error.code).toBe('rate_limited');
        expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
        break;
      }
      expect(response.status).toBe(200);
    }
    expect(limited).toBe(true);

    await createTestUser(pool, { login: 'docgia2', password: 'mat-khau-123456' });
    const login = await request(app).post('/api/v1/auth/login').send({ username: 'docgia2', password: 'mat-khau-123456' });
    const cookie = String(login.headers['set-cookie']);
    for (let i = 0; i < 5; i += 1) {
      const response = await request(app).get('/api/v1/repos/chu/repo/branches').set('Cookie', cookie);
      expect(response.status).toBe(200);
    }
  });
});

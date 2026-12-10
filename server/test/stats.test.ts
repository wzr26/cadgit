/**
 * API số liệu repo — `GET …/stats` (P6-10).
 *
 * Đúng số liệu trên dữ liệu fixture, đúng quyền (repo private mà người gọi
 * không có quyền trả 404), repo rỗng trả zeros, ref sai trả 404.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { buildSampleHistory, buildTree, type SampleHistory } from './readFixtures.js';
import { blobOf, commitObject, lineEntity } from './factories.js';

describe('API stats (P6-10)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let authorId: number;
  let cookie: string;
  let history: SampleHistory;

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
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    authorId = owner.id;
    await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'mat-khau-123456' });
    cookie = String(login.headers['set-cookie']);
    history = await buildSampleHistory(app, cookie, authorId);
    for (const [name, commit] of [
      ['main', history.main],
      ['feature', history.feature],
      ['topic', history.commits[1] as string],
    ] as Array<[string, string]>) {
      const response = await request(app)
        .post('/api/v1/repos/chu/repo/git/refs/update')
        .set('Cookie', cookie)
        .send({ ref: `refs/heads/${name}`, old: null, new: commit });
      expect(response.status).toBe(200);
    }
  });

  it('dung so lieu tren fixture (main: 8 commit, 3 nhanh)', async () => {
    const response = await request(app).get('/api/v1/repos/chu/repo/stats').set('Cookie', cookie);
    expect(response.status).toBe(200);
    const stats = response.body as {
      ref: string;
      head: string;
      commitCount: number;
      branchCount: number;
      layerCount: number;
      objectCount: number;
      objectTypes: Array<{ type: string; count: number }>;
      contributors: Array<{ user: { id: number; name: string; login: string }; commitCount: number }>;
    };
    expect(stats.ref).toBe('main');
    expect(stats.head).toBe(history.main);
    expect(stats.commitCount).toBe(8);
    expect(stats.branchCount).toBe(3);
    expect(stats.layerCount).toBeGreaterThan(0);
    expect(stats.objectCount).toBeGreaterThan(0);
    // Tong kieu entity bang tong object; sap nhieu nhat truoc; khong co 'unknown'.
    const typeSum = stats.objectTypes.reduce((sum, entry) => sum + entry.count, 0);
    expect(typeSum).toBe(stats.objectCount);
    expect(stats.objectTypes.every(entry => entry.type !== 'unknown')).toBe(true);
    for (let i = 1; i < stats.objectTypes.length; i += 1) {
      expect(stats.objectTypes[i - 1]?.count).toBeGreaterThanOrEqual(stats.objectTypes[i]?.count ?? 0);
    }
    // Moi commit deu cua chu: mot nguoi dong gop, dung so commit.
    expect(stats.contributors).toHaveLength(1);
    expect(stats.contributors[0]?.commitCount).toBe(8);
    expect(stats.contributors[0]?.user.login).toBe('chu');
    // Kiem cheo voi /layers: cung so layer, cung tong object.
    const layers = await request(app).get('/api/v1/repos/chu/repo/layers').set('Cookie', cookie);
    expect(layers.status).toBe(200);
    const items = layers.body as Array<{ objectCount: number }>;
    expect(items.length).toBe(stats.layerCount);
    expect(items.reduce((sum, item) => sum + item.objectCount, 0)).toBe(stats.objectCount);
  });

  it('push commit moi thi so lieu doi ngay (cache theo root)', async () => {
    const before = await request(app).get('/api/v1/repos/chu/repo/stats').set('Cookie', cookie);
    expect(before.status).toBe(200);
    expect(before.body.commitCount).toBe(8);

    // Push mot commit moi chi co 1 Line: so lieu phai doi ngay, khong dinh cache.
    const blob = blobOf(lineEntity(2, 2, 3, 3));
    const tree = buildTree([
      { name: 'A', objects: [['aaaaaaaa-aaaa-4aaa-8aaa-000000000009', blob.hash]] },
    ]);
    const commit = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'c9 sau khi xem stats',
      parents: [history.main],
      tree: tree.rootHash,
    });
    const upload = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', cookie)
      .send({
        objects: [
          { kind: 'blob', body: blob.body, hash: blob.hash },
          ...tree.objects,
          { kind: 'commit', body: commit.body, hash: commit.hash },
        ],
      });
    expect(upload.status).toBe(200);
    const moved = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/heads/main', old: history.main, new: commit.hash });
    expect(moved.status).toBe(200);

    const after = await request(app).get('/api/v1/repos/chu/repo/stats').set('Cookie', cookie);
    expect(after.status).toBe(200);
    expect(after.body.head).toBe(commit.hash);
    expect(after.body.commitCount).toBe(9);
    expect(after.body.objectCount).toBe(1);
    expect(after.body.objectTypes).toEqual([{ type: 'Line', count: 1 }]);
  });

  it('tham so ref: nhanh feature co 4 commit', async () => {
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/stats')
      .query({ ref: 'feature' })
      .set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body.ref).toBe('feature');
    expect(response.body.head).toBe(history.feature);
    expect(response.body.commitCount).toBe(4);
  });

  it('repo rong: head null, cac so bang 0', async () => {
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo-trong',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    const response = await request(app).get('/api/v1/repos/chu/repo-trong/stats').set('Cookie', cookie);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      ref: 'main',
      head: null,
      commitCount: 0,
      branchCount: 0,
      layerCount: 0,
      objectCount: 0,
      objectTypes: [],
      contributors: [],
    });
  });

  it('quyen: an danh va nguoi ngoai vao repo private -> 404', async () => {
    const anonymous = await request(app).get('/api/v1/repos/chu/repo/stats');
    expect(anonymous.status).toBe(404);

    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ngoai', password: 'mat-khau-123456' });
    const outsider = String(login.headers['set-cookie']);
    const response = await request(app).get('/api/v1/repos/chu/repo/stats').set('Cookie', outsider);
    expect(response.status).toBe(404);
  });

  it('ref khong ton tai -> 404', async () => {
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/stats')
      .query({ ref: 'khong-co' })
      .set('Cookie', cookie);
    expect(response.status).toBe(404);
  });
});

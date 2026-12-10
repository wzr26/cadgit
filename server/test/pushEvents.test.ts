/**
 * Sự kiện `push` giàu dữ liệu (P6-12): `commitCount`, `headMessage` (và
 * `commitCountCapped` khi vượt 100) tính ngay lúc ghi, trong cùng transaction.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createCommit, eventsOf } from './git.js';

describe('su kien push giau du lieu (P6-12)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let authorId: number;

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
  });

  async function cookie(): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'mat-khau-123456' });
    return String(response.headers['set-cookie']);
  }

  async function updateRef(body: Record<string, unknown>, useCookie: string) {
    return request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', useCookie)
      .send(body);
  }

  it('push 1 commit: commitCount 1, headMessage dung', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'khoi tao' });
    const response = await updateRef({ ref: 'refs/heads/main', old: null, new: commit }, c);
    expect(response.status).toBe(200);

    const events = await eventsOf(pool);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('push');
    const data = events[0]?.data as Record<string, unknown>;
    expect(data.old).toBeNull();
    expect(data.new).toBe(commit);
    expect(data.commitCount).toBe(1);
    expect(data.headMessage).toBe('khoi tao');
  });

  it('push 3 commit: dem dung so commit moi', async () => {
    const c = await cookie();
    const c1 = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: c1 }, c)).status).toBe(200);
    const c2 = await createCommit(app, c, { authorId, parents: [c1], message: 'c2' });
    const c3 = await createCommit(app, c, { authorId, parents: [c2], message: 'c3' });
    const c4 = await createCommit(app, c, { authorId, parents: [c3], message: 'c4' });
    expect((await updateRef({ ref: 'refs/heads/main', old: c1, new: c4 }, c)).status).toBe(200);

    const events = await eventsOf(pool);
    expect(events).toHaveLength(2);
    const data = events[1]?.data as Record<string, unknown>;
    expect(data.commitCount).toBe(3);
    expect(data.headMessage).toBe('c4');
  });

  it('push tao nhanh moi (branch_create): khong co commitCount', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: commit }, c)).status).toBe(200);
    const c2 = await createCommit(app, c, { authorId, parents: [commit], message: 'c2' });
    expect((await updateRef({ ref: 'refs/heads/phuong-an-b', old: null, new: c2 }, c)).status).toBe(200);

    const events = await eventsOf(pool);
    expect(events).toHaveLength(2);
    expect(events[1]?.type).toBe('branch_create');
    const data = events[1]?.data as Record<string, unknown>;
    expect(data.commitCount).toBeUndefined();
    expect(data.headMessage).toBeUndefined();
  });

  it('push merge: dem ca nhanh duoc gop', async () => {
    const c = await cookie();
    const c1 = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: c1 }, c)).status).toBe(200);
    const c2 = await createCommit(app, c, { authorId, parents: [c1], message: 'c2 nhanh phu' });
    const merge = await createCommit(app, c, { authorId, parents: [c1, c2], message: 'gop nhanh phu' });
    expect((await updateRef({ ref: 'refs/heads/main', old: c1, new: merge }, c)).status).toBe(200);

    const events = await eventsOf(pool);
    expect(events).toHaveLength(2);
    const data = events[1]?.data as Record<string, unknown>;
    expect(events[1]?.type).toBe('push');
    expect(data.commitCount).toBe(2);
    expect(data.headMessage).toBe('gop nhanh phu');
  });
});

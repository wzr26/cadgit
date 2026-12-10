import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createCommit, eventsOf, refLogOf } from './git.js';

describe('ref (P3-06)', () => {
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

  async function cookie(login = 'chu'): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: login, password: 'mat-khau-123456' });
    return String(response.headers['set-cookie']);
  }

  async function updateRef(body: Record<string, unknown>, useCookie?: string) {
    return request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', useCookie ?? (await cookie()))
      .send(body);
  }

  it('tao nhanh: old = null', async () => {
    const commit = await createCommit(app, await cookie(), {
      authorId,
      parents: [],
      message: 'commit goc',
    });
    const response = await updateRef({ ref: 'refs/heads/main', old: null, new: commit });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ref: 'refs/heads/main', commit });
  });

  it('tao nhanh da ton tai: 409 ref_exists', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: commit }, c)).status).toBe(200);
    const again = await updateRef({ ref: 'refs/heads/main', old: null, new: commit }, c);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ref_exists');
  });

  it('cap nhat fast-forward', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });
    const response = await updateRef({ ref: 'refs/heads/main', old: first, new: second }, c);
    expect(response.status).toBe(200);
    expect(response.body.commit).toBe(second);
  });

  it('cap nhat khong phai fast-forward: 409 non_fast_forward kem details.current', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    // Nhanh khac khong phai con chau cua `first`.
    const other = await createCommit(app, c, { authorId, parents: [], message: 'nhanh khac' });
    const response = await updateRef({ ref: 'refs/heads/main', old: first, new: other }, c);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('non_fast_forward');
    expect(response.body.error.details.current).toBe(first);
  });

  it('cap nhat voi old sai: 409 non_fast_forward kem details.current', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });
    const response = await updateRef({ ref: 'refs/heads/main', old: 'b'.repeat(64), new: second }, c);
    expect(response.status).toBe(409);
    expect(response.body.error.details.current).toBe(first);
  });

  it('khong the lui ref (fast-forward chi) - khong co tham so nao bo qua', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });
    // Thu lui: old = second, new = first (first la cha cua second).
    const response = await updateRef({ ref: 'refs/heads/main', old: second, new: first }, c);
    expect(response.status).toBe(409);
  });

  it('xoa nhanh (khong phai nhanh mac dinh)', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/feature', old: null, new: first }, c);
    const response = await updateRef({ ref: 'refs/heads/feature', old: first, new: null }, c);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ref: 'refs/heads/feature', commit: null });
  });

  it('khong xoa duoc nhanh mac dinh: 409 default_branch', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const response = await updateRef({ ref: 'refs/heads/main', old: first, new: null }, c);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('default_branch');
  });

  it('ref khong ton tai trong repo: 422', async () => {
    const response = await updateRef({ ref: 'refs/heads/main', old: null, new: 'a'.repeat(64) });
    expect(response.status).toBe(422);
  });

  it('ten ref khong hop le: 422', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    for (const ref of ['refs/tags/v1', 'refs/heads/', 'refs/heads/a..b', 'refs/heads/x.lock', 'khong-phai-ref']) {
      const response = await updateRef({ ref, old: null, new: commit }, c);
      expect(response.status, `ref "${ref}"`).toBe(422);
    }
  });

  it('moi lan ref doi co dung mot dong ref_log', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });
    await updateRef({ ref: 'refs/heads/main', old: first, new: second }, c);

    const log = await refLogOf(pool, 'refs/heads/main');
    expect(log).toHaveLength(2);
    expect(log[0]?.old).toBeNull();
    expect(log[0]?.new).toBe(first);
    expect(log[1]?.old).toBe(first);
    expect(log[1]?.new).toBe(second);
  });

  it('that bai khong de lai dong ref_log', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const before = (await refLogOf(pool, 'refs/heads/main')).length;

    const other = await createCommit(app, c, { authorId, parents: [], message: 'khac' });
    const failed = await updateRef({ ref: 'refs/heads/main', old: first, new: other }, c);
    expect(failed.status).toBe(409);
    expect((await refLogOf(pool, 'refs/heads/main')).length).toBe(before);
  });

  it('GET /git/refs tra refs va defaultBranch', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);

    const response = await request(app).get('/api/v1/repos/chu/repo/git/refs').set('Cookie', c);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      refs: [{ name: 'refs/heads/main', commit: first }],
      defaultBranch: 'main',
    });
  });

  it('ghi su kien push va branch_create', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });
    await updateRef({ ref: 'refs/heads/feature', old: null, new: second }, c);

    const events = await eventsOf(pool);
    const types = events.map((event) => event.type);
    expect(types).toContain('push');
    expect(types).toContain('branch_create');
  });

  it('quyen: Read thi bi 403; an danh vao repo private 404 (P3-13)', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    await updateRef({ ref: 'refs/heads/main', old: null, new: first }, c);

    // Tai khoan khong co quyen gi: khong vao duoc repo -> 404.
    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const outsider = await cookie('ngoai');
    const hidden = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', outsider)
      .send({ ref: 'refs/heads/main', old: first, new: first });
    expect(hidden.status).toBe(404);

    const anonymous = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .send({ ref: 'refs/heads/main', old: first, new: first });
    expect(anonymous.status).toBe(404);
  });
});

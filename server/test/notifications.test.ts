/**
 * P7-04: bình luận pull request, theo dõi repo, thông báo. DB thật (cadgit_test).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';
import { canonicalize, hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { buildTree as buildTestTree } from './readFixtures.js';

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const PASSWORD = 'mat-khau-123456';

function blobAt(x: number): string {
  return canonicalize({
    geom: { position: [x, 0, 0] },
    props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
    type: 'Point',
    v: 1,
  });
}

let pool: Pool;
let app: Express;
let repoId: number;
const ids: Record<string, number> = {};
const cookies: Record<string, string> = {};

beforeAll(() => {
  pool = testPool();
  app = createTestApp(pool);
});

afterAll(async () => {
  await pool.end();
});

async function loginOf(login: string): Promise<string> {
  const response = await request(app).post('/api/v1/auth/login').send({ username: login, password: PASSWORD });
  expect(response.status).toBe(200);
  return String(response.headers['set-cookie']);
}

beforeEach(async () => {
  await resetDb(pool);
  resetRateLimit();
  for (const login of ['chu', 'bob', 'eve', 'mal']) {
    await createTestUser(pool, { login, password: PASSWORD });
    const user = await findUserByLogin(pool, login);
    if (user === undefined) throw new Error('thieu user');
    ids[login] = user.id;
  }
  const repo = await createRepo(pool, {
    ownerId: ids.chu as number,
    ownerKind: 'user',
    name: 'repo',
    visibility: 'private',
    units: 'm',
    orgId: null,
  });
  if (repo === undefined) throw new Error('tao repo that bai');
  repoId = repo.id;
  // bob: Write (theo dõi mặc định); eve: Read (không theo dõi mặc định); mal: không có quyền.
  await pool.query('INSERT INTO repo_collaborators (repo_id, user_id, permission) VALUES ($1, $2, $3), ($1, $4, $5)', [
    repoId,
    ids.bob,
    'write',
    ids.eve,
    'read',
  ]);
  for (const login of ['chu', 'bob', 'eve', 'mal']) cookies[login] = await loginOf(login);
});

async function createCommit(
  parents: readonly string[],
  message: string,
  objects: ReadonlyArray<readonly [string, string]>,
): Promise<string> {
  const wire: Array<{ kind: string; body: string; hash: string }> = [];
  const entries: Array<[string, string]> = [];
  for (const [oid, body] of objects) {
    const hash = hashObject('blob', body);
    wire.push({ kind: 'blob', body, hash });
    entries.push([oid, hash]);
  }
  const tree = buildTestTree([{ name: 'A', objects: entries }]);
  wire.push(...tree.objects);
  const commitBody = canonicalize({
    author: { id: ids.chu, name: 'Chu' },
    message,
    parents: [...parents],
    time: '2026-10-16T09:00:00Z',
    tree: tree.rootHash,
    v: 1,
  });
  const commit = hashObject('commit', commitBody);
  wire.push({ kind: 'commit', body: commitBody, hash: commit });
  const response = await request(app)
    .post('/api/v1/repos/chu/repo/git/objects')
    .set('Cookie', cookies.chu as string)
    .send({ objects: wire });
  expect(response.status).toBe(200);
  return commit;
}

async function setRef(ref: string, commit: string, old: string | null, who = 'chu'): Promise<void> {
  const response = await request(app)
    .post('/api/v1/repos/chu/repo/git/refs/update')
    .set('Cookie', cookies[who] as string)
    .send({ ref, old, new: commit });
  if (response.status !== 200) throw new Error(`setRef: ${response.status} ${JSON.stringify(response.body)}`);
}

async function notificationsOf(who: string, query = '') {
  const response = await request(app)
    .get(`/api/v1/notifications${query}`)
    .set('Cookie', cookies[who] as string);
  expect(response.status).toBe(200);
  return response.body as {
    unreadCount: number;
    items: Array<{ id: number; kind: string; read: boolean; repo: { owner: string; name: string }; actor: { login: string } | null; data: Record<string, unknown> }>;
  };
}

/** Dựng main (c0) và feature (c1 trên c0); trả hai commit. */
async function baseAndFeature(): Promise<{ c0: string; c1: string }> {
  const c0 = await createCommit([], 'goc', [[OID_1, blobAt(1)]]);
  await setRef('refs/heads/main', c0, null);
  const c1 = await createCommit([c0], 'them', [[OID_2, blobAt(1)]]);
  await setRef('refs/heads/feature', c1, null);
  return { c0, c1 };
}

async function openPr(who: string, title = 'PR thu') {
  return request(app)
    .post('/api/v1/repos/chu/repo/pulls')
    .set('Cookie', cookies[who] as string)
    .send({ title, head: 'feature', base: 'main' });
}

function commentsUrl(number: number, id?: number): string {
  return `/api/v1/repos/chu/repo/pulls/${number}/comments${id === undefined ? '' : `/${id}`}`;
}

describe('thong bao khi push (P7-04)', () => {
  it('push nhanh mac dinh: nguoi co Write nhan, nguoi gay ra va nguoi chi Read khong nhan; mot push mot thong bao', async () => {
    const c0 = await createCommit([], 'goc', [[OID_1, blobAt(1)]]);
    await setRef('refs/heads/main', c0, null);
    const before = await notificationsOf('bob');
    expect(before.items).toHaveLength(1); // tao nhanh mac dinh cung la mot push
    await pool.query('DELETE FROM notifications');

    const c1 = await createCommit([c0], 'm1', [[OID_2, blobAt(1)]]);
    const c2 = await createCommit([c1], 'm2', [[OID_3, blobAt(1)]]);
    await setRef('refs/heads/main', c2, c0);

    const bob = await notificationsOf('bob');
    expect(bob.items).toHaveLength(1);
    expect(bob.unreadCount).toBe(1);
    expect(bob.items[0]).toMatchObject({
      kind: 'push',
      read: false,
      repo: { owner: 'chu', name: 'repo' },
      actor: { login: 'chu' },
    });
    expect(bob.items[0]?.data).toMatchObject({ branch: 'main', commitCount: 2, headMessage: 'm2' });

    expect((await notificationsOf('chu')).items).toHaveLength(0); // chinh nguoi push
    expect((await notificationsOf('eve')).items).toHaveLength(0); // chi Read, khong theo doi
    expect((await notificationsOf('mal')).items).toHaveLength(0); // khong co quyen
  });

  it('push nhanh khac nhanh mac dinh khong tao thong bao', async () => {
    const { c1 } = await baseAndFeature();
    await pool.query('DELETE FROM notifications');
    const c2 = await createCommit([c1], 'them tiep', [[OID_3, blobAt(1)]]);
    await setRef('refs/heads/feature', c2, c1);
    const count = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM notifications');
    expect(count.rows[0]?.count).toBe('0');
  });
});

describe('theo doi repo (P7-04)', () => {
  it('GET/PUT/DELETE subscription: mac dinh theo quyen, nguoi Read theo doi duoc, nguoi Write bo theo doi duoc', async () => {
    const get = async (who: string) =>
      request(app).get('/api/v1/repos/chu/repo/subscription').set('Cookie', cookies[who] as string);
    expect((await get('bob')).body).toEqual({ subscribed: true, source: 'default' });
    expect((await get('eve')).body).toEqual({ subscribed: false, source: 'none' });
    expect((await get('mal')).status).toBe(404);
    expect((await request(app).get('/api/v1/repos/chu/repo/subscription')).status).toBe(401);

    const put = await request(app).put('/api/v1/repos/chu/repo/subscription').set('Cookie', cookies.eve as string);
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ subscribed: true, source: 'explicit' });
    const del = await request(app).delete('/api/v1/repos/chu/repo/subscription').set('Cookie', cookies.bob as string);
    expect(del.body).toEqual({ subscribed: false, source: 'explicit' });
    expect((await get('bob')).body).toEqual({ subscribed: false, source: 'explicit' });
    expect((await request(app).put('/api/v1/repos/chu/repo/subscription').set('Cookie', cookies.mal as string)).status).toBe(404);

    const c0 = await createCommit([], 'goc', [[OID_1, blobAt(1)]]);
    await setRef('refs/heads/main', c0, null);
    expect((await notificationsOf('eve')).items).toHaveLength(1);
    expect((await notificationsOf('bob')).items).toHaveLength(0);
  });
});

describe('binh luan pull request (P7-04)', () => {
  it('PR mo, binh luan, merge: dung nguoi nhan cho tung loai su kien', async () => {
    await baseAndFeature();
    await pool.query('DELETE FROM notifications');
    // bob mo PR; chu (Write, theo doi mac dinh) nhan pull_open.
    const opened = await openPr('bob', 'PR cua bob');
    expect(opened.status).toBe(201);
    const number = opened.body.number as number;
    expect((await notificationsOf('chu')).items.map((item) => item.kind)).toEqual(['pull_open']);
    expect((await notificationsOf('bob')).items).toHaveLength(0);
    expect((await notificationsOf('eve')).items).toHaveLength(0);

    // chu binh luan: bob (tac gia PR) nhan; chu khong nhan; eve khong nhan.
    const comment = await request(app)
      .post(commentsUrl(number))
      .set('Cookie', cookies.chu as string)
      .send({ body: 'Xem lai doan nay', oid: OID_2.toUpperCase() });
    expect(comment.status).toBe(201);
    expect(comment.body).toMatchObject({ body: 'Xem lai doan nay', oid: OID_2, pullNumber: number });
    const bob = await notificationsOf('bob');
    expect(bob.items.map((item) => item.kind)).toEqual(['pull_comment']);
    expect(bob.items[0]?.data).toMatchObject({ number, commentId: comment.body.id, excerpt: 'Xem lai doan nay' });
    expect((await notificationsOf('chu')).items.map((item) => item.kind)).toEqual(['pull_open']);

    // bob bo theo doi repo nhung van la tac gia PR: van nhan binh luan va merge.
    await request(app).delete('/api/v1/repos/chu/repo/subscription').set('Cookie', cookies.bob as string);
    await request(app)
      .post(commentsUrl(number))
      .set('Cookie', cookies.chu as string)
      .send({ body: 'Them mot y nua' });
    expect((await notificationsOf('bob')).items.filter((item) => item.kind === 'pull_comment')).toHaveLength(2);

    const merged = await request(app)
      .post(`/api/v1/repos/chu/repo/pulls/${number}/merge`)
      .set('Cookie', cookies.chu as string);
    expect(merged.status).toBe(200);
    const bobAfter = await notificationsOf('bob');
    expect(bobAfter.items.some((item) => item.kind === 'pull_merge' && item.data.number === number)).toBe(true);
    expect((await notificationsOf('eve')).items).toHaveLength(0);
    expect((await notificationsOf('mal')).items).toHaveLength(0);
  });

  it('doc, sua, xoa: chi tac gia; nguoi khong co quyen Read bi 404; an danh doc repo private bi 404', async () => {
    await baseAndFeature();
    const { body: pull } = await openPr('chu');
    const number = pull.number as number;
    const created = await request(app).post(commentsUrl(number)).set('Cookie', cookies.eve as string).send({ body: 'Y kien cua eve' });
    expect(created.status).toBe(201);
    const id = created.body.id as number;

    const list = await request(app).get(commentsUrl(number)).set('Cookie', cookies.bob as string);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ id, body: 'Y kien cua eve', oid: null, updatedAt: null });
    expect(list.body[0].author.login).toBe('eve');

    expect((await request(app).get(commentsUrl(number)).set('Cookie', cookies.mal as string)).status).toBe(404);
    expect((await request(app).get(commentsUrl(number))).status).toBe(404);
    expect(
      (await request(app).post(commentsUrl(number)).set('Cookie', cookies.mal as string).send({ body: 'x' })).status,
    ).toBe(404);
    expect((await request(app).post(commentsUrl(number)).send({ body: 'x' })).status).toBe(401);
    expect((await request(app).get(commentsUrl(999)).set('Cookie', cookies.bob as string)).status).toBe(404);

    // Người khác (kể cả chủ repo) không sửa/xóa được.
    expect((await request(app).patch(commentsUrl(number, id)).set('Cookie', cookies.chu as string).send({ body: 'sua' })).status).toBe(403);
    expect((await request(app).delete(commentsUrl(number, id)).set('Cookie', cookies.chu as string)).status).toBe(403);
    expect((await request(app).patch(commentsUrl(number, id)).set('Cookie', cookies.mal as string).send({ body: 'sua' })).status).toBe(404);

    const edited = await request(app).patch(commentsUrl(number, id)).set('Cookie', cookies.eve as string).send({ body: 'Da sua' });
    expect(edited.status).toBe(200);
    expect(edited.body.body).toBe('Da sua');
    expect(edited.body.updatedAt).not.toBeNull();
    expect((await request(app).delete(commentsUrl(number, id)).set('Cookie', cookies.eve as string)).status).toBe(204);
    expect((await request(app).get(commentsUrl(number)).set('Cookie', cookies.bob as string)).body).toEqual([]);
  });

  it('kiem tra dau vao: rong, qua dai, oid sai deu 422', async () => {
    await baseAndFeature();
    const { body: pull } = await openPr('chu');
    const post = (payload: unknown) =>
      request(app).post(commentsUrl(pull.number)).set('Cookie', cookies.chu as string).send(payload as object);
    expect((await post({ body: '   ' })).status).toBe(422);
    expect((await post({})).status).toBe(422);
    expect((await post({ body: 'a'.repeat(20001) })).status).toBe(422);
    expect((await post({ body: 'ok', oid: 'khong-phai-uuid' })).status).toBe(422);
    expect((await post({ body: 'a'.repeat(20000) })).status).toBe(201);
  });

  it('noi dung HTML duoc luu va tra nguyen van (web hien nhu van ban)', async () => {
    await baseAndFeature();
    const { body: pull } = await openPr('chu');
    const evil = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const created = await request(app).post(commentsUrl(pull.number)).set('Cookie', cookies.chu as string).send({ body: evil });
    expect(created.status).toBe(201);
    expect(created.body.body).toBe(evil);
    expect(created.headers['content-type']).toMatch(/application\/json/);
    const list = await request(app).get(commentsUrl(pull.number)).set('Cookie', cookies.chu as string);
    expect(list.body[0].body).toBe(evil);
  });

  it('binh luan gan object: liet ke theo oid qua moi PR', async () => {
    await baseAndFeature();
    const { body: pull } = await openPr('chu');
    await request(app).post(commentsUrl(pull.number)).set('Cookie', cookies.bob as string).send({ body: 've object', oid: OID_2 });
    await request(app).post(commentsUrl(pull.number)).set('Cookie', cookies.bob as string).send({ body: 'chung' });
    const list = await request(app).get(`/api/v1/repos/chu/repo/objects/${OID_2}/comments`).set('Cookie', cookies.eve as string);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ body: 've object', oid: OID_2, pullNumber: pull.number, pullTitle: 'PR thu' });
    expect((await request(app).get(`/api/v1/repos/chu/repo/objects/${OID_2}/comments`).set('Cookie', cookies.mal as string)).status).toBe(404);
    expect((await request(app).get('/api/v1/repos/chu/repo/objects/khong-hop-le/comments').set('Cookie', cookies.eve as string)).status).toBe(422);
  });
});

describe('API thong bao (P7-04)', () => {
  it('danh dau da doc chi tac dong thong bao cua chinh minh; loc unread va phan trang', async () => {
    const c0 = await createCommit([], 'goc', [[OID_1, blobAt(1)]]);
    await setRef('refs/heads/main', c0, null);
    const c1 = await createCommit([c0], 'm1', [[OID_2, blobAt(1)]]);
    await setRef('refs/heads/main', c1, c0);
    const bob = await notificationsOf('bob');
    expect(bob.items).toHaveLength(2);
    expect(bob.unreadCount).toBe(2);
    const [newest, older] = bob.items as [typeof bob.items[0], typeof bob.items[0]];
    expect(newest.id).toBeGreaterThan(older.id);

    const page = await notificationsOf('bob', `?limit=1&before=${newest.id}`);
    expect(page.items.map((item) => item.id)).toEqual([older.id]);

    const unread = await request(app).get('/api/v1/notifications/unread-count').set('Cookie', cookies.bob as string);
    expect(unread.body).toEqual({ unreadCount: 2 });

    // Id của người khác bị bỏ qua.
    const foreign = await request(app).post('/api/v1/notifications/read').set('Cookie', cookies.eve as string).send({ ids: [newest.id] });
    expect(foreign.status).toBe(200);
    expect((await notificationsOf('bob')).unreadCount).toBe(2);

    const one = await request(app).post('/api/v1/notifications/read').set('Cookie', cookies.bob as string).send({ ids: [newest.id] });
    expect(one.body).toEqual({ unreadCount: 1 });
    expect((await notificationsOf('bob', '?unread=true')).items.map((item) => item.id)).toEqual([older.id]);
    const all = await request(app).post('/api/v1/notifications/read').set('Cookie', cookies.bob as string).send({ all: true });
    expect(all.body).toEqual({ unreadCount: 0 });

    expect((await request(app).post('/api/v1/notifications/read').set('Cookie', cookies.bob as string).send({})).status).toBe(422);
    expect((await request(app).get('/api/v1/notifications')).status).toBe(401);
    expect((await request(app).post('/api/v1/notifications/read').send({ all: true })).status).toBe(401);
  });

  it('mat quyen Read: thong bao cu bi an va khong nhan thong bao moi', async () => {
    await request(app).put('/api/v1/repos/chu/repo/subscription').set('Cookie', cookies.eve as string);
    const c0 = await createCommit([], 'goc', [[OID_1, blobAt(1)]]);
    await setRef('refs/heads/main', c0, null);
    const eve = await notificationsOf('eve');
    expect(eve.items).toHaveLength(1);
    expect(eve.unreadCount).toBe(1);

    await pool.query('DELETE FROM repo_collaborators WHERE repo_id = $1 AND user_id = $2', [repoId, ids.eve]);
    const hidden = await notificationsOf('eve');
    expect(hidden.items).toHaveLength(0);
    expect(hidden.unreadCount).toBe(0);

    const c1 = await createCommit([c0], 'm1', [[OID_2, blobAt(1)]]);
    await setRef('refs/heads/main', c1, c0);
    const stored = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM notifications WHERE account_id = $1',
      [ids.eve],
    );
    expect(stored.rows[0]?.count).toBe('1'); // chi cai cu; khong them cai moi

    // Có lại quyền thì thấy lại thông báo cũ (chưa bị xóa, chỉ ẩn).
    await pool.query('INSERT INTO repo_collaborators (repo_id, user_id, permission) VALUES ($1, $2, $3)', [repoId, ids.eve, 'read']);
    expect((await notificationsOf('eve')).items).toHaveLength(1);
  });

  it('kind va data la mo rong: loai moi khong can doi cau truc', async () => {
    await pool.query(
      `INSERT INTO notifications (account_id, repo_id, kind, actor_id, data) VALUES ($1, $2, 'loai_moi_thu_nghiem', NULL, '{"x":1}')`,
      [ids.bob, repoId],
    );
    const bob = await notificationsOf('bob');
    expect(bob.items[0]).toMatchObject({ kind: 'loai_moi_thu_nghiem', actor: null, data: { x: 1 } });
  });
});

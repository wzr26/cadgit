/**
 * P7-01: API pull request. Dùng DB thật (cadgit_test), không mock.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';
import { buildTree, canonicalize, hashObject, mergeSnapshots, parseCommitBody } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { loadTreeClosure, snapshotOf } from '../src/git/commitIngest.js';
import { createRepo } from '../src/repos/repository.js';
import { setCollaborator } from '../src/repos/collaborators.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { buildTree as buildTestTree } from './readFixtures.js';
import { eventsOf, refLogOf } from './git.js';

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_3 = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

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
let cookie: string;
let authorId: number;
let repoId: number;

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
  const repo = await createRepo(pool, {
    ownerId: owner.id,
    ownerKind: 'user',
    name: 'repo',
    visibility: 'private',
    units: 'm',
    orgId: null,
  });
  if (repo === undefined) throw new Error('tao repo that bai');
  repoId = repo.id;
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: 'chu', password: 'mat-khau-123456' });
  cookie = String(login.headers['set-cookie']);
});

/** Nạp commit với bucket đúng tiền tố oid (`test/git.ts` chỉ dùng cho oid '3f...'). */
async function createPullCommit(input: {
  readonly parents: readonly string[];
  readonly message: string;
  readonly objects: ReadonlyArray<readonly [string, string]>;
}): Promise<string> {
  const objects: Array<{ kind: string; body: string; hash: string }> = [];
  const entries: Array<[string, string]> = [];
  for (const [oid, body] of input.objects) {
    const hash = hashObject('blob', body);
    objects.push({ kind: 'blob', body, hash });
    entries.push([oid, hash]);
  }
  const tree = buildTestTree([{ name: 'A', objects: entries }]);
  objects.push(...tree.objects);
  const commitBody = canonicalize({
    author: { id: authorId, name: 'Chu' },
    message: input.message,
    parents: [...input.parents],
    time: '2026-10-16T09:00:00Z',
    tree: tree.rootHash,
    v: 1,
  });
  const commitHash = hashObject('commit', commitBody);
  objects.push({ kind: 'commit', body: commitBody, hash: commitHash });

  const response = await request(app)
    .post('/api/v1/repos/chu/repo/git/objects')
    .set('Cookie', cookie)
    .send({ objects });
  expect(response.status).toBe(200);
  return commitHash;
}

async function setRef(ref: string, commit: string, old: string | null): Promise<void> {
  const response = await request(app)
    .post('/api/v1/repos/chu/repo/git/refs/update')
    .set('Cookie', cookie)
    .send({ ref, old, new: commit });
  if (response.status !== 200) {
    throw new Error(`setRef that bai: ${response.status} ${JSON.stringify(response.body)}`);
  }
}

async function openPr(input: { title?: string; head: string; base: string }, c = cookie) {
  return request(app)
    .post('/api/v1/repos/chu/repo/pulls')
    .set('Cookie', c)
    .send({ title: input.title ?? 'PR thu nghiem', head: input.head, base: input.base });
}

async function mergePr(number: number, c = cookie) {
  return request(app)
    .post(`/api/v1/repos/chu/repo/pulls/${number}/merge`)
    .set('Cookie', c);
}

async function loginOf(login: string): Promise<string> {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: login, password: 'mat-khau-123456' });
  expect(response.status).toBe(200);
  return String(response.headers['set-cookie']);
}

describe('pull request (P7-01)', () => {
  it('mo PR: head/base phai ton tai va khac nhau; trung cap mo -> 409', async () => {
    const c0 = await createPullCommit({
      parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]],
    });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({
      parents: [c0], message: 'tren nhanh', objects: [[OID_2, blobAt(1)]],
    });
    await setRef('refs/heads/feature', c1, null);

    const same = await openPr({ head: 'main', base: 'main' });
    expect(same.status).toBe(422);
    expect(same.body.error.code).toBe('validation_failed');

    const missing = await openPr({ head: 'khong-co', base: 'main' });
    expect(missing.status).toBe(404);

    const created = await openPr({ title: 'PR thu nhat', head: 'feature', base: 'main' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      number: 1,
      title: 'PR thu nhat',
      state: 'open',
      head: 'feature',
      base: 'main',
      mergeable: true,
    });
    expect(created.body.author.id).toBe(authorId);
    expect(created.body.author.name.length).toBeGreaterThan(0);

    const duplicate = await openPr({ head: 'feature', base: 'main' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('conflict');

    const events = await eventsOf(pool);
    expect(events.filter((event) => event.type === 'pull_open')).toHaveLength(1);
  });

  it('cap so thu tu bang dong dem: dong PR roi mo PR khac van tang dan', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({ parents: [c0], message: 'a', objects: [[OID_2, blobAt(1)]] });
    const c2 = await createPullCommit({ parents: [c0], message: 'b', objects: [[OID_3, blobAt(1)]] });
    await setRef('refs/heads/nhanh-a', c1, null);
    await setRef('refs/heads/nhanh-b', c2, null);

    const first = await openPr({ head: 'nhanh-a', base: 'main' });
    expect(first.status).toBe(201);
    expect((await request(app).patch('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie).send({ state: 'closed' })).status).toBe(200);

    const second = await openPr({ head: 'nhanh-b', base: 'main' });
    expect(second.status).toBe(201);
    expect(second.body.number).toBe(2);
  });

  it('doc: mergeable, ahead/behind va danh sach thay doi tu compare', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({ parents: [c0], message: 'them', objects: [[OID_2, blobAt(1)]] });
    await setRef('refs/heads/feature', c1, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);

    const list = await request(app).get('/api/v1/repos/chu/repo/pulls').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].mergeable).toBe(true);

    const detail = await request(app).get('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ mergeable: true, ahead: 1, behind: 0 });
    expect(detail.body.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ oid: OID_2, change: 'add' })]),
    );
  });

  it('merge fast-forward: khong tao commit moi, ref base tien len head', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({ parents: [c0], message: 'tren nhanh', objects: [[OID_2, blobAt(1)]] });
    await setRef('refs/heads/feature', c1, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);

    const merged = await mergePr(1);
    expect(merged.status).toBe(200);
    expect(merged.body).toMatchObject({ state: 'merged', mergeCommit: c1 });

    const refs = await request(app).get('/api/v1/repos/chu/repo/git/refs').set('Cookie', cookie);
    expect(refs.body.refs).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'refs/heads/main', commit: c1 })]),
    );
    const logs = await refLogOf(pool, 'refs/heads/main');
    expect(logs).toHaveLength(2);
    expect((await request(app).get('/api/v1/repos/chu/repo/commits/' + c1).set('Cookie', cookie)).status).toBe(200);

    const events = await eventsOf(pool);
    expect(events.filter((event) => event.type === 'pull_merge')).toHaveLength(1);
    expect((await mergePr(1)).status).toBe(422);
  });

  it('merge khong fast-forward: commit hai cha, cay dung buildTree(mergeSnapshots)', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const cMain = await createPullCommit({ parents: [c0], message: 'sua tren main', objects: [[OID_1, blobAt(2)]] });
    await setRef('refs/heads/main', cMain, c0);
    const c1 = await createPullCommit({
      parents: [c0], message: 'them oid moi',
      objects: [[OID_1, blobAt(1)], [OID_2, blobAt(3)]],
    });
    await setRef('refs/heads/feature', c1, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);

    const merged = await mergePr(1);
    expect(merged.status).toBe(200);
    expect(merged.body.state).toBe('merged');
    const hash = String(merged.body.mergeCommit);

    const detail = await request(app).get('/api/v1/repos/chu/repo/commits/' + hash).set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.parents).toEqual([cMain, c1]);
    expect(detail.body.message).toBe('Merge pull request #1 from feature');
    expect(detail.body.author.id).toBe(authorId);

    // review P7-01 mục 1: thân commit merge đi qua cùng bộ kiểm của core-ts.
    const stored = await pool.query<{ body: string }>(
      'SELECT body FROM objects WHERE repo_id = $1 AND hash = $2',
      [repoId, hash],
    );
    const parsedMerge = parseCommitBody(String(stored.rows[0]?.body));
    expect(parsedMerge.parents).toEqual([cMain, c1]);

    const rows = await pool.query<{ hash: string; tree: string }>(
      'SELECT hash, tree FROM commits WHERE repo_id = $1 AND hash = ANY($2::text[])',
      [repoId, [c0, cMain, c1]],
    );
    const treeOf = (commit: string): string => rows.rows.find((row) => row.hash === commit)?.tree ?? '';
    const client = await pool.connect();
    let expectedRoot: string;
    try {
      const store = await loadTreeClosure(client, repoId, [treeOf(c0), treeOf(cMain), treeOf(c1)], false);
      const load = (h: string) => store.get(h);
      const snapshotC0 = snapshotOf(treeOf(c0), load);
      const snapshotMain = snapshotOf(treeOf(cMain), load);
      const snapshotC1 = snapshotOf(treeOf(c1), load);
      const result = mergeSnapshots(snapshotC0, snapshotMain, snapshotC1);
      expect(result.conflicts).toEqual([]);
      expectedRoot = buildTree(result.merged).root;
    } finally {
      client.release();
    }
    expect(detail.body.tree).toBe(expectedRoot);
  });

  it('xung dot: 409 merge_conflict kem danh sach oid (toi da 50)', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const cMain = await createPullCommit({ parents: [c0], message: 'sua tren main', objects: [[OID_1, blobAt(2)]] });
    await setRef('refs/heads/main', cMain, c0);
    const cHead = await createPullCommit({ parents: [c0], message: 'sua tren nhanh', objects: [[OID_1, blobAt(3)]] });
    await setRef('refs/heads/feature', cHead, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);

    const detail = await request(app).get('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie);
    expect(detail.body.mergeable).toBe(false);

    const merged = await mergePr(1);
    expect(merged.status).toBe(409);
    expect(merged.body.error.code).toBe('merge_conflict');
    expect(merged.body.error.details.conflicts).toEqual(
      expect.arrayContaining([expect.objectContaining({ oid: OID_1, kind: 'edit-edit' })]),
    );
    expect(merged.body.error.details.conflicts.length).toBeLessThanOrEqual(50);
    expect((await request(app).get('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie)).body.state).toBe('open');
  });

  it('quyen: Read xem, Triage sua cua nguoi khac, Write merge; private khong Read tra 404', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({ parents: [c0], message: 'nhanh', objects: [[OID_2, blobAt(1)]] });
    await setRef('refs/heads/feature', c1, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);

    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const outsider = await loginOf('ngoai');
    expect((await request(app).get('/api/v1/repos/chu/repo/pulls').set('Cookie', outsider)).status).toBe(404);

    await createTestUser(pool, { login: 'docgia', password: 'mat-khau-123456' });
    const reader = await findUserByLogin(pool, 'docgia');
    if (reader === undefined) throw new Error('thieu user');
    await setCollaborator(pool, repoId, reader.id, 'read', true);
    const readCookie = await loginOf('docgia');
    expect((await request(app).get('/api/v1/repos/chu/repo/pulls/1').set('Cookie', readCookie)).status).toBe(200);
    const forbidden = await openPr({ head: 'feature', base: 'main' }, readCookie);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.details.required).toBe('write');

    await setCollaborator(pool, repoId, reader.id, 'triage', true);
    const patchOther = await request(app)
      .patch('/api/v1/repos/chu/repo/pulls/1')
      .set('Cookie', readCookie)
      .send({ title: 'do boi reader' });
    expect(patchOther.status).toBe(200);
    const mergeAsTriage = await mergePr(1, readCookie);
    expect(mergeAsTriage.status).toBe(403);
    expect(mergeAsTriage.body.error.details.required).toBe('write');

    await setCollaborator(pool, repoId, reader.id, 'write', true);
    expect((await mergePr(1, readCookie)).status).toBe(200);
  });

  it('hai merge dong thoi cua hai PR vao cung base: dung mot thanh cong, con lai 409 va retry duoc', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({ parents: [c0], message: 'a', objects: [[OID_2, blobAt(1)]] });
    const c2 = await createPullCommit({ parents: [c0], message: 'b', objects: [[OID_3, blobAt(1)]] });
    await setRef('refs/heads/nhanh-a', c1, null);
    await setRef('refs/heads/nhanh-b', c2, null);
    expect((await openPr({ head: 'nhanh-a', base: 'main' })).status).toBe(201);
    expect((await openPr({ head: 'nhanh-b', base: 'main' })).status).toBe(201);

    const results = await Promise.all([mergePr(1), mergePr(2)]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual([200, 409]);
    const loser = results.find((result) => result.status === 409);
    expect(loser?.body.error.code).toBe('non_fast_forward');
    expect(loser?.body.error.details.current).toBeTruthy();

    const loserNumber = results[0]?.status === 409 ? 1 : 2;
    expect((await mergePr(loserNumber)).status).toBe(200);
    const refs = await request(app).get('/api/v1/repos/chu/repo/git/refs').set('Cookie', cookie);
    const main = refs.body.refs.find((r: { name: string }) => r.name === 'refs/heads/main');
    expect(main.commit).not.toBe(c0);
  }, 120000);

  it('PR da dong: danh sach tra mergeable = null, chi tiet van tinh mergeable (P7-02)', async () => {
    const c0 = await createPullCommit({ parents: [], message: 'goc', objects: [[OID_1, blobAt(1)]] });
    await setRef('refs/heads/main', c0, null);
    const c1 = await createPullCommit({ parents: [c0], message: 'them', objects: [[OID_2, blobAt(1)]] });
    await setRef('refs/heads/feature', c1, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);
    expect((await request(app).patch('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie).send({ state: 'closed' })).status).toBe(200);

    const list = await request(app).get('/api/v1/repos/chu/repo/pulls?state=closed').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].mergeable).toBeNull();

    const detail = await request(app).get('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ state: 'closed', mergeable: true, ahead: 1, behind: 0 });
  });

  it('P7-02a: chi tiet PR xung dot co conflicts toi da 50 (cung thu tu voi 409); danh sach va PR sach khong co truong nay', async () => {
    const many = Array.from({ length: 55 }, (_, i) => manyOid(i + 1));
    const c0 = await createPullCommit({
      parents: [], message: 'goc', objects: many.map((oid) => [oid, blobAt(1)] as const),
    });
    await setRef('refs/heads/main', c0, null);
    const cMain = await createPullCommit({
      parents: [c0], message: 'sua tren main', objects: many.map((oid) => [oid, blobAt(2)] as const),
    });
    await setRef('refs/heads/main', cMain, c0);
    const cHead = await createPullCommit({
      parents: [c0], message: 'sua tren nhanh', objects: many.map((oid) => [oid, blobAt(3)] as const),
    });
    await setRef('refs/heads/feature', cHead, null);
    expect((await openPr({ head: 'feature', base: 'main' })).status).toBe(201);

    const detail = await request(app).get('/api/v1/repos/chu/repo/pulls/1').set('Cookie', cookie);
    expect(detail.body.mergeable).toBe(false);
    expect(detail.body.conflicts).toHaveLength(50);
    expect(detail.body.conflicts[0]).toEqual({ oid: many[0], layer: null, kind: 'edit-edit' });

    const merged = await mergePr(1);
    expect(merged.status).toBe(409);
    expect(merged.body.error.details.conflicts).toEqual(detail.body.conflicts);
    expect(merged.body.error.details.count).toBe(55);

    const list = await request(app).get('/api/v1/repos/chu/repo/pulls').set('Cookie', cookie);
    expect(list.body[0].mergeable).toBe(false);
    expect(list.body[0]).not.toHaveProperty('conflicts');

    // Cây commit tạo bằng createPullCommit là ảnh chụp đầy đủ, nên phải giữ nguyên 55 object của c0.
    const cClean = await createPullCommit({
      parents: [c0],
      message: 'them moi',
      objects: [...many.map((oid) => [oid, blobAt(1)] as const), [manyOid(100), blobAt(1)] as const],
    });
    await setRef('refs/heads/nhanh-sach', cClean, null);
    expect((await openPr({ head: 'nhanh-sach', base: 'main' })).status).toBe(201);
    const clean = await request(app).get('/api/v1/repos/chu/repo/pulls/2').set('Cookie', cookie);
    expect(clean.body.mergeable).toBe(true);
    expect(clean.body).not.toHaveProperty('conflicts');
  });
});

/** Oid UUID chữ thường cho test nhiều object (P7-02a). */
function manyOid(index: number): string {
  return `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
}

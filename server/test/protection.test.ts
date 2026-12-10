/**
 * P7-03: bảo vệ nhánh. Dùng DB thật (cadgit_test), không mock.
 * Phần thuần (khớp mẫu, chọn quy tắc) là đơn vị nhỏ nằm trong cùng file.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { createRepo } from '../src/repos/repository.js';
import { setCollaborator } from '../src/repos/collaborators.js';
import { patternMatches, patternProblem, ruleFor, type ProtectionRule } from '../src/protection/rules.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createCommit } from './git.js';

const PASSWORD = 'mat-khau-123456';

describe('khop mau nhanh (P7-03, thuan)', () => {
  it('ten day du khop dung mot nhanh; mau * cuoi khop tien to', () => {
    expect(patternMatches('main', 'main')).toBe(true);
    expect(patternMatches('main', 'main2')).toBe(false);
    expect(patternMatches('release/*', 'release/1.0')).toBe(true);
    expect(patternMatches('release/*', 'release')).toBe(false);
    expect(patternMatches('release/*', 'releases/1')).toBe(false);
    expect(patternMatches('*', 'bat-ky')).toBe(true);
  });

  it('nhieu quy tac cung khop: ten day du thang mau; mau dai tien to hon thang mau ngan', () => {
    const rules: ProtectionRule[] = [
      { pattern: '*', requirePullRequest: true, requiredApprovals: 0 },
      { pattern: 'release/*', requirePullRequest: false, requiredApprovals: 0 },
      { pattern: 'release/1.*', requirePullRequest: true, requiredApprovals: 2 },
      { pattern: 'release/1.0', requirePullRequest: false, requiredApprovals: 0 },
    ];
    expect(ruleFor(rules, 'release/1.0')?.pattern).toBe('release/1.0');
    expect(ruleFor(rules, 'release/1.2')?.pattern).toBe('release/1.*');
    expect(ruleFor(rules, 'release/2.0')?.pattern).toBe('release/*');
    expect(ruleFor(rules, 'feature/x')?.pattern).toBe('*');
    expect(ruleFor([{ pattern: 'main', requirePullRequest: true, requiredApprovals: 0 }], 'dev')).toBeUndefined();
  });

  it('kiem tra mau: dau * chi o cuoi, ten nhanh hop le', () => {
    expect(patternProblem('release/*')).toBeNull();
    expect(patternProblem('main')).toBeNull();
    expect(patternProblem('*')).toBeNull();
    expect(patternProblem('a*b')).not.toBeNull();
    expect(patternProblem('a**')).not.toBeNull();
    expect(patternProblem('')).not.toBeNull();
    expect(patternProblem('a..b')).not.toBeNull();
    expect(patternProblem('ten co khoang trang')).not.toBeNull();
  });
});

let pool: Pool;
let app: Express;
let repoId: number;
let ownerId: number;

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
  await createTestUser(pool, { login: 'chu', password: PASSWORD });
  await createTestUser(pool, { login: 'doc', password: PASSWORD });
  await createTestUser(pool, { login: 'ghi', password: PASSWORD });
  const owner = await findUserByLogin(pool, 'chu');
  if (owner === undefined) throw new Error('thieu user');
  ownerId = owner.id;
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
  const writer = await findUserByLogin(pool, 'ghi');
  if (writer === undefined) throw new Error('thieu user ghi');
  await setCollaborator(pool, repoId, writer.id, 'write', false);
});

async function loginOf(login: string): Promise<string> {
  const response = await request(app).post('/api/v1/auth/login').send({ username: login, password: PASSWORD });
  expect(response.status).toBe(200);
  return String(response.headers['set-cookie']);
}

async function putRule(pattern: string, body: Record<string, unknown>, c: string) {
  return request(app)
    .put(`/api/v1/repos/chu/repo/branch-protection/${encodeURIComponent(pattern)}`)
    .set('Cookie', c)
    .send(body);
}

async function updateRef(body: Record<string, unknown>, c: string) {
  return request(app).post('/api/v1/repos/chu/repo/git/refs/update').set('Cookie', c).send(body);
}

describe('API bao ve nhanh (P7-03)', () => {
  it('Admin dat, doc, sua va bo quy tac; quyen Read xem duoc', async () => {
    const owner = await loginOf('chu');
    const put = await putRule('release/*', { requirePullRequest: true, requiredApprovals: 1 }, owner);
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ pattern: 'release/*', requirePullRequest: true, requiredApprovals: 1 });

    const again = await putRule('release/*', { requirePullRequest: false }, owner);
    expect(again.status).toBe(200);
    expect(again.body.requiredApprovals).toBe(0);

    const one = await request(app)
      .get(`/api/v1/repos/chu/repo/branch-protection/${encodeURIComponent('release/*')}`)
      .set('Cookie', owner);
    expect(one.status).toBe(200);
    expect(one.body.requirePullRequest).toBe(false);

    const list = await request(app).get('/api/v1/repos/chu/repo/branch-protection').set('Cookie', owner);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);

    // Quyen Write (khong phai Admin): khong dat duoc quy tac.
    const writerDenied = await putRule('main', { requirePullRequest: true }, await loginOf('ghi'));
    expect(writerDenied.status).toBe(403);
    expect(writerDenied.body.error.details.required).toBe('admin');

    // Nguoi khong co quyen tren repo private: 404.
    const stranger = await request(app)
      .get('/api/v1/repos/chu/repo/branch-protection')
      .set('Cookie', await loginOf('doc'));
    expect(stranger.status).toBe(404);

    const del = await request(app)
      .delete(`/api/v1/repos/chu/repo/branch-protection/${encodeURIComponent('release/*')}`)
      .set('Cookie', owner);
    expect(del.status).toBe(204);
    const gone = await request(app)
      .get(`/api/v1/repos/chu/repo/branch-protection/${encodeURIComponent('release/*')}`)
      .set('Cookie', owner);
    expect(gone.status).toBe(404);
  });

  it('mau khong hop le: 422 validation_failed', async () => {
    const owner = await loginOf('chu');
    const bad = await putRule('a*b', { requirePullRequest: true }, owner);
    expect(bad.status).toBe(422);
    expect(bad.body.error.code).toBe('validation_failed');
  });
});

describe('push vao nhanh duoc bao ve (P7-03)', () => {
  it('cap nhat va xoa nhanh bao ve: 403 protected_branch; tao nhanh moi van duoc; site admin khong duoc mien', async () => {
    const owner = await loginOf('chu');
    const c0 = await createCommit(app, owner, { authorId: ownerId, parents: [], message: 'goc' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: c0 }, owner)).status).toBe(200);
    expect((await putRule('main', { requirePullRequest: true }, owner)).status).toBe(200);

    const c1 = await createCommit(app, owner, { authorId: ownerId, parents: [c0], message: 'them' });
    const direct = await updateRef({ ref: 'refs/heads/main', old: c0, new: c1 }, owner);
    expect(direct.status).toBe(403);
    expect(direct.body.error.code).toBe('protected_branch');

    const del = await updateRef({ ref: 'refs/heads/main', old: c0, new: null }, owner);
    expect(del.status).toBe(403);
    expect(del.body.error.code).toBe('protected_branch');

    // Nhanh khong khop quy tac thi van cap nhat binh thuong.
    expect((await updateRef({ ref: 'refs/heads/dev', old: null, new: c0 }, owner)).status).toBe(200);
    expect((await updateRef({ ref: 'refs/heads/dev', old: c0, new: c1 }, owner)).status).toBe(200);
  });

  it('mau * ap cho nhanh tao sau khi dat quy tac; tao nhanh moi van duoc, cap nhat bi chan', async () => {
    const owner = await loginOf('chu');
    const c0 = await createCommit(app, owner, { authorId: ownerId, parents: [], message: 'goc' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: c0 }, owner)).status).toBe(200);
    expect((await putRule('*', { requirePullRequest: true }, owner)).status).toBe(200);

    const c1 = await createCommit(app, owner, { authorId: ownerId, parents: [c0], message: 'sau' });
    expect((await updateRef({ ref: 'refs/heads/feature/moi', old: null, new: c0 }, owner)).status).toBe(200);
    const blocked = await updateRef({ ref: 'refs/heads/feature/moi', old: c0, new: c1 }, owner);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('protected_branch');
  });

  it('merge PR vao nhanh bao ve van thanh cong (fast-forward va khong fast-forward)', async () => {
    const owner = await loginOf('chu');
    const c0 = await createCommit(app, owner, { authorId: ownerId, parents: [], message: 'goc' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: c0 }, owner)).status).toBe(200);
    const cMain = await createCommit(app, owner, { authorId: ownerId, parents: [c0], message: 'main 2' });
    expect((await updateRef({ ref: 'refs/heads/main', old: c0, new: cMain }, owner)).status).toBe(200);
    const cFeat = await createCommit(app, owner, { authorId: ownerId, parents: [c0], message: 'nhanh' });
    expect((await updateRef({ ref: 'refs/heads/feature', old: null, new: cFeat }, owner)).status).toBe(200);
    expect((await putRule('main', { requirePullRequest: true }, owner)).status).toBe(200);

    const opened = await request(app)
      .post('/api/v1/repos/chu/repo/pulls')
      .set('Cookie', owner)
      .send({ title: 'thu', head: 'feature', base: 'main' });
    expect(opened.status).toBe(201);

    const merged = await request(app).post('/api/v1/repos/chu/repo/pulls/1/merge').set('Cookie', owner);
    expect(merged.status).toBe(200);
    expect(merged.body.state).toBe('merged');
  });

  it('merge vao nhanh co required_approvals > 0: 403 protected_branch, khong ghi ref', async () => {
    const owner = await loginOf('chu');
    const c0 = await createCommit(app, owner, { authorId: ownerId, parents: [], message: 'goc' });
    expect((await updateRef({ ref: 'refs/heads/main', old: null, new: c0 }, owner)).status).toBe(200);
    const cFeat = await createCommit(app, owner, { authorId: ownerId, parents: [c0], message: 'nhanh' });
    expect((await updateRef({ ref: 'refs/heads/feature', old: null, new: cFeat }, owner)).status).toBe(200);
    expect((await putRule('main', { requirePullRequest: true, requiredApprovals: 1 }, owner)).status).toBe(200);
    expect(
      (await request(app).post('/api/v1/repos/chu/repo/pulls').set('Cookie', owner).send({ title: 'thu', head: 'feature', base: 'main' })).status,
    ).toBe(201);

    const merged = await request(app).post('/api/v1/repos/chu/repo/pulls/1/merge').set('Cookie', owner);
    expect(merged.status).toBe(403);
    expect(merged.body.error.code).toBe('protected_branch');
    expect(merged.body.error.details.requiredApprovals).toBe(1);

    const refs = await pool.query<{ commit_hash: string }>(
      "SELECT commit_hash FROM refs WHERE repo_id = $1 AND name = 'refs/heads/main'",
      [repoId],
    );
    expect(refs.rows[0]?.commit_hash).toBe(c0);
  });
});

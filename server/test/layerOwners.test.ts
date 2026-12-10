/**
 * P7-05: chu so huu layer (D48: chi canh bao, khong bao gio chan). DB that, khong mock.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';
import { canonicalize, hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { normalizePattern, patternMatches, ruleFor, type OwnerRule } from '../src/layers/owners.js';
import { findOrg } from '../src/orgs/repository.js';
import { setCollaborator } from '../src/repos/collaborators.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { buildTree as buildTestTree, type LayerSpec } from './readFixtures.js';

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

function user(id: number, name: string): OwnerRule['owners'][number] {
  return { kind: 'user', id, name, memberIds: [] };
}

describe('khop mau layer (don vi)', () => {
  it('chuan hoa theo layerKey va tu choi * khong o cuoi', () => {
    expect(normalizePattern('hien_trang_*')).toBe('HIEN_TRANG_*');
    expect(normalizePattern('  Thiet_Ke ')).toBe('THIET_KE');
    expect(normalizePattern('')).toBeNull();
    expect(normalizePattern('A*B')).toBeNull();
    expect(normalizePattern('A**')).toBeNull();
  });

  it('chinh xac, tien to *, va khong phan biet hoa thuong theo layerKey', () => {
    expect(patternMatches('NHA', 'NHA')).toBe(true);
    expect(patternMatches('NHA', 'NHA_PHU')).toBe(false);
    expect(patternMatches('HIEN_TRANG_*', 'HIEN_TRANG_DUONG')).toBe(true);
    expect(patternMatches('HIEN_TRANG_*', 'HIEN_TRANG_')).toBe(true);
    expect(patternMatches('HIEN_TRANG_*', 'THIET_KE')).toBe(false);
    expect(patternMatches(normalizePattern('hien_trang_*') ?? '', 'HIEN_TRANG_NHA')).toBe(true);
  });

  it('nhieu quy tac: cu the hon thang', () => {
    const rules: OwnerRule[] = [
      { pattern: '*', owners: [user(1, 'tat-ca')] },
      { pattern: 'HIEN_*', owners: [user(2, 'ngan')] },
      { pattern: 'HIEN_TRANG_*', owners: [user(3, 'dai')] },
      { pattern: 'HIEN_TRANG_NHA', owners: [user(4, 'chinh-xac')] },
    ];
    expect(ruleFor(rules, 'HIEN_TRANG_NHA')?.owners[0]?.name).toBe('chinh-xac');
    expect(ruleFor(rules, 'HIEN_TRANG_DUONG')?.owners[0]?.name).toBe('dai');
    expect(ruleFor(rules, 'HIEN_KHAC')?.owners[0]?.name).toBe('ngan');
    expect(ruleFor(rules, 'THIET_KE')?.owners[0]?.name).toBe('tat-ca');
    expect(ruleFor([], 'THIET_KE')).toBeUndefined();
  });
});

let pool: Pool;
let app: Express;
let ids: Record<string, number>;
let cookies: Record<string, string>;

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
  ids = {};
  cookies = {};
  for (const login of ['chu', 'an', 'binh', 'doc']) {
    await createTestUser(pool, { login, password: PASSWORD });
    const row = await findUserByLogin(pool, login);
    if (row === undefined) throw new Error('thieu user');
    ids[login] = row.id;
    cookies[login] = await loginOf(login);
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
  await setCollaborator(pool, repo.id, ids.an as number, 'write', true);
  await setCollaborator(pool, repo.id, ids.binh as number, 'write', true);
  await setCollaborator(pool, repo.id, ids.doc as number, 'read', true);
});

const API = '/api/v1/repos/chu/repo';

async function putOwners(pattern: string, owners: unknown[], who = 'chu') {
  return request(app)
    .put(`${API}/layer-owners/${encodeURIComponent(pattern)}`)
    .set('Cookie', cookies[who] as string)
    .send({ owners });
}

async function makeCommit(input: {
  readonly who: string;
  readonly parents: readonly string[];
  readonly layers: readonly LayerSpec[];
  readonly repoPath?: string;
}): Promise<string> {
  const objects: Array<{ kind: string; body: string; hash: string }> = [];
  const layers = input.layers.map((layer) => ({
    ...layer,
    objects: layer.objects.map(([oid, body]) => {
      const hash = hashObject('blob', body);
      objects.push({ kind: 'blob', body, hash });
      return [oid, hash] as const;
    }),
  }));
  const tree = buildTestTree(layers);
  objects.push(...tree.objects);
  const commitBody = canonicalize({
    author: { id: ids[input.who], name: input.who },
    message: `commit cua ${input.who}`,
    parents: [...input.parents],
    time: '2026-10-16T09:00:00Z',
    tree: tree.rootHash,
    v: 1,
  });
  const commitHash = hashObject('commit', commitBody);
  objects.push({ kind: 'commit', body: commitBody, hash: commitHash });
  const response = await request(app)
    .post(`${input.repoPath ?? API}/git/objects`)
    .set('Cookie', cookies[input.who] as string)
    .send({ objects });
  expect(response.status).toBe(200);
  return commitHash;
}

async function setRef(who: string, ref: string, commit: string, old: string | null, repoPath = API) {
  return request(app)
    .post(`${repoPath}/git/refs/update`)
    .set('Cookie', cookies[who] as string)
    .send({ ref, old, new: commit });
}

async function foreignOf(commit: string, who = 'chu', repoPath = API): Promise<string[]> {
  const response = await request(app).get(`${repoPath}/commits/${commit}`).set('Cookie', cookies[who] as string);
  expect(response.status).toBe(200);
  return response.body.foreignLayers as string[];
}

const L_AN = 'HIEN_TRANG_NHA';
const L_BINH = 'THIET_KE';

async function setupOwners(): Promise<string> {
  const base = await makeCommit({
    who: 'chu',
    parents: [],
    layers: [
      { name: L_AN, objects: [[OID_1, blobAt(1)]] },
      { name: L_BINH, objects: [[OID_2, blobAt(1)]] },
      { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
    ],
  });
  expect((await setRef('chu', 'refs/heads/main', base, null)).status).toBe(200);
  // Quy tac dat SAU commit goc: commit goc khong bi gan co.
  expect((await putOwners('HIEN_TRANG_*', [{ kind: 'user', login: 'an' }])).status).toBe(200);
  expect((await putOwners('THIET_KE', [{ kind: 'user', login: 'binh' }])).status).toBe(200);
  return base;
}

describe('quan ly quy tac chu so huu (API)', () => {
  it('Admin dat, doc, doi, xoa; Read chi xem; ten layer chuan hoa; anonymous private 404', async () => {
    const put = await putOwners('hien_trang_*', [{ kind: 'user', login: 'an' }, { kind: 'user', login: 'binh' }]);
    expect(put.status).toBe(200);
    expect(put.body.pattern).toBe('HIEN_TRANG_*');
    expect(put.body.owners.map((o: { name: string }) => o.name).sort()).toEqual(['an', 'binh']);

    expect((await putOwners('THIET_KE', [{ kind: 'user', login: 'an' }], 'binh')).status).toBe(403);
    expect((await putOwners('A*B', [{ kind: 'user', login: 'an' }])).status).toBe(422);
    expect((await putOwners('X', [{ kind: 'user', login: 'khong-co' }])).status).toBe(422);
    expect((await putOwners('X', [{ kind: 'team', slug: 'khong-co' }])).status).toBe(422);
    expect((await putOwners('X', [])).status).toBe(422);

    const list = await request(app).get(`${API}/layer-owners`).set('Cookie', cookies.doc as string);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);

    const one = await request(app)
      .get(`${API}/layer-owners/${encodeURIComponent('HIEN_TRANG_*')}`)
      .set('Cookie', cookies.doc as string);
    expect(one.status).toBe(200);
    expect(one.body.pattern).toBe('HIEN_TRANG_*');

    expect((await request(app).get(`${API}/layer-owners`)).status).toBe(404);

    const replaced = await putOwners('HIEN_TRANG_*', [{ kind: 'user', login: 'binh' }]);
    expect(replaced.body.owners).toHaveLength(1);

    const target = `${API}/layer-owners/${encodeURIComponent('HIEN_TRANG_*')}`;
    expect((await request(app).delete(target).set('Cookie', cookies.binh as string)).status).toBe(403);
    expect((await request(app).delete(target).set('Cookie', cookies.chu as string)).status).toBe(204);
    expect((await request(app).delete(target).set('Cookie', cookies.chu as string)).status).toBe(404);
  });

  it('check: tra cac layer khong thuoc nguoi goi', async () => {
    await setupOwners();
    const asAn = await request(app)
      .post(`${API}/layer-owners/check`)
      .set('Cookie', cookies.an as string)
      .send({ layers: ['hien_trang_nha', 'Thiet_Ke', 'TU_DO'] });
    expect(asAn.status).toBe(200);
    expect(asAn.body.layers).toEqual([{ layer: L_BINH, owners: 'binh' }]);
    const asBinh = await request(app)
      .post(`${API}/layer-owners/check`)
      .set('Cookie', cookies.binh as string)
      .send({ layers: [L_AN, L_BINH] });
    expect(asBinh.body.layers).toEqual([{ layer: L_AN, owners: 'an' }]);
    expect((await request(app).post(`${API}/layer-owners/check`).send({ layers: [] })).status).toBe(401);
  });
});

describe('co sua layer cua doi khac (tinh luc nap commit)', () => {
  it('A sua layer cua B van push duoc, co foreignLayers; layer cua minh hay layer chua co chu thi khong co', async () => {
    const base = await setupOwners();

    const own = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(5)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(1)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    expect((await setRef('an', 'refs/heads/an-own', own, null)).status).toBe(200);
    expect(await foreignOf(own)).toEqual([]);

    const free = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(1)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(1)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(9)]] },
      ],
    });
    expect(await foreignOf(free)).toEqual([]);

    const foreign = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(1)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(7)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    const push = await setRef('an', 'refs/heads/an-foreign', foreign, null);
    expect(push.status).toBe(200);
    expect(await foreignOf(foreign)).toEqual([L_BINH]);

    const list = await request(app).get(`${API}/commits?ref=an-foreign`).set('Cookie', cookies.chu as string);
    expect(list.status).toBe(200);
    const item = list.body.items.find((entry: { hash: string }) => entry.hash === foreign);
    expect(item.foreignLayers).toEqual([L_BINH]);
    const baseItem = list.body.items.find((entry: { hash: string }) => entry.hash === base);
    expect(baseItem.foreignLayers).toEqual([]);

    const compare = await request(app).get(`${API}/compare/main...an-foreign`).set('Cookie', cookies.chu as string);
    expect(compare.status).toBe(200);
    expect(compare.body.commits[0].foreignLayers).toEqual([L_BINH]);

    const history = await request(app)
      .get(`${API}/objects/${OID_2}/history?ref=an-foreign`)
      .set('Cookie', cookies.chu as string);
    expect(history.status).toBe(200);
    expect(history.body[0].commit.foreignLayers).toEqual([L_BINH]);
  });

  it('object chuyen tu layer cua A sang layer cua B do A lam: co co cho layer cua B', async () => {
    const base = await setupOwners();
    const moved = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [] },
        { name: L_BINH, objects: [[OID_2, blobAt(1)], [OID_1, blobAt(1)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    expect(await foreignOf(moved)).toEqual([L_BINH]);
    // Chieu nguoc: B lam cung viec nay thi layer cua A cung bi cham (object roi khoi layer cua A).
    const back = await makeCommit({
      who: 'binh',
      parents: [base],
      layers: [
        { name: L_AN, objects: [] },
        { name: L_BINH, objects: [[OID_2, blobAt(1)], [OID_1, blobAt(1)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    expect(await foreignOf(back)).toEqual([L_AN]);
  });

  it('thuoc tinh layer doi cung duoc tinh la cham vao layer', async () => {
    const base = await setupOwners();
    const props = { color: 'aci:3', linetype: 'continuous', lineweight: 'default' };
    const changed = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(1)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(1)]], props },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    expect(await foreignOf(changed)).toEqual([L_BINH]);
  });

  it('team la chu: thanh vien team khong bi gan co, nguoi ngoai bi gan co', async () => {
    const chu = cookies.chu as string;
    expect((await request(app).post('/api/v1/orgs').set('Cookie', chu).send({ login: 'tcty' })).status).toBe(201);
    for (const login of ['an', 'binh']) {
      await request(app).put(`/api/v1/orgs/tcty/members/${login}`).set('Cookie', chu).send({ role: 'member' });
    }
    expect(
      (await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', chu).send({ name: 'Doi Binh' })).status,
    ).toBe(201);
    expect(
      (await request(app).put('/api/v1/orgs/tcty/teams/doi-binh/members/binh').set('Cookie', chu).send({})).status,
    ).toBeLessThan(300);
    const org = await findOrg(pool, 'tcty');
    if (org === undefined) throw new Error('thieu org');
    const repo2 = await createRepo(pool, {
      ownerId: org.id,
      ownerKind: 'org',
      name: 'repo2',
      visibility: 'private',
      units: 'm',
      orgId: org.id,
    });
    if (repo2 === undefined) throw new Error('tao repo2 that bai');
    await setCollaborator(pool, repo2.id, ids.an as number, 'write', false);
    await setCollaborator(pool, repo2.id, ids.binh as number, 'write', false);
    const path2 = '/api/v1/repos/tcty/repo2';

    expect(
      (
        await request(app)
          .put(`${path2}/layer-owners/THIET_KE`)
          .set('Cookie', chu)
          .send({ owners: [{ kind: 'team', slug: 'doi-binh' }] })
      ).status,
    ).toBe(200);
    // Team phai thuoc to chuc so huu kho: kho ca nhan khong nhan team.
    expect((await putOwners('THIET_KE', [{ kind: 'team', slug: 'doi-binh' }])).status).toBe(422);

    const layers = (x: number): LayerSpec[] => [{ name: L_BINH, objects: [[OID_2, blobAt(x)]] }];
    const base = await makeCommit({ who: 'chu', parents: [], layers: layers(1), repoPath: path2 });
    const byMember = await makeCommit({ who: 'binh', parents: [base], layers: layers(2), repoPath: path2 });
    const byOutsider = await makeCommit({ who: 'an', parents: [base], layers: layers(3), repoPath: path2 });
    expect(await foreignOf(byMember, 'chu', path2)).toEqual([]);
    expect(await foreignOf(byOutsider, 'chu', path2)).toEqual([L_BINH]);
  });

  it('doi quy tac sau khi nap khong sua co cua commit cu', async () => {
    const base = await setupOwners();
    const foreign = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(1)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(7)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    expect(await foreignOf(foreign)).toEqual([L_BINH]);
    expect((await putOwners('THIET_KE', [{ kind: 'user', login: 'an' }])).status).toBe(200);
    expect(await foreignOf(foreign)).toEqual([L_BINH]);
    expect((await request(app).delete(`${API}/layer-owners/THIET_KE`).set('Cookie', cookies.chu as string)).status).toBe(204);
    expect(await foreignOf(foreign)).toEqual([L_BINH]);
  });

  it('merge PR khong bao gio bi chan vi quyen so huu; commit merge co co theo nguoi bam merge', async () => {
    const base = await setupOwners();
    const foreign = await makeCommit({
      who: 'an',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(1)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(7)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(1)]] },
      ],
    });
    expect((await setRef('an', 'refs/heads/sua-layer-b', foreign, null)).status).toBe(200);
    // main di them mot commit de merge khong phai fast-forward.
    const mainNext = await makeCommit({
      who: 'chu',
      parents: [base],
      layers: [
        { name: L_AN, objects: [[OID_1, blobAt(1)]] },
        { name: L_BINH, objects: [[OID_2, blobAt(1)]] },
        { name: 'TU_DO', objects: [[OID_3, blobAt(2)]] },
      ],
    });
    expect((await setRef('chu', 'refs/heads/main', mainNext, base)).status).toBe(200);

    const open = await request(app)
      .post(`${API}/pulls`)
      .set('Cookie', cookies.an as string)
      .send({ title: 'Sua layer cua doi khac', head: 'sua-layer-b', base: 'main' });
    expect(open.status).toBe(201);
    const merge = await request(app)
      .post(`${API}/pulls/${open.body.number}/merge`)
      .set('Cookie', cookies.an as string);
    expect(merge.status).toBe(200);
    expect(merge.body.state).toBe('merged');
    expect(await foreignOf(merge.body.mergeCommit as string)).toEqual([L_BINH]);
  });

  it('khong co quy tac nao: khong co co va khong ghi dong nao', async () => {
    const base = await makeCommit({ who: 'chu', parents: [], layers: [{ name: L_BINH, objects: [[OID_2, blobAt(1)]] }] });
    const next = await makeCommit({ who: 'an', parents: [base], layers: [{ name: L_BINH, objects: [[OID_2, blobAt(2)]] }] });
    expect(await foreignOf(next)).toEqual([]);
    const rows = await pool.query('SELECT count(*)::int AS n FROM commit_layer_flags');
    expect(rows.rows[0].n).toBe(0);
  });
});

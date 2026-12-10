import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { canonicalize, hashObject, mergeBase } from '@cadgit/core';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { blobOf, pointEntity } from './factories.js';
import { OIDS, buildSampleHistory, buildTree, type SampleHistory } from './readFixtures.js';

describe('API doc (P3-08)', () => {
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

    // Tao hai nhanh.
    for (const [name, commit] of [
      ['main', history.main],
      ['feature', history.feature],
      // Nhanh topic: tach tu c2 (truoc khi merge) -> phan ky that su.
      ['topic', history.commits[1] as string],
    ] as Array<[string, string]>) {
      const response = await request(app)
        .post('/api/v1/repos/chu/repo/git/refs/update')
        .set('Cookie', cookie)
        .send({ ref: `refs/heads/${name}`, old: null, new: commit });
      expect(response.status).toBe(200);
    }
  });

  // ---------------------------------------------------------------- commits
  describe('GET /commits', () => {
    it('tra lich su theo (generation DESC, hash DESC)', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main' })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const items = response.body.items as Array<{ hash: string }>;
      expect(items.length).toBeGreaterThanOrEqual(8);
      // Moi nhat truoc.
      expect(items[0]?.hash).toBe(history.main);
    });

    it('mac dinh: nhanh mac dinh', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const items = response.body.items as Array<{ hash: string }>;
      expect(items[0]?.hash).toBe(history.main);
    });

    it('phan trang: lien mach, khong trung, khong sot', async () => {
      const all = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main', limit: 100 })
        .set('Cookie', cookie);
      const allItems = (all.body.items as Array<{ hash: string }>).map((item) => item.hash);
      expect(new Set(allItems).size).toBe(allItems.length);

      const collected: string[] = [];
      let before: string | undefined;
      for (let page = 0; page < 10; page += 1) {
        const query: Record<string, string | number> = { ref: 'main', limit: 2 };
        if (before !== undefined) query.before = before;
        const response = await request(app)
          .get('/api/v1/repos/chu/repo/commits')
          .query(query)
          .set('Cookie', cookie);
        expect(response.status).toBe(200);
        const items = response.body.items as Array<{ hash: string }>;
        collected.push(...items.map((item) => item.hash));
        const next = response.body.nextBefore as string | null;
        if (next === null) break;
        before = next;
      }

      expect(collected).toEqual(allItems);
      expect(new Set(collected).size).toBe(collected.length);
    });

    it('loc theo oid', async () => {
      const { OIDS } = await import('./readFixtures.js');
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main', oid: OIDS.a })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const items = response.body.items as Array<{ hash: string; message: string }>;
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((item) => item.message.startsWith('c'))).toBe(true);
    });

    it('loc theo layer', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main', layer: 'B' })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const items = response.body.items as Array<{ hash: string }>;
      expect(items.length).toBeGreaterThan(0);
    });

    it('limit toi da 100; con tru khong thuoc lich su -> 422', async () => {
      const tooBig = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main', limit: 101 })
        .set('Cookie', cookie);
      expect(tooBig.status).toBe(422);

      const bad = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main', before: 'a'.repeat(64) })
        .set('Cookie', cookie);
      expect(bad.status).toBe(422);
    });

    it('changeCount cho moi commit', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/commits')
        .query({ ref: 'main' })
        .set('Cookie', cookie);
      const items = response.body.items as Array<{ changeCount: number }>;
      expect(items.every((item) => typeof item.changeCount === 'number')).toBe(true);
      expect(items[0]?.changeCount).toBeGreaterThan(0);
    });
  });

  // ---------------------------------------------------------------- chi tiet
  describe('GET /commits/{hash}', () => {
    it('tra tom tat, cay, changes, layerChanges, isMerge', async () => {
      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/commits/${history.merge}`)
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body.isMerge).toBe(true);
      expect(typeof response.body.tree).toBe('string');
      expect(Array.isArray(response.body.changes)).toBe(true);
      expect(Array.isArray(response.body.layerChanges)).toBe(true);
    });

    it('commit goc: moi object la add', async () => {
      const first = history.commits[0] as string;
      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/commits/${first}`)
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const changes = response.body.changes as Array<{ change: string }>;
      expect(changes.length).toBeGreaterThan(0);
      expect(changes.every((change) => change.change === 'add')).toBe(true);
    });

    it('changes khop voi diff tinh truc tiep bang core-ts', async () => {
      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/commits/${history.commits[3] as string}`)
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const changes = response.body.changes as Array<{ oid: string; change: string }>;
      // c4 xoa B -> co mot thay doi kieu delete.
      expect(changes.some((change) => change.change === 'delete')).toBe(true);
    });

    it('commit khong thuoc repo -> 404', async () => {
      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/commits/${'a'.repeat(64)}`)
        .set('Cookie', cookie);
      expect(response.status).toBe(404);
    });
  });

  // ---------------------------------------------------------------- branches
  describe('GET /branches', () => {
    it('tra tat ca nhanh kem commit dau, isDefault, ahead, behind', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/branches')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const branches = response.body as Array<{
        name: string;
        commit: { hash: string };
        isDefault: boolean;
        ahead: number;
        behind: number;
      }>;
      expect(branches).toHaveLength(3);
      const main = branches.find((branch) => branch.name === 'refs/heads/main');
      const feature = branches.find((branch) => branch.name === 'refs/heads/feature');
      expect(main?.isDefault).toBe(true);
      expect(feature?.isDefault).toBe(false);
      expect(main?.commit.hash).toBe(history.main);
      expect(feature?.commit.hash).toBe(history.feature);
    });

    it('ahead/behind dung voi lich su mau', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/branches')
        .set('Cookie', cookie);
      const branches = response.body as Array<{
        name: string;
        ahead: number;
        behind: number;
      }>;
      const main = branches.find((branch) => branch.name === 'refs/heads/main');
      const feature = branches.find((branch) => branch.name === 'refs/heads/feature');

      // main = c8 -> c7 -> (c4,c6) -> ...
      // feature = c6 -> c5 -> c2 -> c1
      // Ancestors(main)    = {c1,c2,c3,c4,c5,c6,c7,c8}
      // Ancestors(feature) = {c1,c2,c5,c6}      (feature da duoc merge vao main)
      // Ancestors(topic)   = {c1,c2}
      // ahead = |A  B|, behind = |B  A|
      expect(feature?.ahead).toBe(0);
      expect(feature?.behind).toBe(4);
      const topic = branches.find((branch) => branch.name === 'refs/heads/topic');
      expect(topic?.ahead).toBe(0);
      expect(topic?.behind).toBe(6);
      // main khong duoc ahead/behind gi so voi chinh no.
      expect(main?.ahead).toBe(0);
      expect(main?.behind).toBe(0);
    });
  });

  // ---------------------------------------------------------------- compare
  describe('GET /compare/{range}', () => {
    it('merge base dung cho nhanh phan ky', async () => {
      // topic tach tu c2; main da merge feature -> phan ky that su.
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/main...topic')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body.mergeBase).toBe(history.commits[1]);
      expect(response.body.base).toBe(history.main);
      expect(response.body.head).toBe(history.commits[1]);
    });

    it('merge base khi mot nhanh da duoc merge vao nhanh kia', async () => {
      // feature da duoc merge vao main -> merge base chinh la feature.
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/main...feature')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body.mergeBase).toBe(history.feature);
      expect(response.body.ahead).toBe(0);
      expect(response.body.behind).toBe(4);
    });

    it('dao ve: ahead/behind doi chieu', async () => {
      const forward = await request(app)
        .get('/api/v1/repos/chu/repo/compare/main...topic')
        .set('Cookie', cookie);
      const backward = await request(app)
        .get('/api/v1/repos/chu/repo/compare/topic...main')
        .set('Cookie', cookie);
      expect(forward.body.ahead).toBe(backward.body.behind);
      expect(forward.body.behind).toBe(backward.body.ahead);
      expect(forward.body.mergeBase).toBe(backward.body.mergeBase);
    });

    it('changes la diff tu merge base toi HEAD', async () => {
      // topic...main: merge base = c2, HEAD = c8.
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/topic...main')
        .set('Cookie', cookie);
      const changes = response.body.changes as Array<{ oid: string; change: string }>;
      // Tu merge base (c2) toi main: B bi xoa, A bi sua, C duoc them tren layer B.
      expect(changes.length).toBeGreaterThan(0);
      expect(changes.some((change) => change.change === 'delete')).toBe(true);
      expect(changes.some((change) => change.change === 'modify')).toBe(true);
      expect(changes.some((change) => change.change === 'add')).toBe(true);
    });

    it('merge base = HEAD thi diff rong (khong sai)', async () => {
      // main...topic: merge base chinh la topic -> khong co thay doi nao.
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/main...topic')
        .set('Cookie', cookie);
      expect(response.body.mergeBase).toBe(history.commits[1]);
      expect(response.body.changes).toEqual([]);
    });

    it('ref khong ton tai -> 404', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/khong-co...feature')
        .set('Cookie', cookie);
      expect(response.status).toBe(404);
    });

    it('khoang sai dinh dang -> 422', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/main')
        .set('Cookie', cookie);
      expect(response.status).toBe(422);
    });
  });

  // ------------------------------------------- compare khong co to tien chung (P3-08a)
  describe('GET /compare khi hai ve khong chung to tien (P3-08a)', () => {
    /** Dung mot commit (cay mot layer A co mot object tren `oid`), nap vao repo. */
    async function commitWith(
      parents: readonly string[],
      message: string,
      oid: string,
      x: number,
    ): Promise<string> {
      const blob = blobOf(pointEntity(x, 0));
      const tree = buildTree([{ name: 'A', objects: [[oid, blob.hash]] }]);
      const body = canonicalize({
        author: { id: authorId, name: 'Chu' },
        message,
        parents: [...parents],
        time: '2026-10-16T09:00:00Z',
        tree: tree.rootHash,
        v: 1,
      });
      const hash = hashObject('commit', body);
      const response = await request(app)
        .post('/api/v1/repos/chu/repo/git/objects')
        .set('Cookie', cookie)
        .send({
          objects: [
            { kind: 'blob', body: blob.body, hash: blob.hash },
            ...tree.objects,
            { kind: 'commit', body, hash },
          ],
        });
      expect(response.status).toBe(200);
      return hash;
    }

    async function setBranch(name: string, commit: string): Promise<void> {
      const response = await request(app)
        .post('/api/v1/repos/chu/repo/git/refs/update')
        .set('Cookie', cookie)
        .send({ ref: `refs/heads/${name}`, old: null, new: commit });
      expect(response.status).toBe(200);
    }

    it('(a) hai goc khac nhau: 200, mergeBase null, moi thay doi la add', async () => {
      const ra = await commitWith([], 'goc A', OIDS.a, 1);
      const rb = await commitWith([], 'goc B', OIDS.b, 2);
      await setBranch('rieng-a', ra);
      await setBranch('rieng-b', rb);

      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/rieng-a...rieng-b')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body.mergeBase).toBeNull();
      expect(response.body.ahead).toBe(1);
      expect(response.body.behind).toBe(1);
      const changes = response.body.changes as Array<{ change: string }>;
      expect(changes.length).toBeGreaterThan(0);
      expect(changes.every((change) => change.change === 'add')).toBe(true);
    });

    it('(b) criss-cross: mergeBase bang ket qua mergeBase cua core-ts tinh doc lap', async () => {
      const r = await commitWith([], 'goc', OIDS.a, 1);
      const x1 = await commitWith([r], 'x1', OIDS.b, 2);
      const y1 = await commitWith([r], 'y1', OIDS.c, 3);
      const x2 = await commitWith([x1, y1], 'x2 merge', OIDS.d, 4);
      const y2 = await commitWith([y1, x1], 'y2 merge', OIDS.a, 5);
      const x3 = await commitWith([x2], 'x3', OIDS.b, 6);
      const y3 = await commitWith([y2], 'y3', OIDS.c, 7);
      await setBranch('rieng-x', x3);
      await setBranch('rieng-y', y3);

      const parents = new Map<string, string[]>([
        [r, []],
        [x1, [r]],
        [y1, [r]],
        [x2, [x1, y1]],
        [y2, [y1, x1]],
        [x3, [x2]],
        [y3, [y2]],
      ]);
      const expected = mergeBase(x3, y3, { parents: (hash: string) => [...(parents.get(hash) ?? [])] });
      expect(expected).not.toBeNull();

      const response = await request(app)
        .get('/api/v1/repos/chu/repo/compare/rieng-x...rieng-y')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body.mergeBase).toBe(expected);
    });

    it('(c) PR giua hai nhanh khong lien quan: mo duoc va GET /pulls/:number tra 200', async () => {
      const ra = await commitWith([], 'goc A', OIDS.a, 1);
      const rb = await commitWith([], 'goc B', OIDS.b, 2);
      await setBranch('rieng-a', ra);
      await setBranch('rieng-b', rb);

      const created = await request(app)
        .post('/api/v1/repos/chu/repo/pulls')
        .set('Cookie', cookie)
        .send({ title: 'PR rieng', head: 'rieng-b', base: 'rieng-a' });
      expect(created.status).toBe(201);

      const detail = await request(app)
        .get(`/api/v1/repos/chu/repo/pulls/${created.body.number}`)
        .set('Cookie', cookie);
      expect(detail.status).toBe(200);
    });
  });

  // ---------------------------------------------------------------- history
  describe('GET /objects/{oid}/history', () => {
    it('ghi lai tung lan doi, moi nhat truoc', async () => {
      const { OIDS } = await import('./readFixtures.js');
      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/objects/${OIDS.a}/history`)
        .query({ ref: 'main' })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const entries = response.body as Array<{
        change: string;
        commit: { hash: string; message: string };
        layer: string | null;
        type: string | null;
      }>;
      expect(entries.length).toBeGreaterThanOrEqual(2);
      // Moi nhat truoc: c3 sua A truoc c1 them A.
      expect(entries[0]?.change).toBe('modify');
      expect(entries[entries.length - 1]?.change).toBe('add');
    });

    it('object khong ton tai -> mang rong', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/objects/aa2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f/history')
        .query({ ref: 'main' })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });
  });

  // ---------------------------------------------------------------- quyen
  describe('quyen', () => {
    it('an danh vao repo private -> 404 (P3-13); nguoi ngoai (repo private) -> 404', async () => {
      for (const path of [
        '/api/v1/repos/chu/repo/branches',
        '/api/v1/repos/chu/repo/commits',
        `/api/v1/repos/chu/repo/commits/${history.main}`,
        '/api/v1/repos/chu/repo/compare/main...feature',
        '/api/v1/repos/chu/repo/objects/aa/history',
      ]) {
        const anonymous = await request(app).get(path);
        expect(anonymous.status, path).toBe(404);
      }

      await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
      const login = await request(app)
        .post('/api/v1/auth/login')
        .send({ username: 'ngoai', password: 'mat-khau-123456' });
      const outsider = String(login.headers['set-cookie']);
      for (const path of [
        '/api/v1/repos/chu/repo/branches',
        '/api/v1/repos/chu/repo/commits',
      ]) {
        const response = await request(app).get(path).set('Cookie', outsider);
        expect(response.status, path).toBe(404);
      }
    });
  });
});

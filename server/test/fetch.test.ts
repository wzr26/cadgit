import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { canonicalize, hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createCommit, treeObjectsFor } from './git.js';

describe('fetch (P3-07)', () => {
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

  async function fetchObjects(body: Record<string, unknown>, useCookie?: string) {
    return request(app)
      .post('/api/v1/repos/chu/repo/git/fetch')
      .set('Cookie', useCookie ?? (await cookie()))
      .send(body);
  }

  it('repo rong: {objects:[],commits:[],complete:true}', async () => {
    const response = await fetchObjects({ want: [], have: [] });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ objects: [], commits: [], complete: true });
  });

  it('clone rong (have=[]): tra toan bo cay va commit', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'c1' });

    const response = await fetchObjects({ want: [commit], have: [] }, c);
    expect(response.status).toBe(200);
    expect(response.body.commits).toEqual([commit]);
    expect(response.body.complete).toBe(true);
    // Blob, bucket, layer tree, root, commit.
    expect(response.body.objects.length).toBeGreaterThanOrEqual(5);
  });

  it('thu tu: moi tham chieu cua mot object nam truoc no', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    const response = await fetchObjects({ want: [commit], have: [] }, c);

    const objects = response.body.objects as Array<{ hash: string; kind: string; body: string }>;
    const positionOf = new Map(objects.map((object, index) => [object.hash, index]));

    for (const object of objects) {
      const value = JSON.parse(object.body) as {
        layers?: Array<[string, string]>;
        buckets?: Array<[string, string]>;
        objects?: Array<[string, string]>;
        tree?: string;
        parents?: string[];
      };
      const refs = [
        ...(value.layers ?? []).map((entry) => entry[1]),
        ...(value.buckets ?? []).map((entry) => entry[1]),
        ...(value.objects ?? []).map((entry) => entry[1]),
        ...(value.parents ?? []),
        ...(value.tree !== undefined ? [value.tree] : []),
      ];
      for (const ref of refs) {
        if (ref === undefined) continue;
        const refPosition = positionOf.get(ref);
        if (refPosition === undefined) continue;
        expect(refPosition, `object ${object.hash} phai nam sau ${ref}`).toBeLessThan(
          positionOf.get(object.hash) ?? 0,
        );
      }
    }
  });

  it('fetch tang dan: chi tra phan chua co', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });

    const all = await fetchObjects({ want: [second], have: [] }, c);
    expect(all.body.commits).toEqual([first, second]);

    const partial = await fetchObjects({ want: [second], have: [first] }, c);
    expect(partial.body.commits).toEqual([second]);
    // Khong gui lai blob da co.
    expect((partial.body.objects as unknown[]).length).toBeLessThan(
      (all.body.objects as unknown[]).length,
    );
  });

  it('have chua commit ma server khong biet: bo qua, khong loi', async () => {
    const c = await cookie();
    const commit = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    const response = await fetchObjects({ want: [commit], have: ['f'.repeat(64)] }, c);
    expect(response.status).toBe(200);
    expect(response.body.commits).toEqual([commit]);
  });

  it('want khong ton tai: 404 unknown_commit', async () => {
    const response = await fetchObjects({ want: ['a'.repeat(64)], have: [] });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('unknown_commit');
  });

  it('chia lo: moi lo dung o ranh gioi commit, lap lai fetch cho ra het', async () => {
    const c = await cookie();
    // 20 commit moi x moi blob rieng de co nhieu object.
    const commits: string[] = [];
    let parent: string | undefined;
    for (let i = 0; i < 20; i += 1) {
      const body = canonicalize({
        geom: { position: [i, i, 0] },
        props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
        type: 'Point',
        v: 1,
      });
      const hash = hashObject('blob', body);
      const tree = treeObjectsFor(hash);
      const commitBody = canonicalize({
        author: { id: authorId, name: 'Chu' },
        message: `c${i}`,
        parents: parent !== undefined ? [parent] : [],
        time: '2026-10-16T09:00:00Z',
        tree: tree.rootHash,
        v: 1,
      });
      const commitHash = hashObject('commit', commitBody);
      const objects = [
        { kind: 'blob', body, hash },
        ...tree.objects,
        { kind: 'commit', body: commitBody, hash: commitHash },
      ];
      const response = await request(app)
        .post('/api/v1/repos/chu/repo/git/objects')
        .set('Cookie', c)
        .send({ objects });
      expect(response.status).toBe(200);
      commits.push(commitHash);
      parent = commitHash;
    }

    // Mo phong client: nhac lot, lay `have` = commit cuoi nhan duoc, lap lai.
    const received = new Set<string>();
    let have: string[] = [];
    let rounds = 0;
    let complete = false;
    while (!complete && rounds < 40) {
      rounds += 1;
      const response = await fetchObjects(
        { want: [commits[commits.length - 1] as string], have, maxBytes: 2000 },
        c,
      );
      expect(response.status).toBe(200);
      const objects = response.body.objects as Array<{ hash: string }>;
      for (const object of objects) received.add(object.hash);
      for (const commit of response.body.commits as string[]) received.add(commit);
      have = [...received].filter((hash) => commits.includes(hash));
      complete = response.body.complete === true;
    }

    expect(complete).toBe(true);
    expect(rounds).toBeGreaterThan(1);
    // Moi object cua repo deu nhan duoc.
    const all = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM objects',
    );
    expect(received.size).toBe(Number(all.rows[0]?.count ?? '0'));
  });

  it('khong tra commit ma cha cua no chua duoc tra', async () => {
    const c = await cookie();
    const first = await createCommit(app, c, { authorId, parents: [], message: 'c1' });
    const second = await createCommit(app, c, { authorId, parents: [first], message: 'c2' });
    const response = await fetchObjects({ want: [second], have: [] }, c);
    const commits = response.body.commits as string[];
    expect(commits.indexOf(first)).toBeLessThan(commits.indexOf(second));
  });

  it('so truy van SQL: khong phu thuoc so commit (khong N+1)', async () => {
    const c = await cookie();

    // Tao 20 commit, moi commit mot blob rieng.
    const commits: string[] = [];
    let parent: string | undefined;
    for (let i = 0; i < 20; i += 1) {
      const body = canonicalize({
        geom: { position: [i, i, 0] },
        props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
        type: 'Point',
        v: 1,
      });
      const hash = hashObject('blob', body);
      const tree = treeObjectsFor(hash);
      const commitBody = canonicalize({
        author: { id: authorId, name: 'Chu' },
        message: `c${i}`,
        parents: parent !== undefined ? [parent] : [],
        time: '2026-10-16T09:00:00Z',
        tree: tree.rootHash,
        v: 1,
      });
      const commitHash = hashObject('commit', commitBody);
      const upload = await request(app)
        .post('/api/v1/repos/chu/repo/git/objects')
        .set('Cookie', c)
        .send({
          objects: [
            { kind: 'blob', body, hash },
            ...tree.objects,
            { kind: 'commit', body: commitBody, hash: commitHash },
          ],
        });
      expect(upload.status).toBe(200);
      commits.push(commitHash);
      parent = commitHash;
    }

    // Dem so truy van trong MOT lan fetch.
    let count = 0;
    const original = pool.query.bind(pool);
    (pool as unknown as { query: typeof pool.query }).query = ((
      ...args: Parameters<typeof pool.query>
    ) => {
      count += 1;
      return original(...args);
    }) as typeof pool.query;

    const response = await fetchObjects({ want: [commits[commits.length - 1] as string], have: [] }, c);

    (pool as unknown as { query: typeof pool.query }).query = original as typeof pool.query;

    expect(response.status).toBe(200);
    expect(response.body.commits).toHaveLength(20);
    // 20 commit => so truy van phai nho, khong phai 20 lan cho moi commit.
    expect(count, `so truy van: ${count}`).toBeLessThanOrEqual(40);
  }, 60000);

  it('quyen: repo private an danh 404; nguoi ngoai 404 (P3-13 doi 401 thanh 404)', async () => {
    const anonymous = await request(app)
      .post('/api/v1/repos/chu/repo/git/fetch')
      .send({ want: [], have: [] });
    expect(anonymous.status).toBe(404);

    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const outsider = await request(app)
      .post('/api/v1/repos/chu/repo/git/fetch')
      .set('Cookie', await cookie('ngoai'))
      .send({ want: [], have: [] });
    expect(outsider.status).toBe(404);
  });
});

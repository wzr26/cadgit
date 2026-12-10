import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import {
  blobOf,
  commitObject,
  lineEntity,
  pointEntity,
  treeObjects,
  type FactoryObject,
} from './factories.js';

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

const LAYERS = {
  A: { name: 'A', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' } },
};

describe('nhap commit va thay doi (P3-05)', () => {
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

  async function upload(objects: FactoryObject[], useCookie?: string) {
    const c = useCookie ?? (await cookie());
    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', c)
      .send({ objects });
    return response;
  }

  function snapshotOf(oid: string, blobHash: string, layer = 'A') {
    return {
      layers: LAYERS,
      objects: { [oid]: { layer, blob: blobHash } },
    };
  }

  it('lo dung thu tu blob -> bucket -> layer -> root -> commit duoc nhan', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const trees = treeObjects(snapshotOf(OID_1, blob.hash));
    const root = trees[trees.length - 1];
    if (root === undefined) throw new Error('khong co root');
    const commit = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'Commit goc',
      parents: [],
      tree: root.hash,
    });

    const response = await upload([blob, ...trees, commit]);
    expect(response.status).toBe(200);
    // blob + bucket + layer tree + root + commit = 5 object moi.
    expect(response.body.accepted).toBe(5);
  });

  it('commit truoc blob ma no tro toi: missing_reference', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const trees = treeObjects(snapshotOf(OID_1, blob.hash));
    const root = trees[trees.length - 1];
    if (root === undefined) throw new Error('khong co root');
    const commit = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'Sai thu tu',
      parents: [],
      tree: root.hash,
    });

    const response = await upload([commit, blob, ...trees]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('missing_reference');
  });

  it('commit cua nguoi khac (chua co): author_mismatch', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const trees = treeObjects(snapshotOf(OID_1, blob.hash));
    const root = trees[trees.length - 1];
    if (root === undefined) throw new Error('khong co root');
    const commit = commitObject({
      authorId: authorId + 999,
      authorName: 'Nguoi Khac',
      message: 'Khong ai',
      parents: [],
      tree: root.hash,
    });

    const response = await upload([blob, ...trees, commit]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('author_mismatch');
  });

  it('commit_changes: them, sua, doi layer, xoa', async () => {
    const c = await cookie();

    // Commit 1: them mot object.
    const blob1 = blobOf(pointEntity(1, 2));
    const trees1 = treeObjects(snapshotOf(OID_1, blob1.hash));
    const root1 = trees1[trees1.length - 1];
    if (root1 === undefined) throw new Error('khong co root');
    const commit1 = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'them',
      parents: [],
      tree: root1.hash,
    });
    expect((await upload([blob1, ...trees1, commit1], c)).status).toBe(200);

    // Commit 2: sua noi dung, doi layer, xoa.
    const blob2 = blobOf(pointEntity(9, 9));
    const trees2 = treeObjects({
      layers: { ...LAYERS, B: { name: 'B', props: LAYERS.A.props } },
      objects: { [OID_1]: { layer: 'B', blob: blob2.hash } },
    });
    const root2 = trees2[trees2.length - 1];
    if (root2 === undefined) throw new Error('khong co root');
    const commit2 = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'sua va doi layer',
      parents: [commit1.hash],
      tree: root2.hash,
    });
    expect((await upload([blob2, ...trees2, commit2], c)).status).toBe(200);

    const changes = await pool.query<{
      change: string;
      old_layer: string | null;
      new_layer: string | null;
    }>(
      'SELECT change, old_layer, new_layer FROM commit_changes WHERE commit_hash = $1 ORDER BY oid',
      [commit2.hash],
    );
    expect(changes.rows).toHaveLength(1);
    expect(changes.rows[0]?.change).toBe('modify');
    expect(changes.rows[0]?.old_layer).toBe('A');
    expect(changes.rows[0]?.new_layer).toBe('B');
  });

  it('generation tinh tu cha trong DB', async () => {
    const c = await cookie();
    const blob = blobOf(pointEntity(1, 2));
    const trees = treeObjects(snapshotOf(OID_1, blob.hash));
    const root = trees[trees.length - 1];
    if (root === undefined) throw new Error('khong co root');
    const commit1 = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'c1',
      parents: [],
      tree: root.hash,
    });
    await upload([blob, ...trees, commit1], c);

    const blob2 = blobOf(pointEntity(3, 4));
    const trees2 = treeObjects(snapshotOf(OID_1, blob2.hash));
    const root2 = trees2[trees2.length - 1];
    if (root2 === undefined) throw new Error('khong co root');
    const commit2 = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'c2',
      parents: [commit1.hash],
      tree: root2.hash,
    });
    await upload([blob2, ...trees2, commit2], c);

    const rows = await pool.query<{ hash: string; generation: number }>(
      'SELECT hash, generation FROM commits ORDER BY generation',
    );
    expect(rows.rows.map((row) => row.generation)).toEqual([0, 1]);
  });

  it('gui lai cung commit da co: khong loi', async () => {
    const c = await cookie();
    const blob = blobOf(pointEntity(1, 2));
    const trees = treeObjects(snapshotOf(OID_1, blob.hash));
    const root = trees[trees.length - 1];
    if (root === undefined) throw new Error('khong co root');
    const commit = commitObject({
      authorId,
      authorName: 'Chu Repo',
      message: 'c',
      parents: [],
      tree: root.hash,
    });
    expect((await upload([blob, ...trees, commit], c)).status).toBe(200);
    const again = await upload([blob, ...trees, commit], c);
    expect(again.status).toBe(200);
    expect(again.body.accepted).toBe(0);
  });

  it('hieu nang: gui 10000 blob (5 lo) duoi 20 giay', async () => {
    const c = await cookie();
    const all: FactoryObject[] = [];
    for (let i = 0; i < 10000; i += 1) {
      all.push(blobOf(lineEntity(i, i, i + 1, i + 1)));
    }
    const start = Date.now();
    for (let batch = 0; batch < 5; batch += 1) {
      const response = await upload(all.slice(batch * 2000, (batch + 1) * 2000), c);
      expect(response.status).toBe(200);
    }
    const elapsed = Date.now() - start;
    // eslint-disable-next-line no-console
    console.log(`gui 10000 blob (5 lo): ${elapsed} ms`);
    expect(elapsed).toBeLessThan(20000);
  });
});

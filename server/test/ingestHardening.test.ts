/**
 * Probe của PM (`docs/review/BATCH-1.md`) — cây và commit sai phải bị từ chối.
 *
 * Mỗi probe dùng **test HTTP thật** qua `POST /repos/:owner/:repo/git/objects`.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { canonicalize, hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { blobOf, commitObject, pointEntity } from './factories.js';

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_2 = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

describe('probe cua PM (docs/review/BATCH-1.md)', () => {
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

  async function upload(objects: unknown[]) {
    return request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', await cookie())
      .send({ objects });
  }

  /** Dung blob + bucket + layer tree + root hop le (de doi chung). */
  function treeObjects(options: {
    readonly bucketKey?: string;
    readonly bucketObjects?: [string, string][];
    readonly layerName?: string;
    readonly layerProps?: Record<string, string>;
    readonly rootLayers?: [string, number][];
    readonly extraLayer?: Record<string, unknown>;
  }) {
    const blob = blobOf(pointEntity(1, 2));
    const bucketBody = canonicalize({
      objects: options.bucketObjects ?? [[OID_1, blob.hash]],
      t: 'bucket',
      v: 1,
    });
    const bucketHash = hashObject('tree', bucketBody);

    const layerBody = canonicalize({
      buckets: [[options.bucketKey ?? '3f', bucketHash]],
      name: options.layerName ?? 'A',
      props: options.layerProps ?? PROPS,
      t: 'layer',
      v: 1,
      ...(options.extraLayer ?? {}),
    });
    const layerHash = hashObject('tree', layerBody);

    const rootBody = canonicalize({
      layers: (options.rootLayers ?? [['A', 0]]).map(([key, index]) => [
        key,
        index === 0 ? layerHash : hashObject('tree', layerBody),
      ]),
      t: 'root',
      v: 1,
    });
    const rootHash = hashObject('tree', rootBody);

    return {
      objects: [
        { kind: 'blob', body: blob.body, hash: blob.hash },
        { kind: 'tree', body: bucketBody, hash: bucketHash },
        { kind: 'tree', body: layerBody, hash: layerHash },
        { kind: 'tree', body: rootBody, hash: rootHash },
      ],
      rootHash,
    };
  }

  it('probe 1: cung mot oid o hai layer', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const bucketBody = canonicalize({ objects: [[OID_1, blob.hash]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerA = canonicalize({
      buckets: [['3f', bucketHash]],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const layerB = canonicalize({
      buckets: [['3f', bucketHash]],
      name: 'B',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const rootBody = canonicalize({
      layers: [
        ['A', hashObject('tree', layerA)],
        ['B', hashObject('tree', layerB)],
      ],
      t: 'root',
      v: 1,
    });

    const commit = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'probe 1',
      parents: [],
      tree: hashObject('tree', rootBody),
    });

    const response = await upload([
      { kind: 'blob', body: blob.body, hash: blob.hash },
      { kind: 'tree', body: bucketBody, hash: bucketHash },
      { kind: 'tree', body: layerA, hash: hashObject('tree', layerA) },
      { kind: 'tree', body: layerB, hash: hashObject('tree', layerB) },
      { kind: 'tree', body: rootBody, hash: hashObject('tree', rootBody) },
      commit,
    ]);

    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('bad_object');
    expect(response.body.error.details.reason).toBe('tree_invariant');
  });

  it('probe 2: bucket sai tien to', async () => {
    const built = treeObjects({ bucketKey: 'aa' });
    const commit = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'probe 2',
      parents: [],
      tree: built.rootHash,
    });
    const response = await upload([...built.objects, commit]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('tree_invariant');
  });

  it('probe 2b: bucket khong sap xep', async () => {
    const built = treeObjects({
      bucketObjects: [
        [OID_2, 'a'.repeat(64)],
        [OID_1, 'a'.repeat(64)],
      ],
    });
    const commit = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'probe 2b',
      parents: [],
      tree: built.rootHash,
    });
    const response = await upload([...built.objects, commit]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('tree_invariant');
  });

  it('probe 3: commit rac (time rac, 3 cha, message toan khoang trang)', async () => {
    const built = treeObjects({});
    const body = canonicalize({
      author: { id: authorId, name: 'Chu' },
      message: '   ',
      parents: ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)],
      time: 'khong-phai-thoi-gian',
      tree: built.rootHash,
      v: 1,
    });
    const response = await upload([
      ...built.objects,
      { kind: 'commit', body, hash: hashObject('commit', body) },
    ]);
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('bad_object');
    expect(response.body.error.details.reason).toBe('bad_schema');
  });

  it('probe 4: ten layer cam + props sai', async () => {
    const built = treeObjects({
      layerName: 'A<>',
      layerProps: { ...PROPS, color: 'purple' },
    });
    const commit = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'probe 4',
      parents: [],
      tree: built.rootHash,
    });
    const response = await upload([...built.objects, commit]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('bad_schema');
  });
});

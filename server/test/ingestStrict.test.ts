/**
 * Nạp object nghiêm ngặt: fuzz chống 5xx, đủ 8 giá trị `details.reason`, cột
 * `commit_changes.type` và route `/permission` đúng hợp đồng.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { canonicalize, hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import {
  blobOf,
  circleEntity,
  commitObject,
  lineEntity,
  pointEntity,
  type FactoryObject,
} from './factories.js';

const OID_1 = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

/** Enum `sources` đọc thẳng từ `spec/openapi.yaml` (không gõ lại). */
function sourcesEnumFromOpenApi(): string[] {
  const yaml = readFileSync(
    fileURLToPath(new URL('../../spec/openapi.yaml', import.meta.url)),
    'utf8',
  );
  const rest = yaml.slice(yaml.indexOf('/repos/{owner}/{repo}/permission:'));
  const enumMatch = /sources:[\s\S]*?enum:\s*\[([^\]]*)\]/.exec(rest);
  if (enumMatch === null || enumMatch[1] === undefined) {
    throw new Error('khong tim thay enum sources');
  }
  return enumMatch[1]
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

describe('nap object nghiem ngat (P3-05a)', () => {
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

  async function upload(objects: unknown[], useCookie?: string) {
    return request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', useCookie ?? (await cookie()))
      .send({ objects });
  }

  /** Cây hợp lệ: blob + bucket + layer tree + root. */
  function validTree(): { objects: FactoryObject[]; rootHash: string } {
    const blob = blobOf(pointEntity(1, 2));
    const bucketBody = canonicalize({ objects: [[OID_1, blob.hash]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({
      buckets: [['3f', bucketHash]],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const layerHash = hashObject('tree', layerBody);
    const rootBody = canonicalize({ layers: [['A', layerHash]], t: 'root', v: 1 });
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

  // ---------------------------------------------------------------- fuzz
  it('fuzz >= 200 bien dang: khong bao gio 5xx', async () => {
    const random = makeRandom(20261022);
    let checked = 0;

    for (let round = 0; round < 220; round += 1) {
      const tree = validTree();
      const objects: Array<{ kind: string; body: string; hash: string }> = [...tree.objects];
      const target = Math.floor(random() * objects.length);
      const chosen = objects[target];
      if (chosen === undefined) continue;

      const mutated = mutateBody(chosen.body, random);
      objects[target] = {
        kind: chosen.kind,
        body: mutated.body,
        // 50% khi de nguyen hash (loi hash_mismatch), 50% tinh lai hash
        // de loi nghiem ngat cua schema/bat bien moi lo.
        hash: random() < 0.5 ? chosen.hash : hashObject(chosen.kind as 'blob' | 'tree', mutated.body),
      };

      const before = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM objects');
      const response = await upload(objects);
      checked += 1;
      expect([200, 422], `vong ${round}: status ${response.status}`).toContain(response.status);
      expect(response.status, `vong ${round}`).toBeLessThan(500);

      if (response.status === 422) {
        const rows = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM objects');
        expect(rows.rows[0]?.count, `vong ${round}: lot loi phai rollback`).toBe(before.rows[0]?.count);
      }
    }

    expect(checked).toBeGreaterThanOrEqual(200);
  });

  // ---------------------------------------------------------------- 8 ly do
  it('bad_hash_format', async () => {
    const tree = validTree();
    const objects = tree.objects.map((object, index) =>
      index === 0 ? { ...object, hash: 'khong-phai-hash' } : object,
    );
    const response = await upload(objects);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('bad_hash_format');
  });

  it('hash_mismatch', async () => {
    const tree = validTree();
    const objects = tree.objects.map((object, index) =>
      index === 0 ? { ...object, hash: 'a'.repeat(64) } : object,
    );
    const response = await upload(objects);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('hash_mismatch');
  });

  it('not_canonical', async () => {
    const tree = validTree();
    const objects = tree.objects.map((object, index) => {
      if (index !== 0) return object;
      const body = `${object.body} `;
      return { ...object, body, hash: hashObject('blob', body) };
    });
    const response = await upload(objects);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('not_canonical');
  });

  it('bad_schema', async () => {
    const body = '{"geom":{},"props":{},"type":"Point","v":1}';
    const response = await upload([
      { kind: 'blob', body, hash: hashObject('blob', body) },
    ]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('bad_schema');
  });

  it('missing_reference', async () => {
    const bucketBody = canonicalize({ objects: [[OID_1, 'b'.repeat(64)]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    const layerBody = canonicalize({
      buckets: [['3f', bucketHash]],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const layerHash = hashObject('tree', layerBody);
    const rootBody = canonicalize({ layers: [['A', layerHash]], t: 'root', v: 1 });
    const response = await upload([
      { kind: 'tree', body: bucketBody, hash: bucketHash },
      { kind: 'tree', body: layerBody, hash: layerHash },
      { kind: 'tree', body: rootBody, hash: hashObject('tree', rootBody) },
    ]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('missing_reference');
  });

  it('bad_reference_kind', async () => {
    // Layer tro toi mot BLOB thay vi mot bucket.
    const blob = blobOf(pointEntity(1, 2));
    const layerBody = canonicalize({
      buckets: [['3f', blob.hash]],
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const layerHash = hashObject('tree', layerBody);
    const rootBody = canonicalize({ layers: [['A', layerHash]], t: 'root', v: 1 });
    const response = await upload([
      { kind: 'blob', body: blob.body, hash: blob.hash },
      { kind: 'tree', body: layerBody, hash: layerHash },
      { kind: 'tree', body: rootBody, hash: hashObject('tree', rootBody) },
    ]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('bad_reference_kind');
  });

  it('author_mismatch', async () => {
    const tree = validTree();
    const commit = commitObject({
      authorId: authorId + 999,
      authorName: 'Nguoi Khac',
      message: 'khong phai ai',
      parents: [],
      tree: tree.rootHash,
    });
    const response = await upload([...tree.objects, commit]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('author_mismatch');
  });

  it('tree_invariant', async () => {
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
    const rootHash = hashObject('tree', rootBody);
    const commit = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'oid o hai layer',
      parents: [],
      tree: rootHash,
    });
    const response = await upload([
      { kind: 'blob', body: blob.body, hash: blob.hash },
      { kind: 'tree', body: bucketBody, hash: bucketHash },
      { kind: 'tree', body: layerA, hash: hashObject('tree', layerA) },
      { kind: 'tree', body: layerB, hash: hashObject('tree', layerB) },
      { kind: 'tree', body: rootBody, hash: rootHash },
      commit,
    ]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('tree_invariant');
  });

  // ---------------------------------------------------------------- cot type
  it('commit_changes.type la kieu entity', async () => {
    const c = await cookie();

    // Commit 1: them mot Line.
    const line = blobOf(lineEntity(0, 0, 10, 0));
    const tree1 = treeOfObjects(line);
    const commit1 = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'them Line',
      parents: [],
      tree: tree1.rootHash,
    });
    expect((await upload([...tree1.objects, commit1])).status).toBe(200);

    // Commit 2: sua cung oid thanh mot Circle (van la cung oid).
    const circle = blobOf(circleEntity(5, 5, 2));
    const tree2 = treeOfObjects(circle, OID_1);
    const commit2 = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'sua thanh Circle',
      parents: [commit1.hash],
      tree: tree2.rootHash,
    });
    expect((await upload([...tree2.objects, commit2], c)).status).toBe(200);

    // Commit 3: xoa object do.
    const tree3 = treeOfObjects(undefined);
    const commit3 = commitObject({
      authorId,
      authorName: 'Chu',
      message: 'xoa',
      parents: [commit2.hash],
      tree: tree3.rootHash,
    });
    expect((await upload([...tree3.objects, commit3], c)).status).toBe(200);

    const changes = await pool.query<{ change: string; type: string | null }>(
      'SELECT change, type FROM commit_changes WHERE commit_hash = $1 ORDER BY oid',
      [commit1.hash],
    );
    expect(changes.rows[0]?.change).toBe('add');
    expect(changes.rows[0]?.type).toBe('Line');

    const changes2 = await pool.query<{ change: string; type: string | null }>(
      'SELECT change, type FROM commit_changes WHERE commit_hash = $1 ORDER BY oid',
      [commit2.hash],
    );
    expect(changes2.rows[0]?.change).toBe('modify');
    expect(changes2.rows[0]?.type).toBe('Circle');
  });

  // ---------------------------------------------------------------- /permission
  it('GET /permission tra dung schema va enum cua openapi', async () => {
    const c = await cookie();
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/permission')
      .set('Cookie', c);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ permission: 'admin', sources: ['owner'] });

    const allowed = sourcesEnumFromOpenApi();
    for (const source of response.body.sources as string[]) {
      expect(allowed, `nguon "${source}" phai thuoc enum cua openapi`).toContain(source);
    }
  });
});

/** Sinh số ngẫu nhiên có seed cố định (mulberry32). */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Đổi một byte trong thân. */
function mutateBody(body: string, random: () => number): { body: string } {
  const mutations = 8;
  const kind = Math.floor(random() * mutations);
  const index = Math.floor(random() * Math.max(1, body.length - 1));

  switch (kind) {
    case 0: {
      // doi mot byte
      const position = Math.min(index, body.length - 1);
      const char = body.charAt(position);
      const replacement = char === 'a' ? 'b' : 'a';
      return { body: body.slice(0, position) + replacement + body.slice(position + 1) };
    }
    case 1: {
      // them khoang trang
      return { body: `${body} ` };
    }
    case 2: {
      // cat chuoi
      return { body: body.slice(0, Math.max(1, body.length - 3)) };
    }
    case 3: {
      // them khoa la
      try {
        const value = JSON.parse(body) as Record<string, unknown>;
        value.extra = 1;
        return { body: canonicalize(value) };
      } catch {
        return { body: body };
      }
    }
    case 4: {
      // xoa khoa
      try {
        const value = JSON.parse(body) as Record<string, unknown>;
        const keys = Object.keys(value);
        if (keys.length === 0) return { body };
        delete value[keys[0] as string];
        return { body: canonicalize(value) };
      } catch {
        return { body };
      }
    }
    case 5: {
      // doi kieu gia tri
      try {
        const value = JSON.parse(body) as Record<string, unknown>;
        const keys = Object.keys(value);
        if (keys.length === 0) return { body };
        value[keys[0] as string] = 12345;
        return { body: canonicalize(value) };
      } catch {
        return { body };
      }
    }
    case 6: {
      // doi so lon
      try {
        const value = JSON.parse(body) as Record<string, unknown>;
        const keys = Object.keys(value);
        if (keys.length === 0) return { body };
        value[keys[0] as string] = 999999999999999999999;
        return { body: canonicalize(value) };
      } catch {
        return { body };
      }
    }
    default: {
      // doi thu tu mang
      try {
        const value = JSON.parse(body) as Record<string, unknown>;
        const arrayKey = Object.keys(value).find((key) => Array.isArray(value[key]));
        if (arrayKey === undefined) return { body };
        const array = value[arrayKey] as unknown[];
        if (array.length < 2) return { body };
        const copy = [...array];
        const temp = copy[0];
        copy[0] = copy[1] as unknown;
        copy[1] = temp as unknown;
        value[arrayKey] = copy;
        return { body: canonicalize(value) };
      } catch {
        return { body };
      }
    }
  }
}

/** Dung cay hop le cho mot blob (dung cho bai `commit_changes.type`). */
function treeOfObjects(blob: FactoryObject | undefined, oid = OID_1): {
  objects: FactoryObject[];
  rootHash: string;
} {
  const objects: FactoryObject[] = [];
  const blobHash = blob?.hash;
  const entries: Array<[string, string]> = [];
  if (blob !== undefined) objects.push(blob);
  if (blobHash !== undefined) {
    const bucketBody = canonicalize({ objects: [[oid, blobHash]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    objects.push({ kind: 'tree', body: bucketBody, hash: bucketHash });
    entries.push(['3f', bucketHash]);
  }
  const layerBody = canonicalize({
    buckets: entries,
    name: 'A',
    props: PROPS,
    t: 'layer',
    v: 1,
  });
  const layerHash = hashObject('tree', layerBody);
  objects.push({ kind: 'tree', body: layerBody, hash: layerHash });
  const rootBody = canonicalize({ layers: [['A', layerHash]], t: 'root', v: 1 });
  const rootHash = hashObject('tree', rootBody);
  objects.push({ kind: 'tree', body: rootBody, hash: rootHash });
  return { objects, rootHash };
}

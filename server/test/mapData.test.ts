/**
 * Dữ liệu bản đồ: `features`, diff GeoJSON, tóm tắt layer, cache snapshot
 * (P3-09).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { canonicalize, hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import { SnapshotCache } from '../src/read/snapshotCache.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { blobOf, circleEntity, lineEntity, pointEntity } from './factories.js';

const OID_A = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_B = 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const OID_C = 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

describe('du lieu ban do (P3-09)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let authorId: number;
  let cookie: string;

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
  });

  /** Dung cay voi cac object theo (oid -> blob). */
  function treeOf(
    layers: Array<{ name: string; objects: Array<[string, string]> }>,
  ): { objects: Array<{ kind: 'blob' | 'tree'; body: string; hash: string }>; rootHash: string } {
    const objects: Array<{ kind: 'blob' | 'tree'; body: string; hash: string }> = [];
    const rootLayers: Array<[string, string]> = [];
    for (const layer of layers) {
      // Gom object theo tien to bucket (2 ky tu hex dau cua oid).
      const byPrefix = new Map<string, Array<[string, string]>>();
      for (const entry of layer.objects) {
        const prefix = entry[0].slice(0, 2);
        const list = byPrefix.get(prefix) ?? [];
        list.push(entry);
        byPrefix.set(prefix, list);
      }
      const bucketEntries: Array<[string, string]> = [];
      for (const prefix of [...byPrefix.keys()].sort()) {
        const list = [...(byPrefix.get(prefix) ?? [])].sort((a, b) => (a[0] < b[0] ? -1 : 1));
        const bucketBody = canonicalize({ objects: list, t: 'bucket', v: 1 });
        const bucketHash = hashObject('tree', bucketBody);
        objects.push({ kind: 'tree', body: bucketBody, hash: bucketHash });
        bucketEntries.push([prefix, bucketHash]);
      }
      const layerBody = canonicalize({
        buckets: bucketEntries,
        name: layer.name,
        props: PROPS,
        t: 'layer',
        v: 1,
      });
      const layerHash = hashObject('tree', layerBody);
      objects.push({ kind: 'tree', body: layerBody, hash: layerHash });
      rootLayers.push([layer.name.toUpperCase(), layerHash]);
    }
    const rootBody = canonicalize({ layers: rootLayers, t: 'root', v: 1 });
    const rootHash = hashObject('tree', rootBody);
    objects.push({ kind: 'tree', body: rootBody, hash: rootHash });
    return { objects, rootHash };
  }

  /** Nap mot commit (cay + blob + commit). */
  async function commit(
    blobs: Array<{ kind: 'blob' | 'tree' | 'commit'; body: string; hash: string }>,
    layers: Array<{ name: string; objects: Array<[string, string]> }>,
    parents: string[],
    message: string,
  ): Promise<string> {
    const tree = treeOf(layers);
    const commitBody = canonicalize({
      author: { id: authorId, name: 'Chu' },
      message,
      parents,
      time: '2026-10-16T09:00:00Z',
      tree: tree.rootHash,
      v: 1,
    });
    const commitHash = hashObject('commit', commitBody);
    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', cookie)
      .send({
        objects: [
          ...blobs,
          ...tree.objects,
          { kind: 'commit', body: commitBody, hash: commitHash },
        ],
      });
    if (response.status !== 200) {
      throw new Error(`nap commit that bai: ${response.status} ${JSON.stringify(response.body)}`);
    }
    return commitHash;
  }

  /** Tao nhanh `main` tro toi commit. */
  async function setMain(commitHash: string): Promise<void> {
    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/heads/main', old: null, new: commitHash });
    expect(response.status).toBe(200);
  }

  // ---------------------------------------------------------------- cache
  describe('snapshotCache', () => {
    it('cung root hash thi dung lai; vuot gioi han thi lo cai it dung nhat', () => {
      const cache = new SnapshotCache(2);
      const snapshot = { root: 'a', layers: {}, objects: {}, objectTypes: [] };
      cache.set('a', snapshot);
      expect(cache.get('a')).toBe(snapshot);
      expect(cache.size).toBe(1);

      cache.set('b', snapshot);
      cache.set('c', snapshot);
      expect(cache.size).toBe(2);
      // 'a' la it dung nhat -> bi lo.
      expect(cache.get('a')).toBeUndefined();
      expect(cache.get('b')).toBeDefined();
      expect(cache.get('c')).toBeDefined();
    });

    it('dung lai snapshot cho cung root (khong doc lai DB)', async () => {
      const blob = blobOf(lineEntity(0, 0, 10, 0));
      const hash = await commit(
        [blob],
        [{ name: 'A', objects: [[OID_A, blob.hash]] }],
        [],
        'c1',
      );
      await setMain(hash);

      const first = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .set('Cookie', cookie);
      expect(first.status).toBe(200);
      const second = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .set('Cookie', cookie);
      expect(second.status).toBe(200);
      expect(second.body).toEqual(first.body);
    });
  });

  // ---------------------------------------------------------------- features
  describe('GET /features', () => {
    it('tra FeatureCollection voi properties {oid, layer, type, blob}', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const point = blobOf(pointEntity(5, 5));
      const hash = await commit(
        [line, point],
        [
          {
            name: 'A',
            objects: [
              [OID_A, line.hash],
              [OID_B, point.hash],
            ],
          },
        ],
        [],
        'c1',
      );
      await setMain(hash);

      const response = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(response.body.type).toBe('FeatureCollection');
      const features = response.body.features as Array<{
        type: string;
        geometry: { type: string; coordinates: unknown };
        properties: { oid: string; layer: string; type: string; blob: string };
      }>;
      expect(features.length).toBe(2);
      expect(features[0]?.type).toBe('Feature');
      const oids = features.map((feature) => feature.properties.oid).sort();
      expect(oids).toEqual([OID_A, OID_B].sort());
      expect(features[0]?.properties.layer).toBe('A');
      expect(['Line', 'Point']).toContain(features[0]?.properties.type);

      // Toa do la don vi ban ve (khong phai don): Line tu (0,0) den (10,0).
      const lineFeature = features.find((feature) => feature.properties.oid === OID_A);
      expect(lineFeature?.geometry.type).toBe('LineString');
      expect(lineFeature?.geometry.coordinates).toEqual([
        [0, 0],
        [10, 0],
      ]);
    });

    it('loc theo layers (KEY hoa/thuong deu chap nhan)', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const point = blobOf(pointEntity(5, 5));
      const hash = await commit(
        [line, point],
        [
          { name: 'A', objects: [[OID_A, line.hash]] },
          { name: 'B', objects: [[OID_B, point.hash]] },
        ],
        [],
        'c1',
      );
      await setMain(hash);

      const upper = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .query({ layers: 'A' })
        .set('Cookie', cookie);
      const lower = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .query({ layers: 'a' })
        .set('Cookie', cookie);
      expect((upper.body.features as unknown[]).length).toBe(1);
      expect((lower.body.features as unknown[]).length).toBe(1);
    });

    it('loc theo bbox: chi object nao giao hop', async () => {
      const near = blobOf(lineEntity(0, 0, 1, 1));
      const far = blobOf(lineEntity(100, 100, 101, 101));
      const hash = await commit(
        [near, far],
        [
          {
            name: 'A',
            objects: [
              [OID_A, near.hash],
              [OID_B, far.hash],
            ],
          },
        ],
        [],
        'c1',
      );
      await setMain(hash);

      const response = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .query({ bbox: '-1,-1,10,10' })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const features = response.body.features as Array<{ properties: { oid: string } }>;
      expect(features.length).toBe(1);
      expect(features[0]?.properties.oid).toBe(OID_A);
    });

    it('bbox sai dinh dang -> 422', async () => {
      const response = await request(app)
        .get('/api/v1/repos/chu/repo/features')
        .query({ bbox: 'khong-phai-so' })
        .set('Cookie', cookie);
      expect(response.status).toBe(422);
    });
  });

  // ---------------------------------------------------------------- diff geo
  describe('GET /commits/{hash}/diff', () => {
    it('dung 5 tap: added, removed, modifiedOld, modifiedNew, moved', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const line2 = blobOf(lineEntity(0, 0, 20, 0));
      const point = blobOf(pointEntity(5, 5));
      const circle = blobOf(circleEntity(1, 1, 3));

      const c1 = await commit(
        [line, point],
        [
          {
            name: 'A',
            objects: [
              [OID_A, line.hash],
              [OID_B, point.hash],
            ],
          },
        ],
        [],
        'c1',
      );

      // c2: sua A, xoa B, them C o layer B, chuyen A sang layer B (modify + doi layer).
      const c2 = await commit(
        [line2, circle],
        [
          { name: 'A', objects: [] },
          {
            name: 'B',
            objects: [
              [OID_A, line2.hash],
              [OID_C, circle.hash],
            ],
          },
        ],
        [c1],
        'c2 sua A, xoa B, them C',
      );

      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/commits/${c2}/diff`)
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(Object.keys(response.body).sort()).toEqual([
        'added',
        'modifiedNew',
        'modifiedOld',
        'moved',
        'removed',
      ]);

      const added = response.body.added.features as Array<{ properties: { oid: string } }>;
      const removed = response.body.removed.features as Array<{ properties: { oid: string } }>;
      const modifiedOld = response.body.modifiedOld.features as Array<{
        properties: { oid: string };
      }>;
      const modifiedNew = response.body.modifiedNew.features as Array<{
        properties: { oid: string };
      }>;
      const moved = response.body.moved.features as Array<{ properties: { oid: string } }>;

      expect(added.map((f) => f.properties.oid)).toEqual([OID_C]);
      expect(removed.map((f) => f.properties.oid)).toEqual([OID_B]);
      // A bi sua + doi layer -> modifiedOld/New, KHONG vao moved.
      expect(modifiedOld.map((f) => f.properties.oid)).toEqual([OID_A]);
      expect(modifiedNew.map((f) => f.properties.oid)).toEqual([OID_A]);
      expect(moved).toEqual([]);
    });

    it('doi layer (khong doi noi dung) -> moved', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const c1 = await commit(
        [line],
        [{ name: 'A', objects: [[OID_A, line.hash]] }],
        [],
        'c1',
      );
      const c2 = await commit(
        [],
        [{ name: 'B', objects: [[OID_A, line.hash]] }],
        [c1],
        'c2 chuyen layer',
      );

      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/commits/${c2}/diff`)
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const moved = response.body.moved.features as Array<{ properties: { oid: string } }>;
      expect(moved.map((f) => f.properties.oid)).toEqual([OID_A]);
      expect(response.body.modifiedOld.features).toEqual([]);
    });

    it('compare?format=geojson tra 5 tap', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const line2 = blobOf(lineEntity(0, 0, 20, 0));
      const c1 = await commit(
        [line],
        [{ name: 'A', objects: [[OID_A, line.hash]] }],
        [],
        'c1',
      );
      const c2 = await commit(
        [line2],
        [{ name: 'A', objects: [[OID_A, line2.hash]] }],
        [c1],
        'c2 sua',
      );
      await setMain(c2);

      const response = await request(app)
        .get(`/api/v1/repos/chu/repo/compare/${c1}...main`)
        .query({ format: 'geojson' })
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      expect(Object.keys(response.body).sort()).toEqual([
        'added',
        'modifiedNew',
        'modifiedOld',
        'moved',
        'removed',
      ]);
    });
  });

  // ---------------------------------------------------------------- layers
  describe('GET /layers', () => {
    it('objectCount dung; layer rong van xuat hien voi objectCount 0', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const hash = await commit(
        [line],
        [
          { name: 'A', objects: [[OID_A, line.hash]] },
          { name: 'B', objects: [] },
        ],
        [],
        'c1',
      );
      await setMain(hash);

      const response = await request(app)
        .get('/api/v1/repos/chu/repo/layers')
        .set('Cookie', cookie);
      expect(response.status).toBe(200);
      const layers = response.body as Array<{
        key: string;
        name: string;
        objectCount: number;
        props: Record<string, unknown>;
        lastCommit?: { hash: string };
      }>;
      expect(layers.length).toBe(2);
      const a = layers.find((layer) => layer.key === 'A');
      const b = layers.find((layer) => layer.key === 'B');
      expect(a?.objectCount).toBe(1);
      expect(b?.objectCount).toBe(0);
      expect(a?.props.color).toBe('aci:7');
      expect(a?.lastCommit?.hash).toBe(hash);
    });

    it('objectCount dung sau khi them/xoa', async () => {
      const line = blobOf(lineEntity(0, 0, 10, 0));
      const point = blobOf(pointEntity(5, 5));
      const c1 = await commit(
        [line, point],
        [
          {
            name: 'A',
            objects: [
              [OID_A, line.hash],
              [OID_B, point.hash],
            ],
          },
        ],
        [],
        'c1',
      );
      const c2 = await commit(
        [],
        [{ name: 'A', objects: [[OID_A, line.hash]] }],
        [c1],
        'c2 xoa B',
      );
      await setMain(c2);

      const response = await request(app)
        .get('/api/v1/repos/chu/repo/layers')
        .set('Cookie', cookie);
      const layers = response.body as Array<{ key: string; objectCount: number }>;
      expect(layers.find((layer) => layer.key === 'A')?.objectCount).toBe(1);
    });
  });

  // ---------------------------------------------------------------- quyen
  describe('quyen', () => {
    it('repo private an danh 404; nguoi ngoai 404 (P3-13 doi 401 thanh 404)', async () => {
      for (const path of [
        '/api/v1/repos/chu/repo/features',
        '/api/v1/repos/chu/repo/layers',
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
        '/api/v1/repos/chu/repo/features',
        '/api/v1/repos/chu/repo/layers',
      ]) {
        const response = await request(app).get(path).set('Cookie', outsider);
        expect(response.status, path).toBe(404);
      }
    });
  });
});

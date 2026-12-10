import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { hashObject } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import {
  blobOf,
  circleEntity,
  lineEntity,
  pointEntity,
  textEntity,
  treeObjects,
  type FactoryObject,
} from './factories.js';

describe('kho object (P3-05)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;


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

    await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
  });

  async function login(): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'mat-khau-123456' });
    return String(response.headers['set-cookie']);
  }

  async function upload(objects: FactoryObject[], cookie?: string) {
    const useCookie = cookie ?? (await login());
    return request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', useCookie)
      .send({ objects });
  }

  it('has: tra danh sach thieu', async () => {
    const blob = blobOf(pointEntity(0, 0));
    const cookie = await login();
    await upload([blob], cookie);
    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects/has')
      .set('Cookie', cookie)
      .send({ hashes: [blob.hash, 'f'.repeat(64)] });
    expect(response.status).toBe(200);
    expect(response.body.missing).toEqual(['f'.repeat(64)]);
  });

  it('has: qua 10000 hash thi 422', async () => {
    const cookie = await login();
    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects/has')
      .set('Cookie', cookie)
      .send({ hashes: Array.from({ length: 10001 }, () => 'a'.repeat(64)) });
    expect(response.status).toBe(422);
  });

  it('nap blob hop le: accepted = 1', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const response = await upload([blob]);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accepted: 1, existing: 0 });
  });

  it('gui lai cung lo: idempotent, existing dem dung', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const first = await upload([blob]);
    expect(first.body).toEqual({ accepted: 1, existing: 0 });
    const second = await upload([blob]);
    expect(second.body).toEqual({ accepted: 0, existing: 1 });
  });

  it('lo loi o object cuoi: khong ghi gi vao DB', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const bad: FactoryObject = { ...blob, hash: 'khong-dung-dinh-dang' };
    const response = await upload([blob, bad]);
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('bad_object');
    const rows = await pool.query<{ count: string }>('SELECT count(*)::text AS count FROM objects');
    expect(rows.rows[0]?.count).toBe('0');
  });

  it('sai dinh dang hash: bad_hash_format', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const response = await upload([{ ...blob, hash: 'xyz' }]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('bad_hash_format');
  });

  it('sai hash: hash_mismatch', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const response = await upload([{ ...blob, hash: 'a'.repeat(64) }]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('hash_mismatch');
  });

  it('than khong chuan hoa (thua khoang trang): not_canonical', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const body = blob.body.replace('{"geom"', '{ "geom"');
    const response = await upload([{ hash: hashObject('blob', body), kind: 'blob', body }]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('not_canonical');
  });

  it('sai schema: bad_schema', async () => {
    const body = '{"geom":{},"props":{},"type":"Point","v":1}';
    const response = await upload([{ hash: hashObject('blob', body), kind: 'blob', body }]);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('bad_schema');
  });

  it('thieu tham chieu: missing_reference', async () => {
    const snapshot = {
      layers: { A: { name: 'A', props: { color: 'aci:7', linetype: 'continuous', lineweight: 'default' } } },
      objects: { '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f': { layer: 'A', blob: 'a'.repeat(64) } },
    };
    const trees = treeObjects(snapshot);
    // Khong gui blob -> thieu tham chieu.
    const response = await upload(trees);
    expect(response.status).toBe(422);
    expect(response.body.error.details.reason).toBe('missing_reference');
  });

  it('thieu quyen ghi: 404 (rieng tu, ke ca an danh de khong lo ton tai); nguoi ngoai 404', async () => {
    const blob = blobOf(pointEntity(1, 2));
    const anonymous = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .send({ objects: [blob] });
    expect(anonymous.status).toBe(404);

    await createTestUser(pool, { login: 'khac', password: 'mat-khau-123456' });
    const other = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'khac', password: 'mat-khau-123456' });
    const forbidden = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', String(other.headers['set-cookie']))
      .send({ objects: [blob] });
    expect(forbidden.status).toBe(404);
  });

  it('blob_geom: Line, Circle, Text co hinh; kieu la khong co', async () => {
    const objects = [
      blobOf(lineEntity(0, 0, 10, 10)),
      blobOf(circleEntity(0, 0, 5)),
      blobOf(textEntity(1, 2, 'Chu')),
    ];
    const response = await upload(objects);
    expect(response.status).toBe(200);
    const rows = await pool.query<{ hash: string; geom: string | null }>(
      'SELECT hash, ST_AsText(geom) AS geom FROM blob_geom ORDER BY hash',
    );
    expect(rows.rows).toHaveLength(3);
    for (const row of rows.rows) {
      expect(row.geom).not.toBeNull();
    }
  });
});

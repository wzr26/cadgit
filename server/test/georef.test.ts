/**
 * P3-14 — georeference tùy chọn của repo, GeoJSON WGS 84.
 *
 * Kiểm sáu nhóm của task: điểm biết trước, xoay/tỉ lệ, PATCH sai quyền/giá
 * trị, thiếu georef, đổi georef không trả cache cũ, mã băm không đổi.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';
import type { RepoRow } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { blobOf, pointEntity } from './factories.js';
import { createCommit } from './git.js';

const OID = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';
const GEOREF = { epsg: 32648, originX: 580000, originY: 2320000, rotationDeg: 0, scale: 1 };

interface FeatureBody {
  geometry: { type: string; coordinates: unknown };
  properties: { oid: string; layer: string; type: string; blob: string };
}

/** Diện tích có dấu của một vòng (shoelace); dương = ngược chiều kim đồng hồ. */
function signedArea(ring: readonly (readonly [number, number])[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a === undefined || b === undefined) continue;
    twice += a[0] * b[1] - b[0] * a[1];
  }
  return twice / 2;
}

describe('georeference repo (P3-14)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let authorId: number;
  let repo: RepoRow;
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
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    authorId = owner.id;
    const created = await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    if (created === undefined) throw new Error('thieu repo');
    repo = created;
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'mat-khau-123456' });
    cookie = String(login.headers['set-cookie']);
  });

  async function patchGeoref(value: unknown, asCookie = cookie) {
    return request(app)
      .patch('/api/v1/repos/chu/repo')
      .set('Cookie', asCookie)
      .send({ georef: value });
  }

  async function commitPoint(x: number, y: number, parents: string[] = []): Promise<string> {
    const blob = blobOf(pointEntity(x, y));
    const hash = await createCommit(app, cookie, {
      authorId,
      blobBody: blob.body,
      oid: OID,
      message: `diem ${x} ${y}`,
      parents,
    });
    const update = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/heads/main', old: null, new: hash });
    if (update.status !== 200) {
      throw new Error(`cap nhat main that bai: ${update.status} ${JSON.stringify(update.body)}`);
    }
    return hash;
  }

  async function featureCoords(commit: string, crs = 'EPSG:4326'): Promise<[number, number]> {
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ ref: commit, crs })
      .set('Cookie', cookie);
    expect(response.status).toBe(200);
    const features = response.body.features as FeatureBody[];
    const coordinates = features[0]?.geometry.coordinates;
    if (!Array.isArray(coordinates)) throw new Error('khong co toa do');
    return [Number(coordinates[0]), Number(coordinates[1])];
  }

  async function commitClosedPolyline(
    vertices: readonly (readonly [number, number])[],
  ): Promise<string> {
    const entity = {
      type: 'LWPolyline',
      geom: {
        vertices: vertices.map(([x, y]) => [x, y, 0, 0, 0]),
        closed: true,
      },
      props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
    };
    const blob = blobOf(entity);
    const hash = await createCommit(app, cookie, {
      authorId,
      blobBody: blob.body,
      oid: OID,
      message: 'da giac kin',
      parents: [],
    });
    const update = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/heads/main', old: null, new: hash });
    if (update.status !== 200) {
      throw new Error(`cap nhat main that bai: ${update.status} ${JSON.stringify(update.body)}`);
    }
    return hash;
  }

  async function featureRing(
    commit: string,
    crs = 'EPSG:4326',
  ): Promise<Array<[number, number]>> {
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ ref: commit, crs })
      .set('Cookie', cookie);
    expect(response.status).toBe(200);
    const features = response.body.features as FeatureBody[];
    const geometry = features[0]?.geometry;
    if (geometry?.type !== 'Polygon') throw new Error('khong co Polygon');
    const ring = (geometry.coordinates as number[][][])[0];
    if (ring === undefined) throw new Error('khong co vong ngoai');
    return ring.map(([x, y]) => [Number(x), Number(y)]);
  }

  async function projectToWgs84(x: number, y: number, epsg: number): Promise<[number, number]> {
    const result = await pool.query<{ lon: string; lat: string }>(
      `SELECT ST_X(p)::text AS lon, ST_Y(p)::text AS lat
         FROM (SELECT ST_Transform(ST_SetSRID(ST_MakePoint($1, $2), $3), 4326) AS p) s`,
      [x, y, epsg],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error('ST_Transform khong tra ket qua');
    return [Number(row.lon), Number(row.lat)];
  }

  it('điểm biết trước: (1000;500) + gốc UTM 48N ra đúng ST_Transform trong 1e-7 độ', async () => {
    const commit = await commitPoint(1000, 500);
    expect((await patchGeoref(GEOREF)).status).toBe(200);
    const [lon, lat] = await featureCoords(commit);
    const [expectedLon, expectedLat] = await projectToWgs84(581000, 2320500, 32648);
    expect(Math.abs(lon - expectedLon)).toBeLessThan(1e-7);
    expect(Math.abs(lat - expectedLat)).toBeLessThan(1e-7);
    // Ghi giá trị để báo cáo.
    console.log(`[P3-14] (1000;500) -> ${lon}, ${lat} (mong doi ${expectedLon}, ${expectedLat})`);
  });

  it('xoay 90° và tỉ lệ 0,001: (1000;0) -> gốc + (0;1)', async () => {
    const commit = await commitPoint(1000, 0);
    expect(
      (await patchGeoref({ ...GEOREF, rotationDeg: 90, scale: 0.001 })).status,
    ).toBe(200);
    const [lon, lat] = await featureCoords(commit);
    const [expectedLon, expectedLat] = await projectToWgs84(580000, 2320001, 32648);
    expect(Math.abs(lon - expectedLon)).toBeLessThan(1e-7);
    expect(Math.abs(lat - expectedLat)).toBeLessThan(1e-7);
    console.log(`[P3-14] xoay 90/0.001 -> ${lon}, ${lat}`);
  });

  it('PATCH với EPSG 4326, mã không tồn tại, scale 0 đều 422; Write bị 403', async () => {
    const geographic = await patchGeoref({ ...GEOREF, epsg: 4326 });
    expect(geographic.status).toBe(422);
    expect(JSON.stringify(geographic.body)).toContain('Cần hệ tọa độ phẳng (mét)');

    const unknown = await patchGeoref({ ...GEOREF, epsg: 999999 });
    expect(unknown.status).toBe(422);

    const zeroScale = await patchGeoref({ ...GEOREF, scale: 0 });
    expect(zeroScale.status).toBe(422);

    await createTestUser(pool, { login: 'khach', password: 'mat-khau-123456' });
    const added = await request(app)
      .put('/api/v1/repos/chu/repo/collaborators/khach')
      .set('Cookie', cookie)
      .send({ permission: 'write' });
    expect(added.status).toBe(200);
    const loginKhach = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'khach', password: 'mat-khau-123456' });
    const forbidden = await patchGeoref(GEOREF, String(loginKhach.headers['set-cookie']));
    expect(forbidden.status).toBe(403);
  });

  it('crs=EPSG:4326 khi chưa có georeference -> 409 georef_missing (features, diff, compare)', async () => {
    const commit = await commitPoint(0, 0);
    const features = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ ref: commit, crs: 'EPSG:4326' })
      .set('Cookie', cookie);
    expect(features.status).toBe(409);
    expect(features.body.error.code).toBe('georef_missing');

    const diff = await request(app)
      .get(`/api/v1/repos/chu/repo/commits/${commit}/diff`)
      .query({ crs: 'EPSG:4326' })
      .set('Cookie', cookie);
    expect(diff.status).toBe(409);
    expect(diff.body.error.code).toBe('georef_missing');

    const compare = await request(app)
      .get('/api/v1/repos/chu/repo/compare/main...main')
      .query({ format: 'geojson', crs: 'EPSG:4326' })
      .set('Cookie', cookie);
    expect(compare.status).toBe(409);
    expect(compare.body.error.code).toBe('georef_missing');
  });

  it('đổi georeference rồi gọi lại features: tọa độ đổi theo, không trả cache cũ', async () => {
    const commit = await commitPoint(1000, 500);
    expect((await patchGeoref(GEOREF)).status).toBe(200);
    const [firstLon] = await featureCoords(commit);
    expect((await patchGeoref({ ...GEOREF, originX: 580010 })).status).toBe(200);
    const [secondLon] = await featureCoords(commit);
    expect(Math.abs(secondLon - firstLon)).toBeGreaterThan(1e-6);
  });

  it('bbox khi crs=4326 hiểu kinh/vĩ độ và vẫn lọc đúng', async () => {
    const commit = await commitPoint(1000, 500);
    expect((await patchGeoref(GEOREF)).status).toBe(200);
    const [lon, lat] = await featureCoords(commit);
    const inside = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ ref: commit, crs: 'EPSG:4326', bbox: `${lon - 0.0005},${lat - 0.0005},${lon + 0.0005},${lat + 0.0005}` })
      .set('Cookie', cookie);
    expect(inside.status).toBe(200);
    expect(inside.body.features).toHaveLength(1);

    const outside = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ ref: commit, crs: 'EPSG:4326', bbox: `${lon + 1},${lat + 1},${lon + 2},${lat + 2}` })
      .set('Cookie', cookie);
    expect(outside.status).toBe(200);
    expect(outside.body.features).toHaveLength(0);

    // Inverse bbox cũng đúng khi có xoay + tỉ lệ.
    expect((await patchGeoref({ ...GEOREF, rotationDeg: 90, scale: 0.001 })).status).toBe(200);
    const [rotatedLon, rotatedLat] = await featureCoords(commit);
    const rotatedBox = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({
        ref: commit,
        crs: 'EPSG:4326',
        bbox: `${rotatedLon - 0.0005},${rotatedLat - 0.0005},${rotatedLon + 0.0005},${rotatedLat + 0.0005}`,
      })
      .set('Cookie', cookie);
    expect(rotatedBox.status).toBe(200);
    expect(rotatedBox.body.features).toHaveLength(1);
  });

  it('commit/blob không đổi sau khi đặt georeference; GET kho bản vẽ trả georef; null gỡ được', async () => {
    const commit = await commitPoint(1000, 500);
    const before = await pool.query<{ hash: string; kind: string }>(
      'SELECT hash, kind FROM objects WHERE repo_id = $1 ORDER BY hash, kind',
      [repo.id],
    );
    const patched = await patchGeoref(GEOREF);
    expect(patched.status).toBe(200);
    expect(patched.body.georef).toEqual(GEOREF);

    const after = await pool.query<{ hash: string; kind: string }>(
      'SELECT hash, kind FROM objects WHERE repo_id = $1 ORDER BY hash, kind',
      [repo.id],
    );
    expect(after.rows).toEqual(before.rows);

    const get = await request(app).get('/api/v1/repos/chu/repo').set('Cookie', cookie);
    expect(get.status).toBe(200);
    expect(get.body.georef).toEqual(GEOREF);

    const cleared = await patchGeoref(null);
    expect(cleared.status).toBe(200);
    expect(cleared.body.georef).toBeNull();
    const missing = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ ref: commit, crs: 'EPSG:4326' })
      .set('Cookie', cookie);
    expect(missing.status).toBe(409);
  });

  it('P3-14a (a): vong ngoai Polygon ve chieu kim dong ho tro thanh CCW khi crs=EPSG:4326', async () => {
    const commit = await commitClosedPolyline([
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 0],
    ]);
    expect((await patchGeoref(GEOREF)).status).toBe(200);
    const ring = await featureRing(commit, 'EPSG:4326');
    const area = signedArea(ring);
    console.log(`[P3-14a] shoelace EPSG:4326 = ${area}`);
    expect(area).toBeGreaterThan(0);
  });

  it('P3-14a (b): crs=model giu nguyen toa do vong Polygon (khong doi mot byte)', async () => {
    const commit = await commitClosedPolyline([
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 0],
    ]);
    const ring = await featureRing(commit, 'model');
    expect(ring).toEqual([
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 0],
      [0, 0],
    ]);
  });
});

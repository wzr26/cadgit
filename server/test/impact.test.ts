/**
 * P7-07: cảnh báo ảnh hưởng theo không gian. DB thật (cadgit_test), không mock.
 *
 * Mọi bản vẽ là FIXTURE do test tự dựng (xem `impactFixtures.ts`). Đơn vị của
 * kho là mét; `distance` của quy tắc tính theo đơn vị bản vẽ.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';

import { findUserByLogin } from '../src/accounts/repository.js';
import { resetRateLimit } from '../src/auth/rateLimit.js';
import { layerMatcher } from '../src/impact/pattern.js';
import { setCollaborator } from '../src/repos/collaborators.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { Drawing, coloredLine, line, oidOf, updateRefHttp } from './impactFixtures.js';

const API = '/api/v1/repos/chu/repo';

let pool: Pool;
let app: Express;
let cookie: string;
let authorId: number;
let repoId: number;

async function loginOf(username: string): Promise<string> {
  const login = await request(app).post('/api/v1/auth/login').send({ username, password: 'mat-khau-123456' });
  return String(login.headers['set-cookie']);
}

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
  cookie = await loginOf('chu');
});

async function addRule(source: string, target: string, distance: number, as = cookie): Promise<request.Response> {
  return request(app)
    .post(`${API}/impact-rules`)
    .set('Cookie', as)
    .send({ sourcePattern: source, targetPattern: target, distance });
}

async function flags(state = 'open', ref?: string): Promise<Array<Record<string, any>>> {
  const response = await request(app)
    .get(`${API}/impact-flags`)
    .query({ state, ...(ref === undefined ? {} : { ref }) })
    .set('Cookie', cookie);
  expect(response.status).toBe(200);
  return response.body.flags as Array<Record<string, any>>;
}

describe('quy tac anh huong', () => {
  it('Admin tao, doc, sua, xoa; Read chi xem; trung cap tra 409; du lieu sai tra 422', async () => {
    const created = await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ sourcePattern: 'HIEN_TRANG_*', targetPattern: 'THIET_KE_*', distance: 2, units: 'm' });
    expect((await addRule('HIEN_TRANG_*', 'THIET_KE_*', 5)).status).toBe(409);
    expect((await addRule('', 'THIET_KE_*', 5)).status).toBe(422);
    expect((await addRule('A', 'B', -1)).status).toBe(422);

    const id = created.body.id as number;
    const put = await request(app)
      .put(`${API}/impact-rules/${id}`)
      .set('Cookie', cookie)
      .send({ sourcePattern: 'HIEN_TRANG_*', targetPattern: 'THIET_KE_*', distance: 3.5 });
    expect(put.status).toBe(200);
    expect(put.body.distance).toBe(3.5);

    await createTestUser(pool, { login: 'doc', password: 'mat-khau-123456' });
    const reader = await findUserByLogin(pool, 'doc');
    if (reader === undefined) throw new Error('thieu user');
    await setCollaborator(pool, repoId, reader.id, 'read', true);
    const readCookie = await loginOf('doc');
    expect((await request(app).get(`${API}/impact-rules`).set('Cookie', readCookie)).body).toHaveLength(1);
    expect((await request(app).get(`${API}/impact-rules/${id}`).set('Cookie', readCookie)).status).toBe(200);
    expect((await addRule('X', 'Y', 1, readCookie)).status).toBe(403);
    expect(
      (await request(app).put(`${API}/impact-rules/${id}`).set('Cookie', readCookie).send({ sourcePattern: 'X', targetPattern: 'Y', distance: 1 })).status,
    ).toBe(403);
    expect((await request(app).delete(`${API}/impact-rules/${id}`).set('Cookie', readCookie)).status).toBe(403);

    expect((await request(app).delete(`${API}/impact-rules/${id}`).set('Cookie', cookie)).status).toBe(204);
    expect((await request(app).delete(`${API}/impact-rules/${id}`).set('Cookie', cookie)).status).toBe(404);
    expect((await request(app).get(`${API}/impact-rules/${id}`).set('Cookie', cookie)).status).toBe(404);
  });

  it('mau layer: * khop moi chuoi, khong phan biet hoa thuong, _ la ky tu thuong', () => {
    const match = layerMatcher('hien_trang_*');
    expect(match('HIEN_TRANG_TUONG')).toBe(true);
    expect(match('HIEN_TRANG_')).toBe(true);
    expect(match('HIENXTRANG_TUONG')).toBe(false);
    expect(match('THIET_KE_CUA')).toBe(false);
    expect(layerMatcher('A.B')('AXB')).toBe(false);
    expect(layerMatcher('*')('BAT_KY')).toBe(true);
  });
});

describe('ghi co khi nhanh mac dinh doi', () => {
  /** Dựng c1 (tường + hai cửa), tạo `main`, trả bản vẽ và commit. */
  async function baseRepo(): Promise<{ drawing: Drawing; c1: string }> {
    const drawing = new Drawing()
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0))
      .set(oidOf(2), 'THIET_KE_CUA', line(4, 0.5, 5, 0.5)) // gần tường
      .set(oidOf(3), 'THIET_KE_CUA', line(50, 50, 51, 50)); // xa tường
    const c1 = await drawing.push(app, cookie, authorId, [], 'c1 goc');
    expect(await updateRefHttp(app, cookie, 'main', null, c1)).toBe(200);
    return { drawing, c1 };
  }

  it('tuong dich 30 cm: danh dau cua gan, khong danh dau cua xa', async () => {
    expect((await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2)).status).toBe(201);
    const { drawing, c1 } = await baseRepo();
    expect(await flags()).toHaveLength(0);

    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookie, authorId, [c1], 'c2 tuong dich 30 cm');
    expect(await updateRefHttp(app, cookie, 'main', c1, c2)).toBe(200);

    const open = await flags();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      targetOid: oidOf(2),
      sourceOid: oidOf(1),
      sourceCommit: c2,
      state: 'open',
      resolvedBy: null,
      targetLayer: 'THIET_KE_CUA',
    });
    expect(open[0]?.distance).toBeCloseTo(0.2, 6);
    expect(await flags('resolved')).toHaveLength(0);
  });

  it('khong co quy tac thi khong co co; tao nhanh dau tien khong sinh co', async () => {
    const { drawing, c1 } = await baseRepo();
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookie, authorId, [c1], 'c2');
    expect(await updateRefHttp(app, cookie, 'main', c1, c2)).toBe(200);
    expect(await flags('all')).toHaveLength(0);
    const count = await pool.query('SELECT count(*) FROM impact_flags');
    expect(Number(count.rows[0].count)).toBe(0);
  });

  it('hinh CU cua object bi xoa hay doi di van anh huong cho cu', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const { drawing, c1 } = await baseRepo();
    // Tường dời xa 100 đơn vị: hình mới không gần ai, hình cũ gần cửa 2.
    const moved = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(200, 200, 210, 200));
    const c2 = await moved.push(app, cookie, authorId, [c1], 'doi tuong di xa');
    expect(await updateRefHttp(app, cookie, 'main', c1, c2)).toBe(200);
    expect((await flags()).map((flag) => flag.targetOid)).toEqual([oidOf(2)]);

    // Xóa hẳn: hình cũ vẫn ảnh hưởng.
    await pool.query('DELETE FROM impact_flags');
    const removed = moved.clone().remove(oidOf(1));
    const c3 = await removed.push(app, cookie, authorId, [c2], 'xoa tuong');
    expect(await updateRefHttp(app, cookie, 'main', c2, c3)).toBe(200);
    // Tường đã ở (200,200): không có cửa nào gần hình cũ đó.
    expect(await flags()).toHaveLength(0);

    const back = new Drawing()
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0))
      .set(oidOf(2), 'THIET_KE_CUA', line(4, 0.5, 5, 0.5));
    const d1 = await back.push(app, cookie, authorId, [c3], 'd1 lap lai');
    expect(await updateRefHttp(app, cookie, 'main', c3, d1)).toBe(200);
    await pool.query('DELETE FROM impact_flags');
    const gone = back.clone().remove(oidOf(1));
    const d2 = await gone.push(app, cookie, authorId, [d1], 'd2 xoa tuong');
    expect(await updateRefHttp(app, cookie, 'main', d1, d2)).toBe(200);
    expect((await flags()).map((flag) => flag.targetOid)).toContain(oidOf(2));
  });

  it('chi doi mau (hinh hoc giu nguyen) khong tao co', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const { drawing, c1 } = await baseRepo();
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', coloredLine(0, 0, 10, 0, 'aci:1'));
    const c2 = await next.push(app, cookie, authorId, [c1], 'doi mau');
    expect(await updateRefHttp(app, cookie, 'main', c1, c2)).toBe(200);
    expect(await flags('all')).toHaveLength(0);
  });

  it('nguon va dich trung mau: khong co cap cung oid, van co cap khac oid', async () => {
    await addRule('HIEN_TRANG_*', 'HIEN_TRANG_*', 2);
    const drawing = new Drawing()
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0))
      .set(oidOf(2), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1));
    const c1 = await drawing.push(app, cookie, authorId, [], 'c1');
    await updateRefHttp(app, cookie, 'main', null, c1);
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookie, authorId, [c1], 'c2');
    expect(await updateRefHttp(app, cookie, 'main', c1, c2)).toBe(200);
    const open = await flags();
    expect(open.map((flag) => flag.targetOid)).toEqual([oidOf(2)]);
    expect(open.every((flag) => flag.targetOid !== flag.sourceOid)).toBe(true);
  });

  it('nhanh khac nhanh mac dinh khong sinh co', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const { drawing, c1 } = await baseRepo();
    expect(await updateRefHttp(app, cookie, 'feature', null, c1)).toBe(200);
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookie, authorId, [c1], 'c2 tren feature');
    expect(await updateRefHttp(app, cookie, 'feature', c1, c2)).toBe(200);
    expect(await flags('all')).toHaveLength(0);
  });

  it('B sua object phu thuoc roi push: co thanh da xem (resolvedBy null, resolvedCommit)', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const { drawing, c1 } = await baseRepo();
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookie, authorId, [c1], 'c2');
    await updateRefHttp(app, cookie, 'main', c1, c2);
    expect(await flags()).toHaveLength(1);

    const fixed = next.clone().set(oidOf(2), 'THIET_KE_CUA', line(4, 1, 5, 1));
    const c3 = await fixed.push(app, cookie, authorId, [c2], 'c3 sua cua');
    expect(await updateRefHttp(app, cookie, 'main', c2, c3)).toBe(200);
    expect(await flags('open')).toHaveLength(0);
    const resolved = await flags('resolved');
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({ state: 'resolved', resolvedCommit: c3, resolvedBy: null });
  });

  it('nguoi co Write bam "Da xem": ghi nguoi va commit; Read bi 403; goi lai giu nguyen', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const { drawing, c1 } = await baseRepo();
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookie, authorId, [c1], 'c2');
    await updateRefHttp(app, cookie, 'main', c1, c2);
    const flag = (await flags())[0] as Record<string, any>;

    await createTestUser(pool, { login: 'doc', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'ghi', password: 'mat-khau-123456' });
    const reader = await findUserByLogin(pool, 'doc');
    const writer = await findUserByLogin(pool, 'ghi');
    if (reader === undefined || writer === undefined) throw new Error('thieu user');
    await setCollaborator(pool, repoId, reader.id, 'read', true);
    await setCollaborator(pool, repoId, writer.id, 'write', true);

    const denied = await request(app)
      .post(`${API}/impact-flags/${flag.id}/resolve`)
      .set('Cookie', await loginOf('doc'));
    expect(denied.status).toBe(403);
    expect((await request(app).post(`${API}/impact-flags/${flag.id}/resolve`)).status).toBe(401);

    const done = await request(app)
      .post(`${API}/impact-flags/${flag.id}/resolve`)
      .set('Cookie', await loginOf('ghi'));
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ state: 'resolved', resolvedCommit: c2, resolvedBy: { id: writer.id, login: 'ghi' } });

    const again = await request(app).post(`${API}/impact-flags/${flag.id}/resolve`).set('Cookie', cookie);
    expect(again.body.resolvedBy.login).toBe('ghi');
    expect((await request(app).post(`${API}/impact-flags/999999/resolve`).set('Cookie', cookie)).status).toBe(404);
    expect(await flags('open')).toHaveLength(0);
  });

  it('repo private: nguoi ngoai nhan 404 o moi route anh huong', async () => {
    await createTestUser(pool, { login: 'la', password: 'mat-khau-123456' });
    const other = await loginOf('la');
    for (const path of ['impact-rules', 'impact-flags', 'pulls/1/impact']) {
      expect((await request(app).get(`${API}/${path}`).set('Cookie', other)).status).toBe(404);
    }
  });
});

describe('du bao cua pull request', () => {
  it('liet ke object bi anh huong neu merge; khong luu co; sau merge co duoc ghi', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const drawing = new Drawing()
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0))
      .set(oidOf(2), 'THIET_KE_CUA', line(4, 0.5, 5, 0.5))
      .set(oidOf(3), 'THIET_KE_CUA', line(50, 50, 51, 50));
    const c1 = await drawing.push(app, cookie, authorId, [], 'c1');
    await updateRefHttp(app, cookie, 'main', null, c1);

    const feature = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const f1 = await feature.push(app, cookie, authorId, [c1], 'tuong dich');
    await updateRefHttp(app, cookie, 'feature', null, f1);

    const opened = await request(app)
      .post(`${API}/pulls`)
      .set('Cookie', cookie)
      .send({ title: 'Tuong dich', head: 'feature', base: 'main' });
    expect(opened.status).toBe(201);

    const forecast = await request(app).get(`${API}/pulls/1/impact`).set('Cookie', cookie);
    expect(forecast.status).toBe(200);
    expect(forecast.body).toMatchObject({ applicable: true, count: 1, truncated: false });
    expect(forecast.body.items[0]).toMatchObject({ targetOid: oidOf(2), sourceOid: oidOf(1) });
    expect(Number((await pool.query('SELECT count(*) FROM impact_flags')).rows[0].count)).toBe(0);

    // PR có sửa cả cửa gần: dự báo bỏ qua cửa đã được người làm PR sửa.
    const both = feature.clone().set(oidOf(2), 'THIET_KE_CUA', line(4, 1, 5, 1));
    const f2 = await both.push(app, cookie, authorId, [f1], 'sua ca cua');
    await updateRefHttp(app, cookie, 'feature', f1, f2);
    const forecast2 = await request(app).get(`${API}/pulls/1/impact`).set('Cookie', cookie);
    expect(forecast2.body.count).toBe(0);
  });

  it('PR vao nhanh khac nhanh mac dinh: applicable = false', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const drawing = new Drawing().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0));
    const c1 = await drawing.push(app, cookie, authorId, [], 'c1');
    await updateRefHttp(app, cookie, 'main', null, c1);
    await updateRefHttp(app, cookie, 'dev', null, c1);
    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1));
    const f1 = await next.push(app, cookie, authorId, [c1], 'f1');
    await updateRefHttp(app, cookie, 'feature', null, f1);
    await request(app).post(`${API}/pulls`).set('Cookie', cookie).send({ title: 'vao dev', head: 'feature', base: 'dev' });
    const forecast = await request(app).get(`${API}/pulls/1/impact`).set('Cookie', cookie);
    expect(forecast.body).toMatchObject({ applicable: false, count: 0 });
  });

  it('merge PR bang API ghi co that vao nhanh mac dinh', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);
    const drawing = new Drawing()
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0))
      .set(oidOf(2), 'THIET_KE_CUA', line(4, 0.5, 5, 0.5));
    const c1 = await drawing.push(app, cookie, authorId, [], 'c1');
    await updateRefHttp(app, cookie, 'main', null, c1);
    const feature = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const f1 = await feature.push(app, cookie, authorId, [c1], 'tuong dich');
    await updateRefHttp(app, cookie, 'feature', null, f1);
    await request(app).post(`${API}/pulls`).set('Cookie', cookie).send({ title: 'T', head: 'feature', base: 'main' });
    const merged = await request(app).post(`${API}/pulls/1/merge`).set('Cookie', cookie);
    expect(merged.status).toBe(200);
    expect((await flags()).map((flag) => flag.targetOid)).toEqual([oidOf(2)]);
    // PR đã merge: không còn dự báo.
    const after = await request(app).get(`${API}/pulls/1/impact`).set('Cookie', cookie);
    expect(after.body.applicable).toBe(false);
  });
});

/**
 * Đo precision và recall trên bộ ca DỰNG SẴN (fixture). Mỗi ca là một "khu"
 * cách nhau 1000 đơn vị trong cùng một kho, một lần push duy nhất. Nhãn
 * `expected` do người viết test xác định từ hình học (không lấy từ kết quả của
 * server). Quy tắc: HIEN_TRANG_* → THIET_KE_*, d = 2.
 */
interface Target {
  readonly id: string;
  readonly layer: string;
  readonly entity: (x0: number) => unknown;
  readonly expected: boolean;
  /** Đối tượng đích cũng bị sửa trong cùng lượt push (quy ước: bỏ qua). */
  readonly alsoEdited?: boolean;
}
interface Site {
  readonly name: string;
  readonly sourceLayer: string;
  readonly before: ((x0: number) => unknown) | null;
  /** `null` = xóa; `'same-geometry'` = đổi màu. */
  readonly after: ((x0: number) => unknown) | null;
  readonly afterLayer?: string;
  readonly targets: readonly Target[];
}

const HT = 'HIEN_TRANG_TUONG';
const TD = 'THIET_KE_CUA';
const wall = (y: number) => (x0: number) => line(x0, y, x0 + 10, y);
const point = (x: number, y: number) => (x0: number) => line(x0 + x, y, x0 + x, y + 0.01);
const seg = (x1: number, y1: number, x2: number, y2: number) => (x0: number) => line(x0 + x1, y1, x0 + x2, y2);
const door = (id: string, y: number, expected: boolean, extra: Partial<Target> = {}): Target => ({
  id,
  layer: TD,
  entity: (x0) => line(x0 + 4, y, x0 + 5, y),
  expected,
  ...extra,
});

const SITES: readonly Site[] = [
  { name: 'tuong dich 0.3 m, cua sat tuong', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('t', 0.5, true), door('f', 50, false)] },
  { name: 'tuong dich 0.3 m ve phia cua, cach moi 1.9', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('t', 2.2, true)] },
  { name: 'tuong dich ra xa cua: gan hinh CU 1.9, xa hinh moi 2.2', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('t', -1.9, true)] },
  { name: 'cua cach 2.2 hinh moi va 2.5 hinh cu', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('t', 2.5, false)] },
  { name: 'them tuong moi, cua cach 1.0', sourceLayer: HT, before: null, after: wall(0), targets: [door('t', 1, true)] },
  { name: 'them tuong moi, cua cach 3.0', sourceLayer: HT, before: null, after: wall(0), targets: [door('t', 3, false)] },
  { name: 'xoa tuong, cua cach 1.0 (hinh cu)', sourceLayer: HT, before: wall(0), after: null, targets: [door('t', 1, true)] },
  { name: 'xoa tuong, cua cach 5.0', sourceLayer: HT, before: wall(0), after: null, targets: [door('t', 5, false)] },
  { name: 'chi doi mau tuong, cua sat', sourceLayer: HT, before: wall(0), after: (x0) => coloredLine(x0, 0, x0 + 10, 0, 'aci:1'), targets: [door('t', 0.5, false)] },
  { name: 'cua o layer khong khop mau dich', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [{ ...door('t', 0.5, false), layer: 'GHI_CHU' }] },
  { name: 'cua nam o layer nguon, khong khop mau dich', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [{ ...door('t', 0.5, false), layer: 'HIEN_TRANG_KHAC' }] },
  { name: 'doi layer nguon -> layer khac, hinh giu nguyen, cua sat', sourceLayer: HT, before: wall(0), after: wall(0), afterLayer: 'KHAC', targets: [door('t', 0.5, true)] },
  { name: 'tuong o layer khong khop mau nguon, doi vi tri', sourceLayer: 'KHAC_TUONG', before: wall(0), after: wall(0.3), targets: [door('t', 0.5, false)] },
  { name: 'cua dung ranh d = 2.0 (tuong dich 1 don vi)', sourceLayer: HT, before: wall(0), after: wall(1), targets: [door('t', 3, true)] },
  { name: 'cua vuot ranh 2.001', sourceLayer: HT, before: wall(0), after: wall(1), targets: [door('t', 3.001, false)] },
  { name: 'cua cat tuong (khoang cach 0)', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [{ id: 't', layer: TD, entity: (x0) => line(x0 + 5, -1, x0 + 5, 1), expected: true }] },
  { name: 'hai cua: mot gan, mot xa', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('t', 1, true), door('f', 9, false)] },
  { name: 'cua gan nhung cung duoc sua trong luot push (bo qua)', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('t', 0.5, false, { alsoEdited: true })] },
  { name: 'tuong cheo: diem cach 1.414 (trong d)', sourceLayer: HT, before: seg(0, 0, 10, 10), after: seg(0, 0.3, 10, 10.3), targets: [{ id: 't', layer: TD, entity: point(6, 4), expected: true }] },
  { name: 'tuong cheo: diem cach 4.2 nhung nam trong bbox cua tuong', sourceLayer: HT, before: seg(0, 0, 10, 10), after: seg(0, 0.3, 10, 10.3), targets: [{ id: 'f', layer: TD, entity: point(8, 2), expected: false }] },
  { name: 'cua ngoai dau tuong 1.5 (trong d)', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [{ id: 't', layer: TD, entity: point(11.5, 0), expected: true }] },
  { name: 'cua ngoai dau tuong 3.0 (ngoai d)', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [{ id: 'f', layer: TD, entity: point(13, 0), expected: false }] },
  { name: 'tuong dich ngang 0.3 doc theo tuong, cua giua tuong', sourceLayer: HT, before: wall(0), after: (x0) => line(x0 + 0.3, 0, x0 + 10.3, 0), targets: [door('t', 0.4, true)] },
  { name: 'ba cua quanh tuong: 0.5, 1.9 (trong), 2.6 (ngoai)', sourceLayer: HT, before: wall(0), after: wall(0.3), targets: [door('a', 0.5, true), door('b', 1.9, true), door('c', 2.6, false)] },
];

describe('do precision va recall tren bo ca dung san (fixture)', () => {
  it('24 khu, mot lan push: ket qua khop nhan', async () => {
    await addRule('HIEN_TRANG_*', 'THIET_KE_*', 2);

    const sourceOid = (site: number): string => oidOf(site * 100);
    const targetOid = (site: number, index: number): string => oidOf(site * 100 + 1 + index);

    const before = new Drawing();
    const after = new Drawing();
    SITES.forEach((site, index) => {
      const x0 = (index + 1) * 1000;
      if (site.before !== null) before.set(sourceOid(index), site.sourceLayer, site.before(x0));
      if (site.after !== null) after.set(sourceOid(index), site.afterLayer ?? site.sourceLayer, site.after(x0));
      site.targets.forEach((target, targetIndex) => {
        const oid = targetOid(index, targetIndex);
        before.set(oid, target.layer, target.entity(x0));
        if (target.alsoEdited === true) {
          after.set(oid, target.layer, line(x0 + 4, 0.5, x0 + 5.5, 0.5));
        } else {
          after.set(oid, target.layer, target.entity(x0));
        }
      });
    });
    // Khu "them tuong moi" chưa có nguồn ở c1: after chỉ thêm nó vào c2.
    const c1 = await before.push(app, cookie, authorId, [], 'c1 fixture goc');
    expect(await updateRefHttp(app, cookie, 'main', null, c1)).toBe(200);
    const c2 = await after.push(app, cookie, authorId, [c1], 'c2 fixture thay doi nguon');
    const start = performance.now();
    expect(await updateRefHttp(app, cookie, 'main', c1, c2)).toBe(200);
    const pushMs = performance.now() - start;

    const flagged = new Set((await flags()).map((flag) => String(flag.targetOid)));
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;
    const wrong: string[] = [];
    SITES.forEach((site, index) => {
      site.targets.forEach((target, targetIndex) => {
        const got = flagged.has(targetOid(index, targetIndex));
        if (target.expected && got) tp += 1;
        else if (!target.expected && got) fp += 1;
        else if (target.expected && !got) fn += 1;
        else tn += 1;
        if (got !== target.expected) wrong.push(`${site.name} [${target.id}] mong ${String(target.expected)} nhan ${String(got)}`);
      });
    });
    const precision = tp / (tp + fp);
    const recall = tp / (tp + fn);
    console.log(
      `[P7-07 FIXTURE] khu=${SITES.length} cap(dich)=${tp + fp + fn + tn} TP=${tp} FP=${fp} FN=${fn} TN=${tn} ` +
        `precision=${(precision * 100).toFixed(1)}% recall=${(recall * 100).toFixed(1)}% ` +
        `push+tinh co=${pushMs.toFixed(0)}ms`,
    );
    expect(wrong).toEqual([]);
    expect(SITES.length).toBeGreaterThanOrEqual(20);
    expect(precision).toBe(1);
    expect(recall).toBe(1);
  });
});

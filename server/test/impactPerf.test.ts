/**
 * P7-07: thời gian tính cờ khi kho có 10.000 object (FIXTURE tự dựng).
 *
 * 5.000 đoạn HIEN_TRANG_TUONG (nguồn) và 5.000 đoạn THIET_KE_CUA (đích) trên
 * lưới 100 x 50, mỗi cửa cách một tường 1 đơn vị. Quy tắc d = 2. Đo thời gian
 * `POST …/git/refs/update` trên nhánh mặc định khi KHÔNG có quy tắc (nền) và khi
 * CÓ quy tắc, với 1, 50 và 1.000 object nguồn bị dời.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';

import { findUserByLogin } from '../src/accounts/repository.js';
import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { Drawing, line, spreadOidOf, updateRefHttp } from './impactFixtures.js';

const WALLS = 5000;
const API = '/api/v1/repos/chu/repo';

let pool: Pool;
let app: Express;
let cookie: string;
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
  await createRepo(pool, { ownerId: owner.id, ownerKind: 'user', name: 'repo', visibility: 'private', units: 'm', orgId: null });
  const login = await request(app).post('/api/v1/auth/login').send({ username: 'chu', password: 'mat-khau-123456' });
  cookie = String(login.headers['set-cookie']);
});

function wallOid(index: number): string {
  return spreadOidOf(index);
}
function doorOid(index: number): string {
  return spreadOidOf(WALLS + index);
}

describe('thoi gian tinh co voi 10.000 object', () => {
  it('push nhanh mac dinh: nen (khong quy tac) so voi co quy tac', async () => {
    const drawing = new Drawing();
    for (let i = 0; i < WALLS; i += 1) {
      const x = (i % 100) * 20;
      const y = Math.floor(i / 100) * 20;
      drawing.set(wallOid(i), 'HIEN_TRANG_TUONG', line(x, y, x + 10, y));
      drawing.set(doorOid(i), 'THIET_KE_CUA', line(x + 4, y + 1, x + 5, y + 1));
    }
    expect(drawing.size).toBe(10_000);
    let head = await drawing.push(app, cookie, authorId, [], 'c1 10.000 object');
    expect(await updateRefHttp(app, cookie, 'main', null, head)).toBe(200);

    const rows: string[] = [];
    let moved = 0;
    const step = async (count: number, label: string): Promise<number> => {
      for (let i = 0; i < count; i += 1) {
        const index = moved + i;
        const x = (index % 100) * 20;
        const y = Math.floor(index / 100) * 20;
        const shift = 0.3;
        drawing.set(wallOid(index), 'HIEN_TRANG_TUONG', line(x, y + shift, x + 10, y + shift));
      }
      moved += count;
      const next = await drawing.push(app, cookie, authorId, [head], label);
      const start = performance.now();
      const status = await updateRefHttp(app, cookie, 'main', head, next);
      const ms = performance.now() - start;
      expect(status).toBe(200);
      head = next;
      return ms;
    };

    // Nền: chưa có quy tắc nào.
    const base1 = await step(1, 'nen 1');
    const base50 = await step(50, 'nen 50');
    const base1000 = await step(1000, 'nen 1000');

    const rule = await request(app)
      .post(`${API}/impact-rules`)
      .set('Cookie', cookie)
      .send({ sourcePattern: 'HIEN_TRANG_*', targetPattern: 'THIET_KE_*', distance: 2 });
    expect(rule.status).toBe(201);

    const rule1 = await step(1, 'co quy tac 1');
    const rule50 = await step(50, 'co quy tac 50');
    const rule1000 = await step(1000, 'co quy tac 1000');

    const open = await request(app).get(`${API}/impact-flags`).query({ limit: 5000 }).set('Cookie', cookie);
    expect(open.status).toBe(200);
    // Mỗi tường bị dời có đúng một cửa trong d: 1 + 50 + 1000 cờ.
    expect(open.body.total).toBe(1051);

    rows.push(`1 object nguon: nen ${base1.toFixed(0)} ms, co quy tac ${rule1.toFixed(0)} ms`);
    rows.push(`50 object nguon: nen ${base50.toFixed(0)} ms, co quy tac ${rule50.toFixed(0)} ms`);
    rows.push(`1000 object nguon: nen ${base1000.toFixed(0)} ms, co quy tac ${rule1000.toFixed(0)} ms`);
    console.log(`[P7-07 PERF] kho ${drawing.size} object\n${rows.join('\n')}`);

    // Ngưỡng rộng: 1.000 object nguồn trên kho 10.000 object phải xong dưới 10 giây.
    expect(rule1).toBeLessThan(3000);
    expect(rule50).toBeLessThan(5000);
    expect(rule1000).toBeLessThan(10_000);
  }, 300_000);
});

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { MAX_FAILURES, failureCount, resetRateLimit } from '../src/auth/rateLimit.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('gioi han dang nhap sai', () => {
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
  });

  it('11 lan sai lien tiep thi tra 429', async () => {
    await createTestUser(pool, { login: 'giodan', password: 'mat-khau-123456' });
    for (let i = 0; i < MAX_FAILURES; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/login')
        .send({ username: 'giodan', password: 'sai-roi' });
      expect(response.status).toBe(401);
    }
    const limited = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'giodan', password: 'sai-roi' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('rate_limited');
  });

  it('dang nhap dung khong bi dem them', async () => {
    await createTestUser(pool, { login: 'giodan2', password: 'mat-khau-123456' });
    const ok = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'giodan2', password: 'mat-khau-123456' });
    expect(ok.status).toBe(200);
    expect(failureCount('giodan2', '127.0.0.1')).toBe(0);
  });

  it('sai 10 lan roi dang nhap dung van duoc phep', async () => {
    await createTestUser(pool, { login: 'giodan3', password: 'mat-khau-123456' });
    for (let i = 0; i < MAX_FAILURES; i += 1) {
      await request(app).post('/api/v1/auth/login').send({ username: 'giodan3', password: 'sai-roi' });
    }
    const ok = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'giodan3', password: 'mat-khau-123456' });
    expect(ok.status).toBe(200);
  });

  it('gioi han theo cap (ten, IP) nen khong lan sang ten khac', async () => {
    await createTestUser(pool, { login: 'giodan4', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'khac2', password: 'mat-khau-123456' });
    for (let i = 0; i < MAX_FAILURES + 1; i += 1) {
      await request(app).post('/api/v1/auth/login').send({ username: 'giodan4', password: 'sai-roi' });
    }
    const other = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'khac2', password: 'mat-khau-123456' });
    expect(other.status).toBe(200);
  });
});

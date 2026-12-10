import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('access token', () => {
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

  async function login(loginName: string, password: string): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: loginName, password });
    return String(response.headers['set-cookie']);
  }

  it('tao token hien gia tri mot lan', async () => {
    await createTestUser(pool, { login: 'tk1', password: 'mat-khau-123456' });
    const cookie = await login('tk1', 'mat-khau-123456');

    const created = await request(app).post('/api/v1/me/tokens').set('Cookie', cookie).send({ name: 'may' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'may' });
    expect(typeof created.body.token).toBe('string');
    expect(String(created.body.token).startsWith('cgt_')).toBe(true);
    expect(String(created.body.prefix)).toHaveLength(8);

    const list = await request(app).get('/api/v1/me/tokens').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    // Danh sach khong chua gia tri token.
    expect(JSON.stringify(list.body)).not.toContain(String(created.body.token));
    expect(list.body[0]).not.toHaveProperty('token');
  });

  it('gia tri token khong bao gio nam trong DB', async () => {
    await createTestUser(pool, { login: 'tk2', password: 'mat-khau-123456' });
    const cookie = await login('tk2', 'mat-khau-123456');
    const created = await request(app).post('/api/v1/me/tokens').set('Cookie', cookie).send({ name: 'may' });
    const value = String(created.body.token);

    const rows = await pool.query<{ token_hash: string }>(
      `SELECT encode(token_hash, 'hex') AS token_hash FROM access_tokens`,
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const row of rows.rows) {
      expect(row.token_hash).not.toContain(value);
      expect(row.token_hash).toHaveLength(64);
    }
  });

  it('token sai tra 401', async () => {
    await createTestUser(pool, { login: 'tk3', password: 'mat-khau-123456' });
    const response = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer cgt_khong-ton-tai');
    expect(response.status).toBe(401);
  });

  it('thu hoi token thi khong dung duoc nua', async () => {
    await createTestUser(pool, { login: 'tk4', password: 'mat-khau-123456' });
    const cookie = await login('tk4', 'mat-khau-123456');
    const created = await request(app).post('/api/v1/me/tokens').set('Cookie', cookie).send({ name: 'may' });
    const token = String(created.body.token);

    const before = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(before.status).toBe(200);

    const revoked = await request(app)
      .delete(`/api/v1/me/tokens/${created.body.id}`)
      .set('Cookie', cookie);
    expect(revoked.status).toBe(204);

    const after = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(401);
  });

  it('xoa token khong ton tai tra 404', async () => {
    await createTestUser(pool, { login: 'tk5', password: 'mat-khau-123456' });
    const cookie = await login('tk5', 'mat-khau-123456');
    const response = await request(app).delete('/api/v1/me/tokens/999999').set('Cookie', cookie);
    expect(response.status).toBe(404);
  });

  it('khong the xoa token cua nguoi khac', async () => {
    await createTestUser(pool, { login: 'tk6', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'tk7', password: 'mat-khau-123456' });
    const cookie6 = await login('tk6', 'mat-khau-123456');
    const cookie7 = await login('tk7', 'mat-khau-123456');

    const created = await request(app).post('/api/v1/me/tokens').set('Cookie', cookie6).send({ name: 'x' });
    const response = await request(app)
      .delete(`/api/v1/me/tokens/${created.body.id}`)
      .set('Cookie', cookie7);
    expect(response.status).toBe(404);
  });

  it('tao token can dang nhap', async () => {
    const response = await request(app).post('/api/v1/me/tokens').send({ name: 'x' });
    expect(response.status).toBe(401);
  });

  it('ten token qua dai bi tu choi', async () => {
    await createTestUser(pool, { login: 'tk8', password: 'mat-khau-123456' });
    const cookie = await login('tk8', 'mat-khau-123456');
    const response = await request(app)
      .post('/api/v1/me/tokens')
      .set('Cookie', cookie)
      .send({ name: 'x'.repeat(101) });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('validation_failed');
  });
});

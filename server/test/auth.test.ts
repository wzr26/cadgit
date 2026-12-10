import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { SESSION_COOKIE } from '../src/auth/sessions.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('xac thuc (POST /auth/login, /auth/logout, GET /me)', () => {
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

  it('dang nhap dung tra Me va dat cookie', async () => {
    await createTestUser(pool, { login: 'ninh', password: 'mat-khau-123456' });
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh', password: 'mat-khau-123456' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ login: 'ninh', kind: 'user', isSiteAdmin: false });
    expect(response.body).not.toHaveProperty('passwordHash');
    const cookie = response.headers['set-cookie'];
    expect(cookie).toBeDefined();
    expect(String(cookie)).toContain(`${SESSION_COOKIE}=`);
    expect(String(cookie)).toContain('HttpOnly');
    expect(String(cookie)).toContain('SameSite=Lax');
  });

  it('cookie khong co Secure khi chua phai production', async () => {
    await createTestUser(pool, { login: 'ninh2', password: 'mat-khau-123456' });
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh2', password: 'mat-khau-123456' });
    expect(String(response.headers['set-cookie'])).not.toContain('Secure');
  });

  it('sai mat khau va tai khoan khong ton tai cho cung thong bao', async () => {
    await createTestUser(pool, { login: 'ninh3', password: 'mat-khau-123456' });
    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh3', password: 'sai-roi' });
    const missing = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'khong-ton-tai', password: 'sai-roi' });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body.error.code).toBe('unauthenticated');
    expect(missing.body.error.code).toBe('unauthenticated');
    expect(wrong.body.error.message).toBe(missing.body.error.message);
  });

  it('khong co route dang ky cong khai', async () => {
    const response = await request(app)
      .post('/api/v1/auth/register')
      .send({ username: 'moi', password: 'mat-khau-123456' });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('GET /me can cookie', async () => {
    await createTestUser(pool, { login: 'ninh4', password: 'mat-khau-123456' });
    const without = await request(app).get('/api/v1/me');
    expect(without.status).toBe(401);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh4', password: 'mat-khau-123456' });
    const cookie = login.headers['set-cookie'];
    const withCookie = await request(app).get('/api/v1/me').set('Cookie', String(cookie));
    expect(withCookie.status).toBe(200);
    expect(withCookie.body.login).toBe('ninh4');
  });

  it('dang xuat xoa phien', async () => {
    await createTestUser(pool, { login: 'ninh5', password: 'mat-khau-123456' });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh5', password: 'mat-khau-123456' });
    const cookie = String(login.headers['set-cookie']);

    const logout = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(logout.status).toBe(204);

    const after = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(after.status).toBe(401);
  });

  it('chi luu bam cua phien trong DB, khong luu gia tri phien', async () => {
    await createTestUser(pool, { login: 'ninh6', password: 'mat-khau-123456' });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh6', password: 'mat-khau-123456' });
    const cookie = String(login.headers['set-cookie']);
    const value = decodeURIComponent(cookie.split(';')[0]?.split('=')[1] ?? '');

    const rows = await pool.query<{ token_hash: string }>(
      `SELECT encode(token_hash, 'hex') AS token_hash FROM sessions`,
    );
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const row of rows.rows) {
      expect(row.token_hash).not.toContain(value);
      expect(row.token_hash).toHaveLength(64); // sha256 hex
    }
  });

  it('co the dang nhap bang Bearer token', async () => {
    await createTestUser(pool, { login: 'ninh7', password: 'mat-khau-123456' });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ninh7', password: 'mat-khau-123456' });
    const cookie = String(login.headers['set-cookie']);

    const created = await request(app)
      .post('/api/v1/me/tokens')
      .set('Cookie', cookie)
      .send({ name: 'cli' });
    expect(created.status).toBe(201);
    const token = created.body.token as string;

    const me = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.login).toBe('ninh7');
  });
});

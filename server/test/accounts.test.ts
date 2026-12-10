import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('quan tri tai khoan (/admin/users)', () => {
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

  async function loginAs(login: string, password: string): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: login, password });
    return String(response.headers['set-cookie']);
  }

  it('route admin can dang nhap thi 401', async () => {
    const response = await request(app).post('/api/v1/admin/users').send({
      login: 'moi',
      password: 'mat-khau-123456',
    });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('unauthenticated');
  });

  it('nguoi thuong go /admin bi 403', async () => {
    await createTestUser(pool, { login: 'thuong', password: 'mat-khau-123456' });
    const cookie = await loginAs('thuong', 'mat-khau-123456');
    const response = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', cookie)
      .send({ login: 'moi', password: 'mat-khau-123456' });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
  });

  it('site admin tao duoc tai khoan', async () => {
    await createTestUser(pool, { login: 'admin1', password: 'mat-khau-123456', isSiteAdmin: true });
    const cookie = await loginAs('admin1', 'mat-khau-123456');
    const response = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', cookie)
      .send({ login: 'moi', password: 'mat-khau-123456', displayName: 'Người Mới' });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ login: 'moi', kind: 'user', displayName: 'Người Mới' });
    expect(response.body).not.toHaveProperty('passwordHash');
  });

  it('login trung (khac hoa thuong) tra 409', async () => {
    await createTestUser(pool, { login: 'admin2', password: 'mat-khau-123456', isSiteAdmin: true });
    await createTestUser(pool, { login: 'moi', password: 'mat-khau-123456' });
    const cookie = await loginAs('admin2', 'mat-khau-123456');
    const response = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', cookie)
      .send({ login: 'MOI', password: 'mat-khau-123456' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('conflict');
  });

  it('ten danh rieng bi tu choi 422', async () => {
    await createTestUser(pool, { login: 'admin3', password: 'mat-khau-123456', isSiteAdmin: true });
    const cookie = await loginAs('admin3', 'mat-khau-123456');
    const response = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', cookie)
      .send({ login: 'settings', password: 'mat-khau-123456' });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('validation_failed');
  });

  it('mat khau ngan hon 10 ky tu bi tu choi 422', async () => {
    await createTestUser(pool, { login: 'admin4', password: 'mat-khau-123456', isSiteAdmin: true });
    const cookie = await loginAs('admin4', 'mat-khau-123456');
    const response = await request(app)
      .post('/api/v1/admin/users')
      .set('Cookie', cookie)
      .send({ login: 'moi2', password: 'ngan' });
    expect(response.status).toBe(422);
  });

  it('khoa tai khoan lam phien va token mat hieu luc ngay', async () => {
    await createTestUser(pool, { login: 'admin5', password: 'mat-khau-123456', isSiteAdmin: true });
    await createTestUser(pool, { login: 'bi-khoa', password: 'mat-khau-123456' });
    const adminCookie = await loginAs('admin5', 'mat-khau-123456');
    const userCookie = await loginAs('bi-khoa', 'mat-khau-123456');
    const token = await request(app)
      .post('/api/v1/me/tokens')
      .set('Cookie', userCookie)
      .send({ name: 'x' });
    const tokenValue = String(token.body.token);

    const patched = await request(app)
      .patch('/api/v1/admin/users/bi-khoa')
      .set('Cookie', adminCookie)
      .send({ disabled: true });
    expect(patched.status).toBe(200);
    expect(patched.body.disabled).toBe(true);

    const withCookie = await request(app).get('/api/v1/me').set('Cookie', userCookie);
    expect(withCookie.status).toBe(401);
    const withToken = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${tokenValue}`);
    expect(withToken.status).toBe(401);
  });

  it('khong the tu thu quyen site admin cuoi cung', async () => {
    await createTestUser(pool, { login: 'admin6', password: 'mat-khau-123456', isSiteAdmin: true });
    const cookie = await loginAs('admin6', 'mat-khau-123456');
    const response = await request(app)
      .patch('/api/v1/admin/users/admin6')
      .set('Cookie', cookie)
      .send({ isSiteAdmin: false });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('validation_failed');
  });

  it('GET /users khong lo isSiteAdmin cua nguoi khac', async () => {
    await createTestUser(pool, { login: 'admin7', password: 'mat-khau-123456', isSiteAdmin: true });
    await createTestUser(pool, { login: 'binhthuong', password: 'mat-khau-123456' });
    const cookie = await loginAs('binhthuong', 'mat-khau-123456');

    const list = await request(app).get('/api/v1/users').set('Cookie', cookie);
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain('password');
    for (const account of list.body as Array<Record<string, unknown>>) {
      expect(account).not.toHaveProperty('isSiteAdmin');
      expect(account).not.toHaveProperty('passwordHash');
    }
  });

  it('GET /users/:login tra 404 khi khong ton tai', async () => {
    await createTestUser(pool, { login: 'admin8', password: 'mat-khau-123456', isSiteAdmin: true });
    const cookie = await loginAs('admin8', 'mat-khau-123456');
    const response = await request(app).get('/api/v1/users/khong-co').set('Cookie', cookie);
    expect(response.status).toBe(404);
  });

  it('tim kiem nguoi dung theo ten hien thi', async () => {
    await createTestUser(pool, {
      login: 'timkiem',
      password: 'mat-khau-123456',
      displayName: 'Nguyễn Văn A',
    });
    await createTestUser(pool, { login: 'khac', password: 'mat-khau-123456' });
    const cookie = await loginAs('khac', 'mat-khau-123456');
    const response = await request(app).get('/api/v1/users?q=Nguyen').set('Cookie', cookie);
    expect(response.status).toBe(200);
  });
});

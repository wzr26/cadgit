import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { ApiError } from '../src/http/errors.js';

import { createTestApp, testPool } from './helpers.js';

describe('dinh dang loi (spec/protocol.md §10)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;

  beforeAll(() => {
    pool = testPool();
    app = createTestApp(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('ApiError tra dung dang JSON', async () => {
    const errorApp = createTestApp(pool, (app) => {
      app.get('/api/v1/__loi', () => {
        throw new ApiError(409, 'non_fast_forward', 'Khong phai fast-forward.', { current: 'abc' });
      });
    });
    const response = await request(errorApp).get('/api/v1/__loi');
    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: {
        code: 'non_fast_forward',
        message: 'Khong phai fast-forward.',
        details: { current: 'abc' },
      },
    });
  });

  it('loi la tra 500 internal co requestId, khong lo stack hay SQL', async () => {
    const errorApp = createTestApp(pool, (app) => {
      app.get('/api/v1/__loi2', () => {
        throw new Error('SELECT * FROM bang_bi_mat; mat chieu');
      });
    });
    const response = await request(errorApp).get('/api/v1/__loi2');
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('internal');
    expect(typeof response.body.error.details.requestId).toBe('string');
    const text = JSON.stringify(response.body);
    expect(text).not.toContain('SELECT');
    expect(text).not.toContain('stack');
    expect(text).not.toContain('mat chieu');
  });

  it('JSON sai cu phap tra 400 bad_request', async () => {
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{khong phai json');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('bad_request');
  });

  it('than qua lon tra 413 payload_too_large', async () => {
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) }));
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('payload_too_large');
  });

  it('route khong ton tai tra 404 not_found', async () => {
    const response = await request(app).get('/api/v1/khong-co');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('chi cho phep CORS tu origin da cau hinh', async () => {
    const allowed = await request(app).get('/api/v1/health').set('Origin', 'http://localhost:5180');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5180');

    const other = await request(app).get('/api/v1/health').set('Origin', 'http://evil.example');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});

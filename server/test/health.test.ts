import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { createTestApp, resetDb, testPool } from './helpers.js';

describe('GET /api/v1/health', () => {
  let pool: Pool;

  beforeAll(() => {
    pool = testPool();
  });

  afterAll(async () => {
    await pool.end();
  });

  it('tra 200 khi DB song', async () => {
    const app = createTestApp(pool);
    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('tra 500 internal co requestId khi mat ket noi', async () => {
    // Pool tro toi cong khong co gi: truy van se that bai.
    const broken = testPool();
    await broken.end();
    const app = createTestApp(broken);
    const response = await request(app).get('/api/v1/health');
    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('internal');
    expect(typeof response.body.error.details.requestId).toBe('string');
    // Khong lo stack hay SQL.
    expect(JSON.stringify(response.body)).not.toContain('at ');
    expect(JSON.stringify(response.body)).not.toMatch(/select|SELECT/);
  });

  it('co header X-Request-Id', async () => {
    const app = createTestApp(pool);
    const response = await request(app).get('/api/v1/health');
    expect(response.headers['x-request-id']).toBeDefined();
  });

  it('resetDb khong hong schema_migrations', async () => {
    await resetDb(pool);
    const rows = await pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM schema_migrations',
    );
    expect(Number(rows.rows[0]?.count ?? '0')).toBeGreaterThan(0);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Pool } from 'pg';

import { createTestApp, testPool } from './helpers.js';

describe('phuc vu web build (P6-01)', () => {
  let pool: Pool;
  const oldWebDist = process.env.WEB_DIST;

  beforeAll(() => {
    pool = testPool();
  });

  afterAll(async () => {
    if (oldWebDist === undefined) delete process.env.WEB_DIST;
    else process.env.WEB_DIST = oldWebDist;
    await pool.end();
  });

  it('khong co dist: GET /login van 404 JSON, API khong anh huong', async () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cadgit-no-dist-'));
    process.env.WEB_DIST = empty;
    const app = createTestApp(pool);
    const page = await request(app).get('/login');
    expect(page.status).toBe(404);
    expect(page.body.error.code).toBe('not_found');
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
  });

  it('co dist: index.html cho route SPA, file tinh, 404 cho asset thieu', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cadgit-web-dist-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>cadgit</title>');
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1);');
    process.env.WEB_DIST = dir;
    const app = createTestApp(pool);

    for (const route of ['/', '/login', '/new', '/mo-than-a/hien-trang']) {
      const page = await request(app).get(route);
      expect(page.status).toBe(200);
      expect(page.text).toContain('<title>cadgit</title>');
    }
    const asset = await request(app).get('/assets/app.js');
    expect(asset.status).toBe(200);
    expect(asset.text).toContain('console.log(1);');
    const missing = await request(app).get('/assets/khong-co.js');
    expect(missing.status).toBe(404);
    const post = await request(app).post('/login');
    expect(post.status).toBe(404);
    expect(post.body.error.code).toBe('not_found');
  });
});

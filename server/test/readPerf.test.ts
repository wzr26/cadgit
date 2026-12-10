/**
 * Hiệu năng API đọc (P3-08, bước 8).
 *
 * - Lịch sử **2.000 commit**: trang đầu `commits` phải < 500 ms.
 * - **20 nhánh**: `branches` phải < 1 giây.
 *
 * Commit được chèn thẳng vào DB (không qua HTTP) để phép đo không lẫn thời
 * gian nạp object.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('hieu nang API doc (P3-08)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let authorId: number;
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
    resetRateLimit();
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    authorId = owner.id;
    await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'mat-khau-123456' });
    cookie = String(login.headers['set-cookie']);
  });

  /** Chèn một chuỗi commit (2.000 commit) thẳng vào DB. */
  async function insertHistory(count: number): Promise<string[]> {
    const repo = await repoId(pool);
    const hashes: string[] = [];
    const rows: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const hash = `${i.toString(16).padStart(64, '0')}`;
      hashes.push(hash);
      rows.push(
        `(${repo}, '${hash}', 'tree-${i}', ARRAY[${i > 0 ? `'${hashes[i - 1] as string}'` : ''}]::text[], ${authorId}, 'Chu', 'c${i}', now(), ${i})`,
      );
    }
    await pool.query(
      `INSERT INTO commits (repo_id, hash, tree, parents, author_id, author_name, message, authored_at, generation)
       VALUES ${rows.join(', ')}`,
    );
    return hashes;
  }

  it('lich su 2.000 commit: trang dau commits < 500 ms', async () => {
    const hashes = await insertHistory(2000);
    await pool.query('INSERT INTO refs (repo_id, name, commit_hash) VALUES ($1, $2, $3)', [
      await repoId(pool),
      'refs/heads/main',
      hashes[hashes.length - 1],
    ]);

    const started = Date.now();
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/commits')
      .query({ ref: 'main', limit: 30 })
      .set('Cookie', cookie);
    const elapsed = Date.now() - started;

    expect(response.status).toBe(200);
    expect((response.body.items as unknown[]).length).toBe(30);
    console.log(`[P3-08] commits 2.000 commit: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(500);
  }, 120000);

  it('20 nhanh: branches < 1 giay', async () => {
    const hashes = await insertHistory(2000);
    const repo = await repoId(pool);
    const values: string[] = [];
    for (let i = 0; i < 20; i += 1) {
      values.push(`(${repo}, 'refs/heads/b${i}', '${hashes[hashes.length - 1] as string}')`);
    }
    await pool.query(`INSERT INTO refs (repo_id, name, commit_hash) VALUES ${values.join(', ')}`);

    const started = Date.now();
    const response = await request(app)
      .get('/api/v1/repos/chu/repo/branches')
      .set('Cookie', cookie);
    const elapsed = Date.now() - started;

    expect(response.status).toBe(200);
    expect((response.body as unknown[]).length).toBe(20);
    console.log(`[P3-08] branches voi 20 nhanh: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(1000);
  }, 120000);
});

/** Lấy id của repo `chu/repo`. */
async function repoId(pool: Pool): Promise<number> {
  const result = await pool.query<{ id: string }>(
    `SELECT r.id FROM repos r JOIN accounts a ON a.id = r.owner_id WHERE a.login = 'chu' AND r.name = 'repo'`,
  );
  const id = result.rows[0]?.id;
  if (id === undefined) throw new Error('khong tim thay repo');
  return Number(id);
}

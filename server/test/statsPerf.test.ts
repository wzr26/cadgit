/**
 * Hiệu năng `GET …/stats` (P6-10).
 *
 * Repo 10.000 object + 2.000 commit: `GET /stats` dưới 500 ms khi máy rảnh.
 * Dữ liệu dựng thật bằng core-ts (blob chuẩn hóa, cây thật), chèn thẳng vào
 * DB để thời gian đo không lẫn thời gian nạp object.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { buildTree } from './readFixtures.js';
import { blobOf, commitObject, lineEntity } from './factories.js';

const OBJECT_COUNT = 10000;
const COMMIT_COUNT = 2000;

describe('hieu nang GET /stats (P6-10)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let cookie: string;

  beforeAll(() => {
    pool = testPool();
    app = createTestApp(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('10.000 object + 2.000 commit: GET /stats duoi 500 ms', async () => {
    await resetDb(pool);
    resetRateLimit();
    await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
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
    const repoRows = await pool.query<{ id: number }>(
      "SELECT id FROM repos WHERE name = 'repo'",
    );
    const repoId = repoRows.rows[0]?.id;
    if (repoId === undefined) throw new Error('thieu repo');

    // 1. 10.000 blob Line that (chia 2 layer) + cay that.
    const entries: Array<[string, string]> = [];
    const blobValues: string[] = [];
    for (let i = 0; i < OBJECT_COUNT; i += 1) {
      const blob = blobOf(lineEntity(i, 0, i + 1, 1));
      // oid phai la UUID v4 viet thuong (schema cay bat buoc).
      const oid = `aaaaaaaa-aaaa-4aaa-8aaa-${i.toString(16).padStart(12, '0')}`;
      entries.push([oid, blob.hash]);
      blobValues.push(`(${repoId}, '${blob.hash}', 'blob', '${blob.body.replace(/'/g, "''")}', ${blob.body.length})`);
    }
    const half = OBJECT_COUNT / 2;
    const tree = buildTree([
      { name: 'L1', objects: entries.slice(0, half) },
      { name: 'L2', objects: entries.slice(half) },
    ]);
    const treeValues = tree.objects.map(
      (object) =>
        `(${repoId}, '${object.hash}', '${object.kind}', '${object.body.replace(/'/g, "''")}', ${object.body.length})`,
    );
    for (let start = 0; start < blobValues.length; start += 2000) {
      await pool.query(
        `INSERT INTO objects (repo_id, hash, kind, body, size) VALUES ${blobValues.slice(start, start + 2000).join(', ')}`,
      );
    }
    for (let start = 0; start < treeValues.length; start += 2000) {
      await pool.query(
        `INSERT INTO objects (repo_id, hash, kind, body, size) VALUES ${treeValues.slice(start, start + 2000).join(', ')}`,
      );
    }

    // 2. Chuoi 2.000 commit cung tro ve mot cay.
    const hashes: string[] = [];
    {
      let p = '';
      for (let i = 0; i < COMMIT_COUNT; i += 1) {
        const commit = commitObject({
          authorId: owner.id,
          authorName: 'Chu',
          message: `c${i}`,
          parents: p === '' ? [] : [p],
          tree: tree.rootHash,
        });
        p = commit.hash;
        hashes.push(commit.hash);
      }
    }
    const rows = hashes.map(
      (hash, i) =>
        `(${repoId}, '${hash}', '${tree.rootHash}', ${
          i === 0 ? 'ARRAY[]::text[]' : `ARRAY['${hashes[i - 1] as string}']`
        }, ${owner.id}, 'Chu', 'c${i}', now(), ${i})`,
    );
    for (let start = 0; start < rows.length; start += 500) {
      await pool.query(
        `INSERT INTO commits (repo_id, hash, tree, parents, author_id, author_name, message, authored_at, generation) VALUES ${rows.slice(start, start + 500).join(', ')}`,
      );
    }
    await pool.query('INSERT INTO refs (repo_id, name, commit_hash) VALUES ($1, $2, $3)', [
      repoId,
      'refs/heads/main',
      hashes[hashes.length - 1] as string,
    ]);

    const started = Date.now();
    const response = await request(app).get('/api/v1/repos/chu/repo/stats').set('Cookie', cookie);
    const elapsed = Date.now() - started;
    expect(response.status).toBe(200);
    expect(response.body.commitCount).toBe(COMMIT_COUNT);
    expect(response.body.objectCount).toBe(OBJECT_COUNT);
    expect(response.body.layerCount).toBe(2);
    expect(response.body.branchCount).toBe(1);
    expect(response.body.head).toBe(hashes[hashes.length - 1]);
    console.log(`GET /stats 10k object + 2k commit: ${elapsed} ms`);
    expect(elapsed).toBeLessThan(500);
  }, 120000);
});

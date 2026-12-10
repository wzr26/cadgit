/**
 * Hiệu năng dữ liệu bản đồ (P3-09, bước 6).
 *
 * Repo **10.000 object**: `GET …/features` phải < 3 giây (tiêu chí web ở
 * plan §6.15). Với `bbox` nhỏ phải nhanh hơn rõ rệt.
 *
 * Dữ liệu được chèn thẳng vào DB để phép đo chỉ đo phần **đọc**.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { canonicalize } from '@cadgit/core';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

const COUNT = 10_000;
const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

describe('hieu nang du lieu ban do (P3-09)', () => {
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

  beforeEach(async () => {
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
  });

  /** Dung cay voi 10.000 object va 1 commit. */
  async function seed(): Promise<number> {
    const repoResult = await pool.query<{ id: string }>(
      `SELECT r.id FROM repos r JOIN accounts a ON a.id = r.owner_id
        WHERE a.login = 'chu' AND r.name = 'repo'`,
    );
    const repo = Number(repoResult.rows[0]?.id);

    // 10.000 blob + hinh hoc.
    await pool.query(
      `INSERT INTO objects (repo_id, hash, kind, body, size)
       SELECT $1, lpad(to_hex(i), 64, '0'), 'blob',
              '{"geom":{"end":[1000,1000,0],"start":[0,0,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1}',
              octet_length('{"geom":{"end":[1000,1000,0],"start":[0,0,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1}')
         FROM generate_series(1, $2) i`,
      [repo, COUNT],
    );
    await pool.query(
      `INSERT INTO blob_geom (repo_id, hash, geom, bbox)
       SELECT $1, lpad(to_hex(i), 64, '0'),
              ST_GeomFromText(format('LINESTRING(%s 0, %s 1)', i, i + 1), 0),
              ST_GeomFromText(format('POLYGON((%s 0, %s 0, %s 1, %s 1, %s 0))', i, i + 1, i + 1, i, i), 0)
         FROM generate_series(1, $2) i`,
      [repo, COUNT],
    );

    // Danh sach (oid, blobHash) sap xep theo oid.
    const pairs: Array<[string, string]> = [];
    for (let i = 1; i <= COUNT; i += 1) {
      const digest = `${i.toString(16).padStart(32, '0')}${'0'.repeat(32)}`;
      pairs.push([
        `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`,
        i.toString(16).padStart(64, '0'),
      ]);
    }
    pairs.sort((a, b) => (a[0] < b[0] ? -1 : 1));

    // Gom theo tien to bucket.
    const byPrefix = new Map<string, Array<[string, string]>>();
    for (const pair of pairs) {
      const prefix = pair[0].slice(0, 2);
      const list = byPrefix.get(prefix) ?? [];
      list.push(pair);
      byPrefix.set(prefix, list);
    }

    const treeRows: string[] = [];
    const bucketEntries: Array<[string, string]> = [];
    let index = 0;
    for (const prefix of [...byPrefix.keys()].sort()) {
      const body = canonicalize({ objects: byPrefix.get(prefix) ?? [], t: 'bucket', v: 1 });
      const hash = `b${(index + 1).toString(16).padStart(63, '0')}`;
      treeRows.push(`('${hash}', 'tree', ${literal(body)}, ${Buffer.byteLength(body, 'utf8')})`);
      bucketEntries.push([prefix, hash]);
      index += 1;
    }

    const layerBody = canonicalize({
      buckets: bucketEntries,
      name: 'A',
      props: PROPS,
      t: 'layer',
      v: 1,
    });
    const layerHash = `c${(index + 1).toString(16).padStart(63, '0')}`;
    treeRows.push(`('${layerHash}', 'tree', ${literal(layerBody)}, ${Buffer.byteLength(layerBody, 'utf8')})`);

    const rootBody = canonicalize({ layers: [['A', layerHash]], t: 'root', v: 1 });
    const rootHash = `d${(index + 2).toString(16).padStart(63, '0')}`;
    treeRows.push(`('${rootHash}', 'tree', ${literal(rootBody)}, ${Buffer.byteLength(rootBody, 'utf8')})`);

    await pool.query(
      `INSERT INTO objects (repo_id, hash, kind, body, size)
       SELECT $1, hash, kind, body, size FROM (VALUES ${treeRows.join(', ')}) t(hash, kind, body, size)`,
      [repo],
    );

    // Commit + ref (hash gia nhung ton tai trong DB).
    const commitHash = 'e'.repeat(64);
    await pool.query(
      `INSERT INTO commits (repo_id, hash, tree, parents, author_id, author_name, message, authored_at, generation)
       VALUES ($1, $2, $3, '{}', 1, 'Chu', 'c1', now(), 0)`,
      [repo, commitHash, rootHash],
    );
    await pool.query('INSERT INTO refs (repo_id, name, commit_hash) VALUES ($1, $2, $3)', [
      repo,
      'refs/heads/main',
      commitHash,
    ]);
    return repo;
  }

  it('features 10.000 object < 3 giay; bbox nho nhanh hon ro ret', async () => {
    await seed();

    const started = Date.now();
    const all = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .set('Cookie', cookie);
    const elapsedAll = Date.now() - started;

    expect(all.status).toBe(200);
    expect((all.body.features as unknown[]).length).toBe(COUNT);
    const sizeAll = JSON.stringify(all.body).length;

    const startedBbox = Date.now();
    const small = await request(app)
      .get('/api/v1/repos/chu/repo/features')
      .query({ bbox: '0,0,10,10' })
      .set('Cookie', cookie);
    const elapsedBbox = Date.now() - startedBbox;

    expect(small.status).toBe(200);
    const sizeSmall = JSON.stringify(small.body).length;

    console.log(`[P3-09] features 10.000 object: ${elapsedAll} ms, phan hoi ${sizeAll} byte`);
    console.log(
      `[P3-09] features voi bbox nho: ${elapsedBbox} ms, phan hoi ${sizeSmall} byte, ${
        (small.body.features as unknown[]).length
      } feature`,
    );
    expect(elapsedAll).toBeLessThan(3000);
    expect(elapsedBbox).toBeLessThan(elapsedAll);
  }, 180000);
});

/** Chuyen chuoi thanh literal SQL. */
function literal(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';

import { MigrationError, migrate } from '../src/migrate.js';

import { testPool } from './helpers.js';

describe('migrate', () => {
  let pool: Pool;
  const tempDirs: string[] = [];

  beforeAll(() => {
    pool = testPool();
  });

  afterAll(async () => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    await pool.end();
  });

  function makeDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'cadgit-mig-'));
    tempDirs.push(dir);
    return dir;
  }

  it('chay migration tren DB rong', async () => {
    const dir = makeDir();
    writeFileSync(join(dir, '001_x.sql'), 'CREATE TABLE mig_a (id int);');
    const result = await migrate(pool, dir);
    expect(result.applied).toEqual(['001_x.sql']);
    const rows = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename = 'mig_a'",
    );
    expect(rows.rows).toHaveLength(1);
  });

  it('chay lai khong doi gi', async () => {
    const dir = makeDir();
    writeFileSync(join(dir, '001_y.sql'), 'CREATE TABLE mig_b (id int);');
    await migrate(pool, dir);
    const again = await migrate(pool, dir);
    expect(again.applied).toEqual([]);
    expect(again.skipped).toEqual(['001_y.sql']);
  });

  it('tu choi khi file da chay bi sua', async () => {
    const dir = makeDir();
    const file = join(dir, '001_z.sql');
    writeFileSync(file, 'CREATE TABLE mig_c (id int);');
    await migrate(pool, dir);
    writeFileSync(file, 'CREATE TABLE mig_c (id int, extra text);');
    try {
      await migrate(pool, dir);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect(error).toBeInstanceOf(MigrationError);
    }
  });

  it('rollback hoan toan khi migration loi', async () => {
    const dir = makeDir();
    writeFileSync(
      join(dir, '001_ok.sql'),
      'CREATE TABLE mig_d (id int); CREATE TABLE mig_e (id int); THIS IS NOT SQL;',
    );
    try {
      await migrate(pool, dir);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect(error).toBeInstanceOf(MigrationError);
    }
    // Ca hai bang deu phai khong ton tai (transaction da rollback).
    const rows = await pool.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('mig_d','mig_e')",
    );
    expect(rows.rows).toHaveLength(0);
    // File khong duoc ghi vao schema_migrations.
    const applied = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM schema_migrations WHERE name = '001_ok.sql'",
    );
    expect(applied.rows[0]?.count).toBe('0');
  });
});

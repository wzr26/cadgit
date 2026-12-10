/**
 * Công cụ migration: chạy các file `migrations/NNN_*.sql` theo thứ tự tên.
 *
 * Mỗi file chạy trong **một transaction**; ghi vào bảng `schema_migrations` kèm
 * checksum. Nếu file đã chạy bị sửa thì từ chối (checksum khác) — không tự
 * sửa lịch sửu đã chạy.
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { Pool } from 'pg';

const MIGRATIONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** Một file migration. */
export interface Migration {
  readonly name: string;
  readonly sql: string;
  readonly checksum: string;
}

/** Kết quả chạy migration. */
export interface MigrationResult {
  readonly applied: string[];
  readonly skipped: string[];
}

/** Lỗi migration: file đã chạy bị sửa. */
export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

function checksumOf(sql: string): string {
  return createHash('sha256').update(sql, 'utf8').digest('hex');
}

/** Đọc tất cả file migration, sắp theo tên. */
export function readMigrations(directory: string = MIGRATIONS_DIR): Migration[] {
  const files = readdirSync(directory)
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return files.map((name) => {
    const sql = readFileSync(join(directory, name), 'utf8');
    return { name, sql, checksum: checksumOf(sql) };
  });
}

/** Tạo bảng `schema_migrations` nếu chưa có. */
export async function ensureMigrationsTable(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name        text PRIMARY KEY,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now()
    )
  `);
}

/**
 * Chạy các migration còn thiếu.
 *
 * @throws MigrationError khi file đã chạy có checksum khác, hoặc khi SQL lỗi.
 */
export async function migrate(pool: Pool, directory: string = MIGRATIONS_DIR): Promise<MigrationResult> {
  await ensureMigrationsTable(pool);

  const done = await pool.query<{ name: string; checksum: string }>(
    'SELECT name, checksum FROM schema_migrations',
  );
  const applied = new Map(done.rows.map((row) => [row.name, row.checksum]));

  const migrations = readMigrations(directory);
  const result: MigrationResult = { applied: [], skipped: [] };

  for (const migration of migrations) {
    const previous = applied.get(migration.name);
    if (previous !== undefined) {
      if (previous !== migration.checksum) {
        throw new MigrationError(
          `File migration "${migration.name}" đã chạy nhưng nội dung đã thay đổi (checksum khác). ` +
            'Không tự sửa migration đã chạy; hãy tạo file mới.',
        );
      }
      result.skipped.push(migration.name);
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
        migration.name,
        migration.checksum,
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      const detail = error instanceof Error ? error.message : String(error);
      throw new MigrationError(`Migration "${migration.name}" lỗi: ${detail}`);
    } finally {
      client.release();
    }
    result.applied.push(migration.name);
  }

  return result;
}

/** Chạy migration từ dòng lệnh. */
async function main(): Promise<void> {
  const { loadConfig, loadEnvFiles, ConfigError } = await import('./config.js');
  const { createPool } = await import('./db.js');

  loadEnvFiles();
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  const pool = createPool(config);
  try {
    const result = await migrate(pool);
    for (const name of result.applied) {
      console.log(`da chay ${name}`);
    }
    for (const name of result.skipped) {
      console.log(`bo qua ${name} (da chay roi)`);
    }
  } finally {
    await pool.end();
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}

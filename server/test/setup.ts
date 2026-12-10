/**
 * Global setup: tạo DB `cadgit_test`, chạy migration, đặt biến môi trường cho
 * các file test.
 *
 * DB thật (PostgreSQL trong Docker, cổng 5437) — **không** mock.
 * Test **không bao giờ** động vào DB `cadgit`: mọi kết nối đều trỏ tới
 * `cadgit_test`.
 */

import { Pool } from 'pg';

import { loadEnvFiles } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';

export const TEST_DB_NAME = 'cadgit_test';

/** SESSION_SECRET cố định cho test — không phải secret thật. */
export const TEST_SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789';

function readDbPassword(): string {
  const value = process.env.DB_PASSWORD ?? process.env.POSTGRES_PASSWORD;
  if (value === undefined || value.length === 0) {
    throw new Error(
      'Thiếu biến DB_PASSWORD (hoặc POSTGRES_PASSWORD) trong .env — không thể tạo DB test.',
    );
  }
  return value;
}

export async function setup(): Promise<void> {
  loadEnvFiles();

  const password = readDbPassword();
  const base = {
    port: Number(process.env.DB_PORT ?? 5437),
    host: process.env.DB_HOST ?? '127.0.0.1',
    user: process.env.DB_USER ?? 'cadgit',
    password,
  };

  const admin = new Pool({ ...base, database: 'postgres', max: 1 });
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB_NAME}`);
    await admin.query(`CREATE DATABASE ${TEST_DB_NAME}`);
  } finally {
    await admin.end();
  }

  const pool = createPool(
    {
      port: base.port,
      nodeEnv: 'test',
      db: { ...base, name: TEST_DB_NAME },
      sessionSecret: TEST_SESSION_SECRET,
      corsOrigin: 'http://localhost:5180',
      signupMode: 'open',
      termsVersion: '1',
      smtp: { host: '127.0.0.1', port: 1025, secure: false, user: '', password: '' },
      mailFrom: 'cadgit@localhost',
      publicUrl: 'http://localhost:3400',
      anonRateLimitPerMinute: 1000000,
      newAccountRepoLimit: 20,
    },
    TEST_DB_NAME,
  );
  try {
    await migrate(pool);
  } finally {
    await pool.end();
  }

  // Bien cho cac worker cua test (ke thua process.env cua vitest).
  process.env.DB_HOST = base.host;
  process.env.DB_PORT = String(base.port);
  process.env.DB_USER = base.user;
  process.env.DB_PASSWORD = password;
  process.env.DB_NAME = TEST_DB_NAME;
  process.env.SESSION_SECRET = TEST_SESSION_SECRET;
  process.env.CORS_ORIGIN = 'http://localhost:5180';
  process.env.PORT = '3400';
}

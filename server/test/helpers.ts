/**
 * Tiện ích cho test: cấu hình test, pool tới `cadgit_test`, `resetDb()` và
 * `createTestApp()`.
 */

import { Pool } from 'pg';
import type { Express } from 'express';

import { createApp } from '../src/app.js';
import { createUser, findUserById, setUserEmail, markEmailVerified, type AccountRow } from '../src/accounts/repository.js';
import { hashPassword } from '../src/auth/password.js';
import type { Config } from '../src/config.js';
import { createPool } from '../src/db.js';

import { TEST_DB_NAME, TEST_SESSION_SECRET } from './setup.js';

/** Cấu hình cố định cho test (không đọc `.env` thật). */
export function testConfig(): Config {
  return {
    port: 3400,
    nodeEnv: 'test',
    db: {
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? 5437),
      user: process.env.DB_USER ?? 'cadgit',
      password: process.env.DB_PASSWORD ?? '',
      name: TEST_DB_NAME,
    },
    sessionSecret: TEST_SESSION_SECRET,
    corsOrigin: 'http://localhost:5180',
    signupMode: 'open',
    termsVersion: '1',
    smtp: { host: '127.0.0.1', port: 1025, secure: false, user: '', password: '' },
    mailFrom: 'cadgit@localhost',
    publicUrl: 'http://localhost:3400',
    anonRateLimitPerMinute: 120,
    newAccountRepoLimit: 20,
  };
}

/** Pool tới DB test. */
export function testPool(): Pool {
  return createPool(testConfig(), TEST_DB_NAME);
}

/** Xoá dữ liệu mọi bảng nghiệp vụ, giữ nguyên `schema_migrations`. */
export async function resetDb(pool: Pool): Promise<void> {
  // `spatial_ref_sys` là dữ liệu tham chiếu của PostGIS (EPSG/ST_Transform);
  // xóa nó sẽ làm test georeference (P3-14) và mọi transform hỏng.
  const tables = await pool.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' " +
      "AND tablename NOT IN ('schema_migrations', 'spatial_ref_sys')",
  );
  for (const row of tables.rows) {
    await pool.query(`TRUNCATE TABLE "${row.tablename}" RESTART IDENTITY CASCADE`);
  }
}

/** Tạo app Express trỏ tới DB test (cho phép ghi đè một phần config). */
export function createTestApp(pool: Pool, register?: (app: Express) => void, overrideConfig?: Partial<Config>): Express {
  return createApp({ ...testConfig(), ...overrideConfig }, pool, register);
}

/** Tạo người dùng trong DB test (mật khẩu đã băm; mặc định đã xác thực email). */
export async function createTestUser(
  pool: Pool,
  input: {
    readonly login: string;
    readonly password: string;
    readonly isSiteAdmin?: boolean;
    readonly displayName?: string;
    readonly email?: string;
    readonly verified?: boolean;
  },
): Promise<AccountRow> {
  const created = await createUser(pool, {
    login: input.login,
    displayName: input.displayName,
    passwordHash: hashPassword(input.password),
    isSiteAdmin: input.isSiteAdmin ?? false,
  });
  if (created === undefined) {
    throw new Error(`khong tao duoc tai khoan ${input.login}`);
  }
  await setUserEmail(pool, created.id, input.email ?? `${input.login}@example.test`);
  if (input.verified ?? true) {
    await markEmailVerified(pool, created.id);
  }
  const full = await findUserById(pool, created.id);
  if (full === undefined) {
    throw new Error(`khong tim thay tai khoan ${input.login}`);
  }
  return full;
}

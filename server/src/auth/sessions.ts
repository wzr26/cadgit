/**
 * Phiên web: cookie `cadgit_session`.
 *
 * Giá trị phiên là 32 byte ngẫu nhiên (base64url). Server **chỉ lưu bản băm
 * SHA-256**; phiên hết hạn sau 7 ngày không hoạt động.
 */

import { createHash, randomBytes } from 'node:crypto';

import type { Pool } from 'pg';

/** Tên cookie phiên. */
export const SESSION_COOKIE = 'cadgit_session';

/** Số ngày phiên được giữ khi không hoạt động. */
export const SESSION_IDLE_DAYS = 7;

const SESSION_IDLE_MS = SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;

/** Băm một giá trị phiên. */
export function hashSessionToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** Tạo phiên mới, trả về giá trị cookie (chỉ lần này có giá trị thật). */
export async function createSession(
  pool: Pool,
  accountId: number,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + SESSION_IDLE_MS);
  await pool.query(
    `INSERT INTO sessions (account_id, token_hash, created_at, last_used_at, expires_at)
     VALUES ($1, $2, $3, $3, $4)`,
    [accountId, hashSessionToken(token), now, expiresAt],
  );
  return { token, expiresAt };
}

/** Kết quả tra cứu phiên. */
export interface SessionLookup {
  readonly accountId: number;
  readonly expiresAt: Date;
}

/** Tìm phiên còn hiệu lực theo giá trị cookie. */
export async function findSession(
  pool: Pool,
  token: string,
  now: Date = new Date(),
): Promise<SessionLookup | undefined> {
  const result = await pool.query<{ account_id: string; expires_at: Date }>(
    `SELECT account_id, expires_at FROM sessions
     WHERE token_hash = $1 AND expires_at > $2`,
    [hashSessionToken(token), now],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return { accountId: Number(row.account_id), expiresAt: row.expires_at };
}

/** Gia hạn phiên (7 ngày không hoạt động) và cập nhật `last_used_at`. */
export async function touchSession(
  pool: Pool,
  token: string,
  now: Date = new Date(),
): Promise<SessionLookup | undefined> {
  const expiresAt = new Date(now.getTime() + SESSION_IDLE_MS);
  const result = await pool.query<{ account_id: string }>(
    `UPDATE sessions SET last_used_at = $2, expires_at = $3
     WHERE token_hash = $1 AND expires_at > $2
     RETURNING account_id`,
    [hashSessionToken(token), now, expiresAt],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return { accountId: Number(row.account_id), expiresAt };
}

/** Xoá phiên. */
export async function deleteSession(pool: Pool, token: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashSessionToken(token)]);
}

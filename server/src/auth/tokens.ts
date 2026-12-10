/**
 * Access token cho plugin và CLI.
 *
 * Giá trị token: `cgt_` + 32 byte ngẫu nhiên (base64url). Server **chỉ lưu bản
 * băm SHA-256** và `prefix` (8 ký tự đầu) để nhận ra. Giá trị thật chỉ hiện
 * **một lần** lúc tạo.
 */

import { createHash, randomBytes } from 'node:crypto';

import type { Pool } from 'pg';

/** Tiền tố của access token. */
export const TOKEN_PREFIX = 'cgt_';

/** Số ký tự đầu lưu lại để nhận ra token. */
export const TOKEN_RECOGNITION_LENGTH = 8;

const TOKEN_BYTES = 32;

/** Băm giá trị token. */
export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** Một access token đã tạo. */
export interface CreatedToken {
  readonly id: number;
  readonly name: string;
  readonly prefix: string;
  readonly createdAt: Date;
  /** Giá trị token thật — chỉ trả về lúc tạo. */
  readonly token: string;
}

/** Tạo access token mới. */
export async function createAccessToken(
  pool: Pool,
  accountId: number,
  name: string,
  now: Date = new Date(),
): Promise<CreatedToken> {
  const token = `${TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString('base64url')}`;
  const prefix = token.slice(0, TOKEN_RECOGNITION_LENGTH);
  const result = await pool.query<{ id: string; created_at: Date }>(
    `INSERT INTO access_tokens (account_id, name, token_hash, prefix, created_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, created_at`,
    [accountId, name, hashToken(token), prefix, now],
  );
  const row = result.rows[0];
  return {
    id: Number(row?.id ?? '0'),
    name,
    prefix,
    createdAt: row?.created_at ?? now,
    token,
  };
}

/** Token đã lưu (không có giá trị thật). */
export interface StoredToken {
  readonly id: number;
  readonly name: string;
  readonly prefix: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

/** Danh sách token của một tài khoản. */
export async function listAccessTokens(pool: Pool, accountId: number): Promise<StoredToken[]> {
  const result = await pool.query<{
    id: string;
    name: string;
    prefix: string;
    created_at: Date;
    last_used_at: Date | null;
  }>(
    `SELECT id, name, prefix, created_at, last_used_at FROM access_tokens
     WHERE account_id = $1 ORDER BY id`,
    [accountId],
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    prefix: row.prefix,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }));
}

/** Tìm token theo giá trị thật. */
export async function findAccessToken(
  pool: Pool,
  token: string,
): Promise<{ accountId: number; id: number } | undefined> {
  const result = await pool.query<{ account_id: string; id: string }>(
    `SELECT account_id, id FROM access_tokens WHERE token_hash = $1`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return { accountId: Number(row.account_id), id: Number(row.id) };
}

/** Cập nhật `last_used_at` — không quá 1 lần/phút. */
export async function touchAccessToken(
  pool: Pool,
  id: number,
  now: Date = new Date(),
): Promise<void> {
  await pool.query(
    `UPDATE access_tokens SET last_used_at = $2
     WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < $3)`,
    [id, now, new Date(now.getTime() - 60_000)],
  );
}

/** Thu hồi token của một tài khoản. Trả `true` nếu có token bị thu hồi. */
export async function revokeAccessToken(
  pool: Pool,
  accountId: number,
  id: number,
): Promise<boolean> {
  const result = await pool.query('DELETE FROM access_tokens WHERE id = $1 AND account_id = $2', [
    id,
    accountId,
  ]);
  return (result.rowCount ?? 0) > 0;
}

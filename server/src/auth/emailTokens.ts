/**
 * Token email dùng một lần: xác thực địa chỉ (`verify`, hết hạn 24 giờ) và
 * đặt lại mật khẩu (`reset`, hết hạn 1 giờ).
 *
 * Chỉ lưu **bản băm SHA-256** của mã (32 byte ngẫu nhiên base64url).
 * Tạo mã mới thì vô hiệu (used) các mã cùng loại còn hiệu lực của tài khoản.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { Pool } from 'pg';

/** Loại token email. */
export type EmailTokenKind = 'verify' | 'reset';

/** Hạn dùng theo loại (ms). */
export const EMAIL_TOKEN_TTL_MS: Record<EmailTokenKind, number> = {
  verify: 24 * 60 * 60 * 1000,
  reset: 60 * 60 * 1000,
};

/** Băm mã token để lưu (không bao giờ lưu mã thô). */
export function hashEmailToken(token: string): Buffer {
  return createHash('sha256').update(token, 'utf8').digest();
}

/** Sinh mã ngẫu nhiên 32 byte dạng base64url. */
export function newEmailToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Tạo token mới cho tài khoản, vô hiệu các token cùng loại còn hiệu lực.
 * Trả về mã thô (chỉ có ở đây; gửi qua mail rồi quên).
 */
export async function createEmailToken(
  pool: Pool,
  accountId: number,
  kind: EmailTokenKind,
  email: string,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = newEmailToken();
  const expiresAt = new Date(now.getTime() + EMAIL_TOKEN_TTL_MS[kind]);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE email_tokens SET used_at = $1
       WHERE account_id = $2 AND kind = $3 AND used_at IS NULL AND expires_at > $1`,
      [now, accountId, kind],
    );
    await client.query(
      `INSERT INTO email_tokens (account_id, kind, email, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [accountId, kind, email, hashEmailToken(token), expiresAt],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { token, expiresAt };
}

/** Mã đã dùng (so sánh bằng `timingSafeEqual`, không so chuỗi thô). */
export interface EmailTokenRow {
  readonly id: number;
  readonly accountId: number;
  readonly kind: EmailTokenKind;
  readonly email: string;
  readonly expiresAt: Date;
}

/** Tìm token còn hiệu lực và chưa dùng. */
export async function findValidEmailToken(
  pool: Pool,
  kind: EmailTokenKind,
  token: string,
  now: Date = new Date(),
): Promise<EmailTokenRow | undefined> {
  const wanted = hashEmailToken(token);
  const result = await pool.query<{
    id: string;
    account_id: string;
    kind: EmailTokenKind;
    email: string;
    expires_at: Date;
    token_hash: Buffer;
  }>(
    `SELECT id, account_id, kind, email, expires_at, token_hash FROM email_tokens
     WHERE kind = $1 AND used_at IS NULL AND expires_at > $2`,
    [kind, now],
  );
  for (const row of result.rows) {
    const stored = Buffer.isBuffer(row.token_hash) ? row.token_hash : Buffer.from(row.token_hash);
    if (stored.length === wanted.length && timingSafeEqual(stored, wanted)) {
      return {
        id: Number(row.id),
        accountId: Number(row.account_id),
        kind: row.kind,
        email: row.email,
        expiresAt: row.expires_at,
      };
    }
  }
  return undefined;
}

/** Đánh dấu token đã dùng (không xoá để còn vết kiểm tra). */
export async function useEmailToken(pool: Pool, id: number, now: Date = new Date()): Promise<void> {
  await pool.query('UPDATE email_tokens SET used_at = $1 WHERE id = $2 AND used_at IS NULL', [now, id]);
}

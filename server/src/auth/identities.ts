/**
 * Liên kết tài khoản OAuth (`identities`).
 *
 * Mỗi cặp (provider, subject) duy nhất và trỏ tới một tài khoản.
 */

import type { Pool } from 'pg';

/** Nhà cung cấp được hỗ trợ. */
export type OAuthProvider = 'google' | 'github';

export function parseProvider(value: unknown): OAuthProvider | undefined {
  return value === 'google' || value === 'github' ? value : undefined;
}

/** Một liên kết. */
export interface IdentityRow {
  readonly accountId: number;
  readonly provider: OAuthProvider;
  readonly subject: string;
  readonly email: string | null;
  readonly createdAt: Date;
}

/** Tìm theo nhà cung cấp + subject ngoài. */
export async function findIdentity(pool: Pool, provider: OAuthProvider, subject: string): Promise<IdentityRow | undefined> {
  const result = await pool.query<{
    account_id: string;
    provider: OAuthProvider;
    subject: string;
    email: string | null;
    created_at: Date;
  }>(`SELECT account_id, provider, subject, email, created_at FROM identities WHERE provider = $1 AND subject = $2`, [
    provider,
    subject,
  ]);
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    accountId: Number(row.account_id),
    provider: row.provider,
    subject: row.subject,
    email: row.email,
    createdAt: row.created_at,
  };
}

/** Liệt kê liên kết của một tài khoản (mới nhất trước). */
export async function listIdentities(pool: Pool, accountId: number): Promise<IdentityRow[]> {
  const result = await pool.query<{
    account_id: string;
    provider: OAuthProvider;
    subject: string;
    email: string | null;
    created_at: Date;
  }>(`SELECT account_id, provider, subject, email, created_at FROM identities WHERE account_id = $1 ORDER BY created_at DESC`, [
    accountId,
  ]);
  return result.rows.map((row) => ({
    accountId: Number(row.account_id),
    provider: row.provider,
    subject: row.subject,
    email: row.email,
    createdAt: row.created_at,
  }));
}

/** Tạo liên kết. Trả false nếu (provider, subject) đã tồn tại. */
export async function createIdentity(
  pool: Pool,
  input: { accountId: number; provider: OAuthProvider; subject: string; email: string | null },
): Promise<boolean> {
  try {
    await pool.query(`INSERT INTO identities (account_id, provider, subject, email) VALUES ($1, $2, $3, $4)`, [
      input.accountId,
      input.provider,
      input.subject,
      input.email,
    ]);
    return true;
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return false;
    throw error;
  }
}

/** Gỡ một liên kết. Trả true nếu đã xoá. */
export async function removeIdentity(pool: Pool, accountId: number, provider: OAuthProvider): Promise<boolean> {
  const result = await pool.query('DELETE FROM identities WHERE account_id = $1 AND provider = $2', [accountId, provider]);
  return (result.rowCount ?? 0) > 0;
}

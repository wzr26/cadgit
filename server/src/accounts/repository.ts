/**
 * Truy vấn tài khoản và người dùng.
 *
 * `password_hash` **không bao giờ** ra khỏi module này.
 */

import type { Pool, PoolClient } from 'pg';

/** Tài khoản (người dùng hoặc tổ chức). */
export interface AccountRow {
  readonly id: number;
  readonly kind: 'user' | 'org';
  readonly login: string;
  readonly displayName: string | null;
  readonly disabled: boolean;
  readonly isSiteAdmin: boolean;
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly repoLimit: number | null;
}

/** Tài khoản kèm băm mật khẩu (null với tài khoản chỉ đăng nhập bằng OAuth). */
export interface UserRow extends AccountRow {
  readonly passwordHash: string | null;
}

const ACCOUNT_COLUMNS = `
  a.id,
  a.kind,
  a.login::text AS login,
  a.display_name AS "displayName",
  (u.disabled_at IS NOT NULL) AS disabled,
  u.is_site_admin AS "isSiteAdmin",
  u.email AS email,
  (u.email_verified_at IS NOT NULL) AS "emailVerified",
  u.repo_limit AS "repoLimit"
`;

const USER_JOIN = `
  FROM accounts a
  JOIN users u ON u.account_id = a.id
`;

/** Tìm người dùng theo tên đăng nhập (không phân biệt hoa thường). */
export async function findUserByLogin(
  pool: Pool,
  login: string,
): Promise<UserRow | undefined> {
  const result = await pool.query<UserRow>(
    `SELECT ${ACCOUNT_COLUMNS}, u.password_hash AS "passwordHash"
     ${USER_JOIN}
     WHERE a.login = $1`,
    [login],
  );
  return result.rows[0];
}

/** Tìm người dùng theo id. */
export async function findUserById(pool: Pool, id: number): Promise<UserRow | undefined> {
  const result = await pool.query<UserRow>(
    `SELECT ${ACCOUNT_COLUMNS}, u.password_hash AS "passwordHash"
     ${USER_JOIN}
     WHERE a.id = $1`,
    [id],
  );
  return result.rows[0];
}

/** Tìm người dùng theo email (không phân biệt hoa thường; citext). */
export async function findUserByEmail(
  pool: Pool,
  email: string,
): Promise<UserRow | undefined> {
  const result = await pool.query<UserRow>(
    `SELECT ${ACCOUNT_COLUMNS}, u.password_hash AS "passwordHash"
     ${USER_JOIN}
     WHERE u.email = $1`,
    [email],
  );
  return result.rows[0];
}

/** Đặt email liên hệ của tài khoản. */
export async function setUserEmail(pool: Pool, accountId: number, email: string): Promise<void> {
  await pool.query('UPDATE users SET email = $1 WHERE account_id = $2', [email, accountId]);
}

/** Ghi nhận đồng ý điều khoản. */
export async function acceptTerms(pool: Pool, accountId: number, termsVersion: string, now: Date = new Date()): Promise<void> {
  await pool.query('UPDATE users SET terms_version = $1, terms_accepted_at = $2 WHERE account_id = $3', [
    termsVersion,
    now,
    accountId,
  ]);
}

/** Đánh dấu email đã xác thực (giữ nguyên email nếu email null). */
export async function markEmailVerified(pool: Pool, accountId: number, now: Date = new Date()): Promise<void> {
  await pool.query('UPDATE users SET email_verified_at = $1 WHERE account_id = $2', [now, accountId]);
}

/** Đánh dấu email đã xác thực và đặt địa chỉ email. */
export async function verifyUserEmail(pool: Pool, accountId: number, email: string, now: Date = new Date()): Promise<void> {
  await pool.query('UPDATE users SET email = $1, email_verified_at = $2 WHERE account_id = $3', [email, now, accountId]);
}

/** Đổi mật khẩu (băm sẵn). */
export async function setUserPassword(pool: Pool, accountId: number, passwordHash: string): Promise<void> {
  await pool.query('UPDATE users SET password_hash = $1 WHERE account_id = $2', [passwordHash, accountId]);
}

/** Danh sách tài khoản, tìm theo tên đăng nhập hoặc tên hiển thị. */
export async function searchAccounts(
  pool: Pool,
  query: string | undefined,
  limit: number,
): Promise<AccountRow[]> {
  const text = query?.trim() ?? '';
  const result = await pool.query<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS}
     ${USER_JOIN}
     WHERE ($1 = '' OR a.login::text ILIKE '%' || $1 || '%' OR a.display_name ILIKE '%' || $1 || '%')
       AND a.deleted_at IS NULL
     ORDER BY a.login::text
     LIMIT $2`,
    [text, limit],
  );
  return result.rows;
}

/** Tạo người dùng mới. Trả `undefined` nếu `login` đã tồn tại. */
export async function createUser(
  pool: Pool,
  input: {
    readonly login: string;
    readonly displayName?: string | undefined;
    readonly passwordHash: string | null;
    readonly isSiteAdmin: boolean;
  },
): Promise<AccountRow | undefined> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const account = await client.query<{ id: number }>(
      `INSERT INTO accounts (kind, login, display_name) VALUES ('user', $1, $2) RETURNING id`,
      [input.login, input.displayName ?? null],
    );
    const id = account.rows[0]?.id;
    if (id === undefined) throw new Error('khong tao duoc tai khoan');
    await client.query(
      `INSERT INTO users (account_id, password_hash, is_site_admin) VALUES ($1, $2, $3)`,
      [id, input.passwordHash, input.isSiteAdmin],
    );
    await client.query('COMMIT');
    const created = await findUserById(pool, id);
    return created;
  } catch (error) {
    await client.query('ROLLBACK');
    // 23505 = unique_violation: login đã tồn tại.
    if ((error as { code?: string }).code === '23505') return undefined;
    throw error;
  } finally {
    client.release();
  }
}

/** Cập nhật thông tin người dùng. Trả `undefined` nếu không tìm thấy. */
export async function updateUser(
  pool: Pool,
  accountId: number,
  input: {
    readonly displayName?: string | undefined;
    readonly passwordHash?: string | null | undefined;
    readonly disabled?: boolean | undefined;
    readonly isSiteAdmin?: boolean | undefined;
    readonly repoLimit?: number | null | undefined;
  },
): Promise<AccountRow | undefined> {
  const sets: string[] = [];
  const values: unknown[] = [];

  if (input.displayName !== undefined) {
    values.push(input.displayName);
    sets.push(`display_name = $${values.length}`);
  }
  if (input.passwordHash !== undefined) {
    values.push(input.passwordHash);
    sets.push(`password_hash = $${values.length}`);
  }
  if (input.disabled !== undefined) {
    values.push(input.disabled ? new Date() : null);
    sets.push(`disabled_at = $${values.length}`);
  }
  if (input.isSiteAdmin !== undefined) {
    values.push(input.isSiteAdmin);
    sets.push(`is_site_admin = $${values.length}`);
  }
  if (input.repoLimit !== undefined) {
    if (input.repoLimit !== null && (!Number.isInteger(input.repoLimit) || input.repoLimit < 0)) {
      throw new Error('repoLimit phai la so nguyen khong am hoac null');
    }
    values.push(input.repoLimit);
    sets.push(`repo_limit = $${values.length}`);
  }

  if (sets.length === 0) {
    return findUserById(pool, accountId);
  }

  values.push(accountId);
  await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE account_id = $${values.length}`, values);
  return findUserById(pool, accountId);
}

/** Đếm số site admin còn hoạt động. */
export async function countSiteAdmins(pool: Pool): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM users WHERE is_site_admin AND disabled_at IS NULL`,
  );
  return Number(result.rows[0]?.count ?? '0');
}

/** Xoá mọi phiên và access token của một tài khoản (dùng khi khoá tài khoản). */
export async function revokeAllCredentials(db: Pool | PoolClient, accountId: number): Promise<void> {
  await db.query('DELETE FROM sessions WHERE account_id = $1', [accountId]);
  await db.query('DELETE FROM access_tokens WHERE account_id = $1', [accountId]);
}

/** Đếm repo cá nhân (owner là chính tài khoản) của một người dùng. */
export async function countPersonalRepos(pool: Pool, accountId: number): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `SELECT count(*)::text AS count FROM repos WHERE owner_kind = 'user' AND owner_id = $1`,
    [accountId],
  );
  return Number(result.rows[0]?.count ?? '0');
}

/** Tổ chức mà người dùng là Owner duy nhất (xoá tài khoản sẽ bỏ rơi chúng). */
export async function findSoleOwnedOrgs(pool: Pool, accountId: number): Promise<string[]> {
  const result = await pool.query<{ login: string }>(
    `SELECT a.login::text AS login FROM organizations o
     JOIN org_members m ON m.org_id = o.account_id AND m.user_id = $1 AND m.role = 'owner'
     JOIN accounts a ON a.id = o.account_id
     WHERE NOT EXISTS (
       SELECT 1 FROM org_members m2
       WHERE m2.org_id = o.account_id AND m2.role = 'owner' AND m2.user_id <> $1
     )`,
    [accountId],
  );
  return result.rows.map((row) => row.login);
}

/** Rời mọi tổ chức và team (giữ nguyên tổ chức/team cho người khác). */
export async function leaveAllOrgsAndTeams(db: Pool | PoolClient, accountId: number): Promise<void> {
  await db.query('DELETE FROM team_members WHERE user_id = $1', [accountId]);
  await db.query('DELETE FROM org_members WHERE user_id = $1', [accountId]);
}

/**
 * Biến tài khoản thành bia mộ: đổi login thành `deleted-<id>`, xoá tên hiển
 * thị và email, đánh dấu đã xoá. Commit cũ của người này ở repo người khác
 * vẫn trỏ được qua id.
 */
export async function tombstoneAccount(db: Pool | PoolClient, accountId: number): Promise<void> {
  await db.query(
    `UPDATE accounts SET login = 'deleted-' || id::text, display_name = NULL, deleted_at = now() WHERE id = $1`,
    [accountId],
  );
  await db.query('UPDATE users SET email = NULL, disabled_at = now() WHERE account_id = $1', [accountId]);
}

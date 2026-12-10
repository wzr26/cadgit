/**
 * Truy vấn tổ chức và thành viên tổ chức.
 */

import type { Pool } from 'pg';

import { withTransaction } from '../db.js';

/** Vai trò trong tổ chức. */
export type OrgRole = 'owner' | 'member';

/** Quyền mặc định của tổ chức với repo mới. */
export type BasePermission = 'none' | 'read' | 'write' | 'admin';

/** Thông tin một tổ chức. */
export interface OrgRow {
  readonly id: number;
  readonly login: string;
  readonly displayName: string | null;
  readonly description: string | null;
  readonly defaultRepoPermission: BasePermission;
}

/** Vai trò của một người dùng trong tổ chức. */
export async function orgRole(
  pool: Pool,
  orgId: number,
  userId: number,
): Promise<OrgRole | null> {
  const result = await pool.query<{ role: OrgRole }>(
    'SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2',
    [orgId, userId],
  );
  return result.rows[0]?.role ?? null;
}

/** Người dùng có phải Owner của tổ chức không. */
export async function isOrgOwner(pool: Pool, orgId: number, userId: number): Promise<boolean> {
  return (await orgRole(pool, orgId, userId)) === 'owner';
}

/** Tìm tổ chức theo tên đăng nhập. */
export async function findOrg(pool: Pool, login: string): Promise<OrgRow | undefined> {
  const result = await pool.query<{
    id: string;
    login: string;
    display_name: string | null;
    description: string | null;
    default_repo_permission: BasePermission;
  }>(
    `SELECT a.id, a.login::text AS login, a.display_name, o.description, o.default_repo_permission
     FROM accounts a
     JOIN organizations o ON o.account_id = a.id
     WHERE a.login = $1`,
    [login],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    id: Number(row.id),
    login: row.login,
    displayName: row.display_name,
    description: row.description,
    defaultRepoPermission: row.default_repo_permission,
  };
}

/** Tìm tổ chức theo id. */
export async function findOrgById(pool: Pool, id: number): Promise<OrgRow | undefined> {
  const result = await pool.query<{
    id: string;
    login: string;
    display_name: string | null;
    description: string | null;
    default_repo_permission: BasePermission;
  }>(
    `SELECT a.id, a.login::text AS login, a.display_name, o.description, o.default_repo_permission
     FROM accounts a
     JOIN organizations o ON o.account_id = a.id
     WHERE a.id = $1`,
    [id],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    id: Number(row.id),
    login: row.login,
    displayName: row.display_name,
    description: row.description,
    defaultRepoPermission: row.default_repo_permission,
  };
}

/** Danh sách tổ chức mà người dùng là thành viên. */
export async function listOrgsForUser(pool: Pool, userId: number): Promise<OrgRow[]> {
  const result = await pool.query<{
    id: string;
    login: string;
    display_name: string | null;
    description: string | null;
    default_repo_permission: BasePermission;
  }>(
    `SELECT a.id, a.login::text AS login, a.display_name, o.description, o.default_repo_permission
     FROM accounts a
     JOIN organizations o ON o.account_id = a.id
     JOIN org_members m ON m.org_id = a.id
     WHERE m.user_id = $1
     ORDER BY a.login::text`,
    [userId],
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    login: row.login,
    displayName: row.display_name,
    description: row.description,
    defaultRepoPermission: row.default_repo_permission,
  }));
}

/**
 * Tạo tổ chức; người tạo thành Owner.
 *
 * `login` dùng chung không gian tên với tài khoản người dùng (cùng bảng
 * `accounts`) nên trùng tên sẽ vi phạm ràng buộc unique.
 */
export async function createOrg(
  pool: Pool,
  input: {
    readonly login: string;
    readonly description?: string | undefined;
    readonly defaultRepoPermission: BasePermission;
    readonly ownerId: number;
  },
): Promise<OrgRow | undefined> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const account = await client.query<{ id: string }>(
      `INSERT INTO accounts (kind, login, display_name) VALUES ('org', $1, $2) RETURNING id`,
      [input.login, input.login],
    );
    const id = account.rows[0]?.id;
    if (id === undefined) throw new Error('khong tao duoc tai khoan to chuc');
    await client.query(
      `INSERT INTO organizations (account_id, description, default_repo_permission) VALUES ($1, $2, $3)`,
      [id, input.description ?? null, input.defaultRepoPermission],
    );
    await client.query(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [
      id,
      input.ownerId,
    ]);
    await client.query('COMMIT');
    return findOrgById(pool, Number(id));
  } catch (error) {
    await client.query('ROLLBACK');
    if ((error as { code?: string }).code === '23505') return undefined;
    throw error;
  } finally {
    client.release();
  }
}

/** Đổi quyền mặc định của tổ chức. */
export async function updateOrg(
  pool: Pool,
  orgId: number,
  input: {
    readonly defaultRepoPermission?: BasePermission | undefined;
    readonly description?: string | undefined;
  },
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.defaultRepoPermission !== undefined) {
    values.push(input.defaultRepoPermission);
    sets.push(`default_repo_permission = $${values.length}`);
  }
  if (input.description !== undefined) {
    values.push(input.description);
    sets.push(`description = $${values.length}`);
  }
  if (sets.length === 0) return;
  values.push(orgId);
  await pool.query(`UPDATE organizations SET ${sets.join(', ')} WHERE account_id = $${values.length}`, values);
}

/** Xoá tổ chức (kèm thành viên, team — khoá ngoại `ON DELETE CASCADE`). */
export async function deleteOrg(pool: Pool, orgId: number): Promise<void> {
  await pool.query('DELETE FROM accounts WHERE id = $1', [orgId]);
}

/** Thành viên của tổ chức. */
export interface OrgMemberRow {
  readonly userId: number;
  readonly login: string;
  readonly displayName: string | null;
  readonly role: OrgRole;
}

/** Danh sách thành viên tổ chức. */
export async function listOrgMembers(pool: Pool, orgId: number): Promise<OrgMemberRow[]> {
  const result = await pool.query<{
    user_id: string;
    login: string;
    display_name: string | null;
    role: OrgRole;
  }>(
    `SELECT m.user_id, a.login::text AS login, a.display_name, m.role
     FROM org_members m
     JOIN accounts a ON a.id = m.user_id
     WHERE m.org_id = $1
     ORDER BY a.login::text`,
    [orgId],
  );
  return result.rows.map((row) => ({
    userId: Number(row.user_id),
    login: row.login,
    displayName: row.display_name,
    role: row.role,
  }));
}

/**
 * Thêm thành viên hoặc đổi vai trò.
 *
 * Kiểm tra "còn ít nhất một Owner" nằm trong **cùng transaction** với thay đổi
 * và khoá dòng tổ chức, để hai Owner không hạ vai nhau cùng lúc.
 */
export async function setOrgMember(
  pool: Pool,
  orgId: number,
  userId: number,
  role: OrgRole,
): Promise<'ok' | 'last-owner' | 'not-member'> {
  return withTransaction(pool, async (client) => {
    await client.query('SELECT account_id FROM organizations WHERE account_id = $1 FOR UPDATE', [orgId]);

    const current = await client.query<{ role: OrgRole }>(
      'SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2',
      [orgId, userId],
    );
    const previous = current.rows[0]?.role;

    if (role !== 'owner' && previous === 'owner') {
      const owners = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM org_members WHERE org_id = $1 AND role = 'owner'",
        [orgId],
      );
      if (Number(owners.rows[0]?.count ?? '0') <= 1) {
        return 'last-owner';
      }
    }

    if (previous === undefined) {
      await client.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [
        orgId,
        userId,
        role,
      ]);
    } else {
      await client.query('UPDATE org_members SET role = $3 WHERE org_id = $1 AND user_id = $2', [
        orgId,
        userId,
        role,
      ]);
    }
    return 'ok';
  });
}

/**
 * Bỏ thành viên khỏi tổ chức.
 *
 * Bỏ khỏi tổ chức thì cũng rời mọi team của tổ chức đó.
 */
export async function removeOrgMember(
  pool: Pool,
  orgId: number,
  userId: number,
): Promise<'ok' | 'last-owner' | 'not-member'> {
  return withTransaction(pool, async (client) => {
    await client.query('SELECT account_id FROM organizations WHERE account_id = $1 FOR UPDATE', [orgId]);

    const current = await client.query<{ role: OrgRole }>(
      'SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2',
      [orgId, userId],
    );
    const previous = current.rows[0]?.role;
    if (previous === undefined) return 'not-member';

    if (previous === 'owner') {
      const owners = await client.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM org_members WHERE org_id = $1 AND role = 'owner'",
        [orgId],
      );
      if (Number(owners.rows[0]?.count ?? '0') <= 1) {
        return 'last-owner';
      }
    }

    await client.query(
      `DELETE FROM team_members
       WHERE user_id = $1 AND team_id IN (SELECT id FROM teams WHERE org_id = $2)`,
      [userId, orgId],
    );
    await client.query('DELETE FROM org_members WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
    return 'ok';
  });
}

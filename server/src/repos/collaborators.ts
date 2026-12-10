/**
 * Cộng tác viên của repo và quyền của team trên repo.
 */

import type { Pool } from 'pg';

import type { Permission } from '../permissions/levels.js';

/** Một cộng tác viên. */
export interface CollaboratorRow {
  readonly userId: number;
  readonly login: string;
  readonly displayName: string | null;
  readonly permission: Permission;
  readonly outsideCollaborator: boolean;
}

/** Danh sách cộng tác viên. */
export async function listCollaborators(pool: Pool, repoId: number): Promise<CollaboratorRow[]> {
  const result = await pool.query<{
    user_id: string;
    login: string;
    display_name: string | null;
    permission: Permission;
    outside_collaborator: boolean;
  }>(
    `SELECT c.user_id, a.login::text AS login, a.display_name, c.permission, c.outside_collaborator
     FROM repo_collaborators c
     JOIN accounts a ON a.id = c.user_id
     WHERE c.repo_id = $1
     ORDER BY a.login::text`,
    [repoId],
  );
  return result.rows.map((row) => ({
    userId: Number(row.user_id),
    login: row.login,
    displayName: row.display_name,
    permission: row.permission,
    outsideCollaborator: row.outside_collaborator,
  }));
}

/**
 * Thêm hoặc đổi quyền của một cộng tác viên.
 *
 * `outsideCollaborator` = người đó **không** thuộc tổ chức sở hữu repo.
 */
export async function setCollaborator(
  pool: Pool,
  repoId: number,
  userId: number,
  permission: Permission,
  outsideCollaborator: boolean,
): Promise<void> {
  await pool.query(
    `INSERT INTO repo_collaborators (repo_id, user_id, permission, outside_collaborator)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (repo_id, user_id)
     DO UPDATE SET permission = EXCLUDED.permission,
                   outside_collaborator = EXCLUDED.outside_collaborator`,
    [repoId, userId, permission, outsideCollaborator],
  );
}

/** Bỏ cộng tác viên. */
export async function removeCollaborator(pool: Pool, repoId: number, userId: number): Promise<boolean> {
  const result = await pool.query(
    'DELETE FROM repo_collaborators WHERE repo_id = $1 AND user_id = $2',
    [repoId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

/** Quyền của một team trên repo. */
export interface TeamRepoAccess {
  readonly teamId: number;
  readonly slug: string;
  readonly name: string;
  readonly permission: Permission;
}

/** Danh sách team có quyền trên repo. */
export async function listTeamAccess(pool: Pool, repoId: number): Promise<TeamRepoAccess[]> {
  const result = await pool.query<{
    team_id: string;
    slug: string;
    name: string;
    permission: Permission;
  }>(
    `SELECT t.id AS team_id, t.slug::text AS slug, t.name, p.permission
     FROM team_repo_permissions p
     JOIN teams t ON t.id = p.team_id
     WHERE p.repo_id = $1
     ORDER BY t.slug::text`,
    [repoId],
  );
  return result.rows.map((row) => ({
    teamId: Number(row.team_id),
    slug: row.slug,
    name: row.name,
    permission: row.permission,
  }));
}

/**
 * Đặt quyền của một team trên repo.
 *
 * Trả `undefined` nếu team không tồn tại trong tổ chức sở hữu repo.
 */
export async function setTeamAccess(
  pool: Pool,
  repoId: number,
  teamId: number,
  permission: Permission,
): Promise<boolean> {
  const result = await pool.query(
    `INSERT INTO team_repo_permissions (team_id, repo_id, permission)
     SELECT t.id, $2, $3 FROM teams t WHERE t.id = $1
     ON CONFLICT (team_id, repo_id) DO UPDATE SET permission = EXCLUDED.permission`,
    [teamId, repoId, permission],
  );
  return (result.rowCount ?? 0) > 0;
}

/** Bỏ quyền của một team trên repo. */
export async function removeTeamAccess(
  pool: Pool,
  repoId: number,
  teamId: number,
): Promise<boolean> {
  const result = await pool.query(
    'DELETE FROM team_repo_permissions WHERE repo_id = $1 AND team_id = $2',
    [repoId, teamId],
  );
  return (result.rowCount ?? 0) > 0;
}

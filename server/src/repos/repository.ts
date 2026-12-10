/**
 * Truy vấn repo.
 */

import type { Pool, PoolClient } from 'pg';

import type { Georef } from '../read/georef.js';
import { listEffectivePermissions, type EffectivePermission } from '../permissions/effective.js';
import type { Permission } from '../permissions/levels.js';

/** Đơn vị bản vẽ. */
export type Units = 'mm' | 'cm' | 'm' | 'km' | 'in' | 'ft';

/** Một repo. */
export interface RepoRow {
  readonly id: number;
  readonly ownerId: number;
  readonly owner: string;
  readonly ownerKind: 'user' | 'org';
  readonly name: string;
  readonly description: string | null;
  readonly visibility: 'private' | 'public';
  readonly defaultBranch: string;
  readonly units: Units;
  readonly orgId: number | null;
  readonly createdAt: Date;
  /** Vị trí địa lý tùy chọn của bản vẽ (P3-14); null = không có. */
  readonly georef: Georef | null;
  /** Chưa có commit nào: không có ref nhánh (spec/openapi.yaml). */
  readonly empty: boolean;
}

const REPO_SELECT = `
  SELECT r.id, r.owner_id, a.login::text AS owner, r.owner_kind, r.name::text AS name, r.description,
         r.visibility, r.default_branch, r.units, r.org_id, r.created_at, r.georef,
         EXISTS (
           SELECT 1 FROM refs rf
            WHERE rf.repo_id = r.id AND rf.name LIKE 'refs/heads/%'
         ) AS has_branch
    FROM repos r
    JOIN accounts a ON a.id = r.owner_id
`;

function toRepo(row: {
  id: string;
  owner_id: string;
  owner: string;
  owner_kind: 'user' | 'org';
  name: string;
  description: string | null;
  visibility: 'private' | 'public';
  default_branch: string;
  units: Units;
  org_id: string | null;
  created_at: Date;
  georef: Georef | null;
  has_branch: boolean;
}): RepoRow {
  return {
    id: Number(row.id),
    ownerId: Number(row.owner_id),
    owner: row.owner,
    ownerKind: row.owner_kind,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    defaultBranch: row.default_branch,
    units: row.units,
    orgId: row.org_id === null ? null : Number(row.org_id),
    createdAt: row.created_at,
    georef: row.georef,
    empty: !row.has_branch,
  };
}

/** Tìm repo theo `owner/name` (không phân biệt hoa thường). */
export async function findRepoByFullName(
  pool: Pool,
  owner: string,
  name: string,
): Promise<RepoRow | undefined> {
  const result = await pool.query(`${REPO_SELECT} WHERE a.login = $1 AND r.name = $2`, [owner, name]);
  const row = result.rows[0];
  return row === undefined ? undefined : toRepo(row);
}

/** Tìm repo theo id. */
export async function findRepoById(pool: Pool, id: number): Promise<RepoRow | undefined> {
  const result = await pool.query(`${REPO_SELECT} WHERE r.id = $1`, [id]);
  const row = result.rows[0];
  return row === undefined ? undefined : toRepo(row);
}

/**
 * Tạo repo. Trả `undefined` nếu tên đã tồn tại trong owner đó.
 */
export async function createRepo(
  pool: Pool,
  input: {
    readonly ownerId: number;
    readonly ownerKind: 'user' | 'org';
    readonly name: string;
    readonly description?: string | undefined;
    readonly visibility: 'private' | 'public';
    readonly units: Units;
    readonly orgId: number | null;
  },
): Promise<RepoRow | undefined> {
  try {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO repos (owner_id, owner_kind, name, description, visibility, units, org_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        input.ownerId,
        input.ownerKind,
        input.name,
        input.description ?? null,
        input.visibility,
        input.units,
        input.orgId,
      ],
    );
    const id = result.rows[0]?.id;
    if (id === undefined) return undefined;
    return findRepoById(pool, Number(id));
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return undefined;
    throw error;
  }
}

/** Đổi thông tin repo. `units` không đổi được (xem route). */
export async function updateRepo(
  pool: Pool,
  id: number,
  input: {
    readonly name?: string | undefined;
    readonly description?: string | undefined;
    readonly visibility?: 'private' | 'public' | undefined;
    readonly defaultBranch?: string | undefined;
    readonly georef?: Georef | null | undefined;
  },
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (input.name !== undefined) {
    values.push(input.name);
    sets.push(`name = $${values.length}`);
  }
  if (input.description !== undefined) {
    values.push(input.description);
    sets.push(`description = $${values.length}`);
  }
  if (input.visibility !== undefined) {
    values.push(input.visibility);
    sets.push(`visibility = $${values.length}`);
  }
  if (input.defaultBranch !== undefined) {
    values.push(input.defaultBranch);
    sets.push(`default_branch = $${values.length}`);
  }
  if (input.georef !== undefined) {
    values.push(input.georef === null ? null : JSON.stringify(input.georef));
    sets.push(`georef = $${values.length}::jsonb`);
  }
  if (sets.length === 0) return;
  values.push(id);
  await pool.query(`UPDATE repos SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
}

/** Xoá repo. */
export async function deleteRepo(pool: Pool | PoolClient, id: number): Promise<void> {
  await pool.query('DELETE FROM repos WHERE id = $1', [id]);
}

/** Danh sách repo của một tổ chức. */
export async function listOrgRepos(pool: Pool, orgId: number): Promise<RepoRow[]> {
  const result = await pool.query(`${REPO_SELECT} WHERE r.org_id = $1 ORDER BY r.name::text`, [orgId]);
  return result.rows.map(toRepo);
}

/**
 * Danh sách repo mà một team có quyền, kèm mức quyền (cho
 * `GET /orgs/:org/teams/:slug/repos`, đúng hợp đồng `{repo, permission}`).
 */
export async function listTeamRepos(
  pool: Pool,
  teamId: number,
): Promise<Array<{ repo: RepoRow; permission: Permission }>> {
  const result = await pool.query(
    `SELECT r.id, r.owner_id, a.login::text AS owner, r.owner_kind, r.name::text AS name, r.description,
            r.visibility, r.default_branch, r.units, r.org_id, r.created_at, r.georef, p.permission,
            EXISTS (
              SELECT 1 FROM refs rf
               WHERE rf.repo_id = r.id AND rf.name LIKE 'refs/heads/%'
            ) AS has_branch
       FROM repos r
       JOIN accounts a ON a.id = r.owner_id
       JOIN team_repo_permissions p ON p.repo_id = r.id
      WHERE p.team_id = $1 ORDER BY a.login::text, r.name::text`,
    [teamId],
  );
  return result.rows.map((row) => ({
    repo: toRepo(row),
    permission: row.permission as Permission,
  }));
}

/**
 * Danh sách repo mà người gọi đọc được, kèm quyền hiệu lực.
 *
 * Một câu SQL tính quyền cho mọi repo (không N+1).
 */
export async function listReposWithPermission(
  pool: Pool,
  userId: number | null,
  isSiteAdmin: boolean,
): Promise<Array<{ repo: RepoRow; permission: Permission | null }>> {
  const permissions: Map<number, EffectivePermission> = await listEffectivePermissions(
    pool,
    userId,
    isSiteAdmin,
  );
  const result = await pool.query(`${REPO_SELECT} ORDER BY a.login::text, r.name::text`);
  const repos: Array<{ repo: RepoRow; permission: Permission | null }> = [];
  for (const row of result.rows) {
    const repo = toRepo(row);
    const effective = permissions.get(repo.id);
    if (effective?.permission === undefined) continue;
    repos.push({ repo, permission: effective.permission });
  }
  return repos;
}

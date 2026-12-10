/**
 * Truy vấn team và thành viên team.
 */

import type { Pool } from 'pg';

/** Một team. */
export interface TeamRow {
  readonly id: number;
  readonly orgId: number;
  readonly slug: string;
  readonly name: string;
  readonly description: string | null;
  readonly memberCount: number;
  readonly repoCount: number;
}

/**
 * Sinh `slug` từ tên: chữ thường, bỏ dấu tiếng Việt, ký tự không phải
 * chữ/số thành `-`, gộp dấu gạch, bỏ ở hai đầu.
 *
 * `đ` không phân rã được bằng NFD nên cần ánh xạ riêng.
 */
export function slugify(name: string): string {
  const lowered = name.trim().toLowerCase();
  const withoutMarks = lowered.normalize('NFD').replace(/[̀-ͯ]/g, '');
  return withoutMarks
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const TEAM_SELECT = `
  SELECT t.id, t.org_id, t.slug::text AS slug, t.name, t.description,
         (SELECT count(*)::int FROM team_members tm WHERE tm.team_id = t.id) AS member_count,
         (SELECT count(*)::int FROM team_repo_permissions p WHERE p.team_id = t.id) AS repo_count
  FROM teams t
`;

function toTeam(row: {
  id: string;
  org_id: string;
  slug: string;
  name: string;
  description: string | null;
  member_count: number;
  repo_count: number;
}): TeamRow {
  return {
    id: Number(row.id),
    orgId: Number(row.org_id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    memberCount: row.member_count,
    repoCount: row.repo_count,
  };
}

/** Tìm team theo slug trong một tổ chức. */
export async function findTeam(
  pool: Pool,
  orgId: number,
  slug: string,
): Promise<TeamRow | undefined> {
  const result = await pool.query(`${TEAM_SELECT} WHERE t.org_id = $1 AND t.slug = $2`, [
    orgId,
    slug,
  ]);
  const row = result.rows[0];
  return row === undefined ? undefined : toTeam(row);
}

/** Danh sách team của tổ chức. */
export async function listTeams(pool: Pool, orgId: number): Promise<TeamRow[]> {
  const result = await pool.query(`${TEAM_SELECT} WHERE t.org_id = $1 ORDER BY t.slug::text`, [orgId]);
  return result.rows.map(toTeam);
}

/**
 * Tạo team. Trả `undefined` nếu `slug` đã có trong tổ chức.
 */
export async function createTeam(
  pool: Pool,
  input: {
    readonly orgId: number;
    readonly slug: string;
    readonly name: string;
    readonly description?: string | undefined;
  },
): Promise<TeamRow | undefined> {
  try {
    const result = await pool.query<{ id: string }>(
      `INSERT INTO teams (org_id, slug, name, description) VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.orgId, input.slug, input.name, input.description ?? null],
    );
    const id = result.rows[0]?.id;
    if (id === undefined) return undefined;
    return findTeam(pool, input.orgId, input.slug);
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return undefined;
    throw error;
  }
}

/** Đổi tên/mô tả team. `slug` giữ nguyên khi đổi tên. */
export async function updateTeam(
  pool: Pool,
  orgId: number,
  slug: string,
  input: { readonly name?: string | undefined; readonly description?: string | undefined },
): Promise<TeamRow | undefined> {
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
  if (sets.length > 0) {
    values.push(orgId, slug);
    await pool.query(
      `UPDATE teams SET ${sets.join(', ')} WHERE org_id = $${values.length - 1} AND slug = $${values.length}`,
      values,
    );
  }
  return findTeam(pool, orgId, slug);
}

/** Xoá team. */
export async function deleteTeam(pool: Pool, orgId: number, slug: string): Promise<boolean> {
  const result = await pool.query('DELETE FROM teams WHERE org_id = $1 AND slug = $2', [orgId, slug]);
  return (result.rowCount ?? 0) > 0;
}

/** Thành viên của team. */
export interface TeamMemberRow {
  readonly userId: number;
  readonly login: string;
  readonly displayName: string | null;
}

/** Danh sách thành viên team. */
export async function listTeamMembers(pool: Pool, teamId: number): Promise<TeamMemberRow[]> {
  const result = await pool.query<{ user_id: string; login: string; display_name: string | null }>(
    `SELECT tm.user_id, a.login::text AS login, a.display_name
     FROM team_members tm
     JOIN accounts a ON a.id = tm.user_id
     WHERE tm.team_id = $1
     ORDER BY a.login::text`,
    [teamId],
  );
  return result.rows.map((row) => ({
    userId: Number(row.user_id),
    login: row.login,
    displayName: row.display_name,
  }));
}

/** Thêm người vào team. */
export async function addTeamMember(pool: Pool, teamId: number, userId: number): Promise<void> {
  await pool.query(
    'INSERT INTO team_members (team_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [teamId, userId],
  );
}

/** Bỏ người khỏi team. */
export async function removeTeamMember(
  pool: Pool,
  teamId: number,
  userId: number,
): Promise<boolean> {
  const result = await pool.query('DELETE FROM team_members WHERE team_id = $1 AND user_id = $2', [
    teamId,
    userId,
  ]);
  return (result.rowCount ?? 0) > 0;
}

/**
 * Quyền thực tế trên một repo — `docs/plan/plan.md` §6.14.
 *
 * Quyền thực tế là **mức cao nhất** trong sáu nguồn:
 *  1. chủ repo (repo thuộc tài khoản người dùng) → `admin`;
 *  2. Owner của tổ chức sở hữu repo → `admin`; site admin → `admin`;
 *  3. Member của tổ chức sở hữu repo → `default_repo_permission` của tổ chức
 *     (`none` thì không có quyền);
 *  4. mỗi team người đó thuộc có quyền trên repo này → mức của team;
 *  5. cộng tác viên trực tiếp → mức được gán;
 *  6. repo `public` → `read` cho mọi người, kể cả chưa đăng nhập.
 *
 * `sources` là danh sách nguồn **trao đúng mức cao nhất** (để giải thích vì
 * sao người đó có mức đó) — ví dụ `['site-admin']`.
 *
 * Cả hai hàm dùng **một** câu SQL (không N+1): mọi nguồn được `UNION` rồi
 * chọn theo thứ hạng cao nhất bằng window function.
 */

import type { Pool, PoolClient } from 'pg';

import { permissionRank, type Permission } from './levels.js';

/** Kết quả tính quyền. */
export interface EffectivePermission {
  /** Mức cao nhất, `null` nếu không có quyền nào. */
  readonly permission: Permission | null;
  /** Các nguồn trao đúng mức cao nhất — đúng enum của `spec/openapi.yaml`. */
  readonly sources: PermissionSource[];
  /** Chi tiết nguồn (ví dụ `team:<slug>`) — dùng nội bộ, không trả ra API. */
  readonly sourceDetails: string[];
}

/** Tên nguồn quyền — đúng enum của `spec/openapi.yaml` (route `/permission`). */
export const SOURCE_OWNER = 'owner';
export const SOURCE_ORG_OWNER = 'org-owner';
export const SOURCE_SITE_ADMIN = 'site-admin';
export const SOURCE_ORG_BASE = 'org-base';
export const SOURCE_TEAM = 'team';
export const SOURCE_COLLABORATOR = 'collaborator';
export const SOURCE_PUBLIC = 'public';

/** Một nguồn quyền (enum của `spec/openapi.yaml`). */
export type PermissionSource =
  | 'owner'
  | 'org-owner'
  | 'site-admin'
  | 'org-base'
  | 'team'
  | 'collaborator'
  | 'public';

/** Chi tiết nguồn quyền (nội bộ, ví dụ `team:<slug>`) — không trả ra API. */
export function teamSource(slug: string): string {
  return `team:${slug}`;
}

/** Thứ hạng của một mức quyền trong SQL. */
const RANK_CASE = `
  CASE permission
    WHEN 'read' THEN 1
    WHEN 'triage' THEN 2
    WHEN 'write' THEN 3
    WHEN 'maintain' THEN 4
    WHEN 'admin' THEN 5
    ELSE 0
  END
`;

/**
 * Sáu nguồn quyền, `UNION` lại. `site-admin` không lấy từ bảng nào: nó là
 * điều kiện toàn cục, nên middleware sẽ cộng thêm sau.
 */
const SOURCES_SQL = `
  WITH sources AS (
    SELECT r.id AS repo_id, 'admin'::text AS permission, 'owner'::text AS source, NULL::text AS detail
      FROM repos r
     WHERE r.owner_kind = 'user' AND r.owner_id = $1
    UNION ALL
    SELECT r.id, 'admin'::text, 'org-owner'::text, NULL::text
      FROM repos r
      JOIN org_members m ON m.org_id = r.org_id
     WHERE m.user_id = $1 AND m.role = 'owner'
    UNION ALL
    SELECT r.id, o.default_repo_permission, 'org-base'::text, NULL::text
      FROM repos r
      JOIN org_members m ON m.org_id = r.org_id
      JOIN organizations o ON o.account_id = r.org_id
     WHERE m.user_id = $1 AND o.default_repo_permission IN ('read', 'write', 'admin')
    UNION ALL
    SELECT p.repo_id, p.permission, 'team'::text, 'team:' || t.slug::text AS detail
      FROM team_members tm
      JOIN teams t ON t.id = tm.team_id
      JOIN team_repo_permissions p ON p.team_id = t.id
     WHERE tm.user_id = $1
    UNION ALL
    SELECT c.repo_id, c.permission, 'collaborator'::text, NULL::text
      FROM repo_collaborators c
     WHERE c.user_id = $1
    UNION ALL
    SELECT r.id, 'read'::text, 'public'::text, NULL::text
      FROM repos r
     WHERE r.visibility = 'public'
  )
  SELECT s.repo_id, s.permission, s.source, s.detail
    FROM sources s
   WHERE ${RANK_CASE.replace('permission', 's.permission')} =
         (SELECT MAX(${RANK_CASE.replace('permission', 'x.permission')})
            FROM sources x WHERE x.repo_id = s.repo_id)
`;

interface SourceRow {
  readonly repo_id: string;
  readonly permission: Permission;
  readonly source: PermissionSource;
  readonly detail: string | null;
}

/** Gom các dòng nguồn thành quyền hiệu lực theo từng repo. */
function groupByRepo(rows: ReadonlyArray<SourceRow>): Map<number, EffectivePermission> {
  const byRepo = new Map<
    number,
    { permission: Permission; sources: PermissionSource[]; details: string[] }
  >();
  for (const row of rows) {
    const id = Number(row.repo_id);
    const rank = permissionRank(row.permission);
    const current = byRepo.get(id);
    if (current === undefined) {
      byRepo.set(id, {
        permission: row.permission,
        sources: [row.source],
        details: row.detail === null ? [] : [row.detail],
      });
      continue;
    }
    const currentRank = permissionRank(current.permission);
    if (rank > currentRank) {
      byRepo.set(id, {
        permission: row.permission,
        sources: [row.source],
        details: row.detail === null ? [] : [row.detail],
      });
    } else if (rank === currentRank) {
      if (!current.sources.includes(row.source)) current.sources.push(row.source);
      if (row.detail !== null) current.details.push(row.detail);
    }
  }
  const result = new Map<number, EffectivePermission>();
  for (const [id, value] of byRepo) {
    result.set(id, {
      permission: value.permission,
      sources: value.sources,
      sourceDetails: value.details,
    });
  }
  return result;
}

/**
 * Quyền thực tế của một người trên một repo.
 *
 * `userId = null` nghĩa là chưa đăng nhập (chỉ đọc được repo `public`).
 */
export async function effectivePermission(
  pool: Pool | PoolClient,
  userId: number | null,
  repoId: number,
  isSiteAdmin = false,
): Promise<EffectivePermission> {
  if (userId === null) {
    const publicOnly = await pool.query<SourceRow>(
      `SELECT r.id AS repo_id, 'read'::text AS permission, 'public'::text AS source, NULL::text AS detail
       FROM repos r WHERE r.visibility = 'public' AND r.id = $1`,
      [repoId],
    );
    const grouped = groupByRepo(publicOnly.rows);
    return grouped.get(repoId) ?? { permission: null, sources: [], sourceDetails: [] };
  }

  const result = await pool.query<SourceRow>(SOURCES_SQL, [userId]);

  const grouped = groupByRepo(result.rows);
  const effective = grouped.get(repoId) ?? { permission: null, sources: [], sourceDetails: [] };
  if (isSiteAdmin) {
    return { permission: 'admin', sources: [SOURCE_SITE_ADMIN], sourceDetails: [] };
  }
  return effective;
}

/**
 * Quyền thực tế của một người trên **mọi** repo (một câu SQL).
 */
export async function listEffectivePermissions(
  pool: Pool,
  userId: number | null,
  isSiteAdmin = false,
): Promise<Map<number, EffectivePermission>> {
  if (userId === null) {
    const result = await pool.query<SourceRow>(
      `SELECT r.id AS repo_id, 'read'::text AS permission, 'public'::text AS source, NULL::text AS detail
       FROM repos r WHERE r.visibility = 'public'`,
    );
    return groupByRepo(result.rows);
  }

  const result = await pool.query<SourceRow>(SOURCES_SQL, [userId]);
  const grouped = groupByRepo(result.rows);
  if (isSiteAdmin) {
    // Site admin co Admin tren MOI repo (plan §6.14).
    const all = await pool.query<{ id: string }>('SELECT id FROM repos');
    for (const row of all.rows) {
      grouped.set(Number(row.id), { permission: 'admin', sources: [SOURCE_SITE_ADMIN], sourceDetails: [] });
    }
  }
  return grouped;
}

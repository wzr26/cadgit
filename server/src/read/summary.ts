/**
 * Đọc lịch sử commit và tóm tắt commit — dùng chung cho API đọc (P3-08).
 */

import type { Pool } from 'pg';

/** Một commit trong đồ thị. */
export interface CommitRow {
  readonly hash: string;
  readonly tree: string;
  readonly parents: readonly string[];
  readonly generation: number;
}

/** Tham chiếu người dùng (`spec/openapi.yaml` — `UserRef`). */
export interface UserRefOut {
  readonly id: number;
  readonly name: string;
  readonly login: string | null;
}

/** Tóm tắt commit (`spec/openapi.yaml` — `CommitSummary`). */
export interface CommitSummaryOut {
  readonly hash: string;
  readonly parents: string[];
  readonly author: UserRefOut;
  readonly message: string;
  readonly time: string;
  readonly pushedAt?: string;
  readonly pushedBy?: UserRefOut;
  readonly generation?: number;
  readonly changeCount?: number;
  /** Layer bị sửa ngoài quyền sở hữu (P7-05); chỉ là cảnh báo. */
  readonly foreignLayers?: string[];
}

/** Cột của bảng `commits` cùng thông tin người dùng. */
export interface CommitRowOut extends CommitRow {
  readonly author_id: number;
  readonly author_name: string;
  readonly message: string;
  readonly authored_at: Date;
  readonly pushed_at: Date;
  readonly pushed_by: number | null;
  readonly author_login: string | null;
  readonly author_display_name: string | null;
  readonly pusher_login: string | null;
  readonly pusher_display_name: string | null;
  readonly change_count?: number;
}

/**
 * CTE đệ quy lấy mọi tổ tiên (kể cả chính nó) của một danh sách commit.
 *
 * `UNION` (không `UNION ALL`) nên lịch sử có vòng lặp không làm treo truy vấn.
 */
export const ANCESTORS_CTE_LIST = `
  WITH RECURSIVE anc(hash) AS (
    SELECT unnest($2::text[])
    UNION
    SELECT unnest(c.parents)
      FROM anc a
      CROSS JOIN LATERAL (
        SELECT parents FROM commits
         WHERE repo_id = $1 AND hash = a.hash
         LIMIT 1
      ) c
  )
`;

/** Cùng CTE nhưng `$2` là **một** mã băm. */
export const ANCESTORS_CTE_ONE = `
  WITH RECURSIVE anc(hash) AS (
    SELECT $2::text
    UNION
    SELECT unnest(c.parents)
      FROM anc a
      CROSS JOIN LATERAL (
        SELECT parents FROM commits
         WHERE repo_id = $1 AND hash = a.hash
         LIMIT 1
      ) c
  )
`;

/** Lấy mọi tổ tiên (kể cả chính nó) của một danh sách commit — **một** truy vấn. */
export async function loadAncestors(
  pool: Pool,
  repoId: number,
  hashes: readonly string[],
): Promise<Map<string, CommitRow>> {
  const map = new Map<string, CommitRow>();
  if (hashes.length === 0) return map;
  const result = await pool.query<{
    hash: string;
    tree: string;
    parents: string[];
    generation: number;
  }>(
    `${ANCESTORS_CTE_LIST}
     SELECT c.hash, c.tree, c.parents, c.generation
       FROM commits c
      WHERE c.repo_id = $1 AND c.hash IN (SELECT hash FROM anc)`,
    [repoId, [...hashes]],
  );
  for (const row of result.rows) {
    map.set(row.hash, {
      hash: row.hash,
      tree: row.tree,
      parents: row.parents,
      generation: row.generation,
    });
  }
  return map;
}

/** Các cột chọn của một commit kèm thông tin người dùng. */
export const COMMIT_COLUMNS = `
  c.hash, c.tree, c.parents, c.generation,
  c.author_id, c.author_name, c.message, c.authored_at, c.pushed_at, c.pushed_by
`;

/** Cột nối người dùng (dùng ở truy vấn ngoài, sau khi đã có `hist`). */
export const USER_COLUMNS = `
  au.login::text AS author_login,
  au.display_name AS author_display_name,
  pu.login::text AS pusher_login,
  pu.display_name AS pusher_display_name
`;

/** Các nối người dùng. */
export const COMMIT_JOINS = `
  LEFT JOIN accounts au ON au.id = c.author_id
  LEFT JOIN accounts pu ON pu.id = c.pushed_by
`;

/** Đổi một dòng commit sang tóm tắt. */
export function toSummary(row: CommitRowOut): CommitSummaryOut {
  const summary: CommitSummaryOut = {
    hash: row.hash,
    parents: [...row.parents],
    author: {
      id: row.author_id,
      name: row.author_name,
      login: row.author_login,
    },
    message: row.message,
    time: row.authored_at.toISOString(),
    pushedAt: row.pushed_at.toISOString(),
    generation: row.generation,
  };
  if (row.pushed_by !== null) {
    return {
      ...summary,
      pushedBy: {
        id: row.pushed_by,
        name: row.pusher_display_name ?? row.pusher_login ?? '',
        login: row.pusher_login,
      },
    };
  }
  return summary;
}

/** Sắp các commit theo `(generation DESC, hash DESC)` — thứ tự xác định của API đọc. */
export function sortForListing(rows: CommitRowOut[]): CommitRowOut[] {
  return [...rows].sort((a, b) => {
    if (a.generation !== b.generation) return b.generation - a.generation;
    return a.hash < b.hash ? 1 : a.hash > b.hash ? -1 : 0;
  });
}

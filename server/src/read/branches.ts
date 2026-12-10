/**
 * Danh sách nhánh — `GET …/branches` (P3-08).
 *
 * `ahead`/`behind` đếm trên **tập tổ tiên**, không đếm theo đường first-parent.
 */

import type { Pool } from 'pg';

import {
  COMMIT_COLUMNS,
  COMMIT_JOINS,
  USER_COLUMNS,
  toSummary,
  type CommitRowOut,
  type CommitSummaryOut,
} from './summary.js';

/** Một nhánh (`spec/openapi.yaml` — `Branch`). */
export interface BranchOut {
  readonly name: string;
  readonly commit: CommitSummaryOut;
  readonly isDefault: boolean;
  readonly ahead: number;
  readonly behind: number;
}

/** Lấy danh sách nhánh của một repo. */
export async function listBranches(
  pool: Pool,
  repoId: number,
  defaultBranch: string,
): Promise<BranchOut[]> {
  // 1. Cac nhanh va commit dau cua tung nhanh.
  const heads = await pool.query<CommitRowOut>(
    `SELECT ${COMMIT_COLUMNS},
            ${USER_COLUMNS},
            r.name AS ref_name
       FROM refs r
       JOIN commits c ON c.repo_id = r.repo_id AND c.hash = r.commit_hash
       ${COMMIT_JOINS}
      WHERE r.repo_id = $1
      ORDER BY r.name`,
    [repoId],
  );

  if (heads.rows.length === 0) return [];

  // 2. Tap to tien cua TUNG nhanh (mot truy van cho ca lot).
  const ancestors = await pool.query<{ root: string; hash: string }>(
    `WITH RECURSIVE anc(root, hash) AS (
       SELECT r.name, r.commit_hash FROM refs r WHERE r.repo_id = $1
       UNION
       SELECT anc.root, unnest(c.parents)
         FROM commits c
         JOIN anc ON c.hash = anc.hash
        WHERE c.repo_id = $1
     )
     SELECT root, hash FROM anc`,
    [repoId],
  );

  const sets = new Map<string, Set<string>>();
  for (const row of ancestors.rows) {
    const set = sets.get(row.root) ?? new Set<string>();
    set.add(row.hash);
    sets.set(row.root, set);
  }

  const defaultRef = `refs/heads/${defaultBranch}`;
  const defaultSet = sets.get(defaultRef) ?? new Set<string>();

  const branches: BranchOut[] = [];
  for (const row of heads.rows) {
    const refName = (row as unknown as { ref_name: string }).ref_name;
    const own = sets.get(refName) ?? new Set<string>();
    let ahead = 0;
    let behind = 0;
    for (const hash of own) if (!defaultSet.has(hash)) ahead += 1;
    for (const hash of defaultSet) if (!own.has(hash)) behind += 1;

    branches.push({
      name: refName,
      commit: toSummary(row),
      isDefault: refName === defaultRef,
      ahead,
      behind,
    });
  }

  return branches;
}

/**
 * So sánh hai nhánh / hai commit — `GET …/compare/{range}` (P3-08).
 *
 * `mergeBase` dùng hàm của `core-ts` (`spec/protocol.md` §6.7): trong tập tổ
 * tiên chung chọn phần tử có `generation` **lớn nhất**, hòa thì **hash nhỏ nhất
 * theo thứ tự byte**. Không có tổ tiên chung ⇒ `mergeBase = null` và base là
 * snapshot rỗng.
 */

import type { Pool } from 'pg';

import { diffTrees, mergeBase, type Change, type CommitGraph, type LayerChange } from '@cadgit/core';

import { loadTreeObjects, loaderOf } from '../git/treeObjects.js';
import { foreignLayersByCommit } from '../layers/owners.js';

import { resolveRef } from './resolveRef.js';
import {
  COMMIT_COLUMNS,
  COMMIT_JOINS,
  USER_COLUMNS,
  loadAncestors,
  sortForListing,
  toSummary,
  type CommitRowOut,
  type CommitSummaryOut,
} from './summary.js';

/** Kết quả so sánh (`spec/openapi.yaml` — `Compare`). */
export interface CompareOut {
  readonly base: string;
  readonly head: string;
  readonly mergeBase: string | null;
  readonly ahead: number;
  readonly behind: number;
  readonly commits: CommitSummaryOut[];
  readonly changes: Change[];
  readonly layerChanges: LayerChange[];
}

/** So sánh hai vế của một khoảng `base...head`. */
export async function compareRefs(
  pool: Pool,
  repoId: number,
  defaultBranch: string,
  baseRef: string,
  headRef: string,
): Promise<CompareOut> {
  const base = await resolveRef(pool, repoId, baseRef, defaultBranch);
  const head = await resolveRef(pool, repoId, headRef, defaultBranch);

  // 1. To tien cua hai ve (mot truy van cho ca lot).
  const ancestors = await loadAncestors(pool, repoId, [base.commit, head.commit]);
  // Tach: to tien rieng cua base va cua head.
  const baseOnly = await loadAncestors(pool, repoId, [base.commit]);
  const headOnly = await loadAncestors(pool, repoId, [head.commit]);
  const baseAncestors = new Set(baseOnly.keys());
  const headAncestors = new Set(headOnly.keys());

  // 2. Merge base (dung ham cua core-ts).
  const graph: CommitGraph = {
    parents: (hash: string) => [...(ancestors.get(hash)?.parents ?? [])],
  };
  const mergeBaseHash = mergeBase(base.commit, head.commit, graph);

  let ahead = 0;
  let behind = 0;
  for (const hash of headAncestors) if (!baseAncestors.has(hash)) ahead += 1;
  for (const hash of baseAncestors) if (!headAncestors.has(hash)) behind += 1;

  // 3. Cac commit co o head ma base chua co.
  const commitRows = await pool.query<CommitRowOut>(
    `SELECT ${COMMIT_COLUMNS},
            ${USER_COLUMNS},
            (SELECT count(*)::int FROM commit_changes cc
              WHERE cc.repo_id = $1 AND cc.commit_hash = c.hash) AS change_count
       FROM commits c
       ${COMMIT_JOINS}
      WHERE c.repo_id = $1 AND c.hash = ANY($2::text[])
      ORDER BY c.generation DESC, c.hash DESC`,
    [
      repoId,
      [...headAncestors].filter((hash) => !baseAncestors.has(hash)),
    ],
  );
  const flags = await foreignLayersByCommit(pool, repoId, commitRows.rows.map((row) => row.hash));
  const commits = sortForListing(commitRows.rows).map((row) => {
    const summary = toSummary(row);
    return {
      ...summary,
      changeCount: row.change_count ?? 0,
      foreignLayers: flags.get(row.hash) ?? [],
    };
  });

  // 4. Diff tu merge base toi head.
  // Khong co merge base thi base la snapshot rong, nhung cay cua head van can nap.
  const mergeBaseTree =
    mergeBaseHash === null ? null : (ancestors.get(mergeBaseHash)?.tree ?? null);
  const store = await loadTreeObjects(
    pool,
    repoId,
    mergeBaseTree === null ? [head.tree] : [mergeBaseTree, head.tree],
  );
  const diff = diffTrees(mergeBaseTree, head.tree, loaderOf(store));

  return {
    base: base.commit,
    head: head.commit,
    mergeBase: mergeBaseHash,
    ahead,
    behind,
    commits,
    changes: diff.changes,
    layerChanges: diff.layerChanges,
  };
}

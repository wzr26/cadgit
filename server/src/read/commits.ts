/**
 * Lịch sử commit — `GET …/commits` (P3-08).
 *
 * Thứ tự xác định: `(generation DESC, hash DESC)`. Phân trang bằng **con trỏ
 * `before`** (keyset trên đúng cặp đó) — không dùng `pushed_at` vì hai commit
 * có thể trùng giây.
 */

import type { Pool } from 'pg';

import { diffTrees } from '@cadgit/core';

import { ApiError } from '../http/errors.js';
import { loadTreeObjects, loaderOf } from '../git/treeObjects.js';
import { foreignLayersByCommit } from '../layers/owners.js';

import { resolveRef } from './resolveRef.js';
import {
  ANCESTORS_CTE_ONE,
  COMMIT_COLUMNS,
  COMMIT_JOINS,
  USER_COLUMNS,
  sortForListing,
  toSummary,
  type CommitRowOut,
  type CommitSummaryOut,
} from './summary.js';

/** Số trang tối đa. */
export const MAX_LIMIT = 100;
/** Số trang mặc định. */
export const DEFAULT_LIMIT = 30;

/** Tham số lịch sử. */
export interface ListCommitsOptions {
  readonly ref?: string | undefined;
  readonly before?: string | undefined;
  readonly limit: number;
  readonly oid?: string | undefined;
  readonly layer?: string | undefined;
}

/** Kết quả lịch sử. */
export interface ListCommitsResult {
  readonly items: CommitSummaryOut[];
  readonly nextBefore: string | null;
}

/** Lấy lịch sử commit của một ref. */
export async function listCommits(
  pool: Pool,
  repoId: number,
  defaultBranch: string,
  options: ListCommitsOptions,
): Promise<ListCommitsResult> {
  const resolved = await resolveRef(pool, repoId, options.ref, defaultBranch);

  // Con tro `before`: phai thuoc lich su.
  let beforeGeneration: number | null = null;
  if (options.before !== undefined) {
    const cursor = await pool.query<{ generation: number; in_history: boolean }>(
      `WITH RECURSIVE anc(hash) AS (
         SELECT $3::text
         UNION
         SELECT unnest(c.parents)
           FROM commits c
           JOIN anc a ON c.hash = a.hash
          WHERE c.repo_id = $1
       )
       SELECT c.generation, (a.hash IS NOT NULL) AS in_history
         FROM commits c
         LEFT JOIN anc a ON a.hash = c.hash
        WHERE c.repo_id = $1 AND c.hash = $2`,
      [repoId, options.before, resolved.commit],
    );
    const row = cursor.rows[0];
    if (row === undefined) {
      throw new ApiError(422, 'validation_failed', 'Con trỏ `before` không thuộc lịch sử.', {
        fields: [{ path: 'before', message: 'Không thuộc lịch sử của ref.' }],
      });
    }
    if (!row.in_history) {
      throw new ApiError(422, 'validation_failed', 'Con trỏ `before` không thuộc lịch sử.', {
        fields: [{ path: 'before', message: 'Không thuộc lịch sử của ref.' }],
      });
    }
    beforeGeneration = row.generation;
  }

  // Lay limit + 1 dong de biet co trang sau hay khong.
  const limit = Math.min(options.limit, MAX_LIMIT);
  const result = await pool.query<CommitRowOut>(
    `${ANCESTORS_CTE_ONE},
     hist AS (
       SELECT ${COMMIT_COLUMNS.replace(/c\./g, 'c.')}
         FROM commits c
         JOIN anc a ON a.hash = c.hash
        WHERE c.repo_id = $1
          AND ($3::int IS NULL OR (c.generation, c.hash) < ($3::int, $4::text))
          AND ($5::text IS NULL OR EXISTS (
                SELECT 1 FROM commit_changes cc
                 WHERE cc.repo_id = $1 AND cc.commit_hash = c.hash AND cc.oid = $5))
          AND ($6::text IS NULL OR EXISTS (
                SELECT 1 FROM commit_layer_changes cl
                 WHERE cl.repo_id = $1 AND cl.commit_hash = c.hash AND cl.layer = $6))
     )
     SELECT ${COMMIT_COLUMNS},
            ${USER_COLUMNS},
            (SELECT count(*)::int FROM commit_changes cc
              WHERE cc.repo_id = $1 AND cc.commit_hash = c.hash) AS change_count
       FROM hist c
       ${COMMIT_JOINS}
      ORDER BY c.generation DESC, c.hash DESC
      LIMIT $7`,
    [
      repoId,
      resolved.commit,
      beforeGeneration,
      options.before ?? null,
      options.oid ?? null,
      options.layer ?? null,
      limit + 1,
    ],
  );

  const rows = sortForListing(result.rows);
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const flags = await foreignLayersByCommit(pool, repoId, page.map((row) => row.hash));
  const items = page.map((row) => {
    const summary = toSummary(row);
    return {
      ...summary,
      changeCount: row.change_count ?? 0,
      foreignLayers: flags.get(row.hash) ?? [],
    };
  });
  const last = page[page.length - 1];

  return {
    items,
    nextBefore: hasMore && last !== undefined ? last.hash : null,
  };
}

/** Chi tiết commit (`spec/openapi.yaml` — `CommitDetail`). */
export interface CommitDetailOut extends CommitSummaryOut {
  readonly tree: string;
  readonly changes: unknown[];
  readonly layerChanges: unknown[];
  readonly isMerge: boolean;
}

/**
 * Chi tiết một commit.
 *
 * `changes` và `layerChanges` tính trực tiếp bằng `core-ts` giữa cây cha thứ
 * nhất và cây commit (commit gốc: cha là `null`, mọi object là `add`).
 */
export async function getCommitDetail(
  pool: Pool,
  repoId: number,
  hash: string,
): Promise<CommitDetailOut> {
  const result = await pool.query<CommitRowOut>(
    `SELECT ${COMMIT_COLUMNS},
            ${USER_COLUMNS},
            (SELECT count(*)::int FROM commit_changes cc
              WHERE cc.repo_id = $1 AND cc.commit_hash = c.hash) AS change_count
       FROM commits c
       ${COMMIT_JOINS}
      WHERE c.repo_id = $1 AND c.hash = $2`,
    [repoId, hash],
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new ApiError(404, 'not_found', 'Không tìm thấy commit.', { hash });
  }

  // Cay cha thu nhat.
  const firstParent = row.parents[0];
  let parentTree: string | null = null;
  if (firstParent !== undefined) {
    const parent = await pool.query<{ tree: string }>(
      'SELECT tree FROM commits WHERE repo_id = $1 AND hash = $2',
      [repoId, firstParent],
    );
    parentTree = parent.rows[0]?.tree ?? null;
  }

  const store = await loadTreeObjects(
    pool,
    repoId,
    parentTree === null ? [row.tree] : [parentTree, row.tree],
  );
  const diff = diffTrees(parentTree, row.tree, loaderOf(store));

  // Kieu entity: lay tu dong da ghi luc ninh (theo oid).
  const types = await pool.query<{ oid: string; type: string | null }>(
    'SELECT oid, type FROM commit_changes WHERE repo_id = $1 AND commit_hash = $2',
    [repoId, hash],
  );
  const typeOf = new Map(types.rows.map((item) => [item.oid, item.type]));

  const changes = diff.changes.map((change) => ({
    oid: change.oid,
    change: change.change,
    oldLayer: change.oldLayer,
    newLayer: change.newLayer,
    oldBlob: change.oldBlob,
    newBlob: change.newBlob,
    type: typeOf.get(change.oid) ?? null,
  }));

  return {
    ...toSummary(row),
    changeCount: row.change_count ?? 0,
    foreignLayers: (await foreignLayersByCommit(pool, repoId, [hash])).get(hash) ?? [],
    tree: row.tree,
    changes,
    layerChanges: diff.layerChanges as unknown[],
    isMerge: row.parents.length > 1,
  };
}

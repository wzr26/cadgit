/**
 * Lịch sử của một object (blame) — `GET …/objects/{oid}/history` (P3-08).
 *
 * Các lần object này đổi trong tổ tiên của `ref`, **mới nhất trước**.
 */

import type { Pool } from 'pg';

import { foreignLayersByCommit } from '../layers/owners.js';

import { resolveRef } from './resolveRef.js';
import {
  ANCESTORS_CTE_ONE,
  COMMIT_COLUMNS,
  COMMIT_JOINS,
  USER_COLUMNS,
  toSummary,
  type CommitRowOut,
  type CommitSummaryOut,
} from './summary.js';

/** Một dòng lịch sử object (`spec/openapi.yaml` — `ObjectHistoryEntry`). */
export interface ObjectHistoryEntryOut {
  readonly commit: CommitSummaryOut;
  readonly change: 'add' | 'delete' | 'modify' | 'move';
  readonly layer: string | null;
  readonly blob: string | null;
  readonly type: string | null;
}

/** Lấy lịch sử của một object trong tổ tiên của `ref`. */
export async function objectHistory(
  pool: Pool,
  repoId: number,
  defaultBranch: string,
  oid: string,
  ref: string | undefined,
): Promise<ObjectHistoryEntryOut[]> {
  const resolved = await resolveRef(pool, repoId, ref, defaultBranch);

  const rows = await pool.query<{
    commit_hash: string;
    change: 'add' | 'delete' | 'modify' | 'move';
    old_layer: string | null;
    new_layer: string | null;
    old_blob: string | null;
    new_blob: string | null;
    type: string | null;
    generation: number;
  }>(
    `${ANCESTORS_CTE_ONE}
     SELECT cc.commit_hash, cc.change, cc.old_layer, cc.new_layer,
            cc.old_blob, cc.new_blob, cc.type, c.generation
       FROM commit_changes cc
       JOIN commits c ON c.repo_id = cc.repo_id AND c.hash = cc.commit_hash
       JOIN anc a ON a.hash = cc.commit_hash
      WHERE cc.repo_id = $1 AND cc.oid = $3`,
    [repoId, resolved.commit, oid],
  );

  if (rows.rows.length === 0) return [];

  const summaries = await pool.query<CommitRowOut>(
    `SELECT ${COMMIT_COLUMNS},
            ${USER_COLUMNS}
       FROM commits c
       ${COMMIT_JOINS}
      WHERE c.repo_id = $1 AND c.hash = ANY($2::text[])`,
    [repoId, [...new Set(rows.rows.map((row) => row.commit_hash))]],
  );
  const byHash = new Map(summaries.rows.map((row) => [row.hash, row]));

  // Moi nhat truoc: (generation DESC, hash DESC).
  const sorted = [...rows.rows].sort((a, b) => {
    if (a.generation !== b.generation) return b.generation - a.generation;
    if (a.commit_hash === b.commit_hash) return 0;
    return a.commit_hash < b.commit_hash ? 1 : -1;
  });

  const flags = await foreignLayersByCommit(pool, repoId, [...byHash.keys()]);
  const entries: ObjectHistoryEntryOut[] = [];
  for (const row of sorted) {
    const commitRow = byHash.get(row.commit_hash);
    if (commitRow === undefined) continue;
    entries.push({
      commit: { ...toSummary(commitRow), foreignLayers: flags.get(row.commit_hash) ?? [] },
      change: row.change,
      layer: row.new_layer ?? row.old_layer,
      blob: row.new_blob ?? row.old_blob,
      type: row.type,
    });
  }
  return entries;
}

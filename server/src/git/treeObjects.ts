/**
 * Nạp object của một cây (root → layer tree → bucket → blob) theo từng cấp.
 *
 * Dùng chung cho `fetch` (P3-07) và API đọc (P3-08). Số truy vấn **không phụ
 * thuộc số cây**: mỗi cấp một truy vấn gộp cho toàn bộ lô.
 */

import type { Pool } from 'pg';

import type { ObjectLoader } from '@cadgit/core';

/** Một object trong kho. */
export interface ObjectRow {
  readonly hash: string;
  readonly kind: string;
  readonly body: string;
}

/** Các trường tham chiếu trong thân của một object cây. */
export function referencesOf(body: string): string[] {
  const value = JSON.parse(body) as {
    layers?: Array<[string, string]>;
    buckets?: Array<[string, string]>;
    objects?: Array<[string, string]>;
  };
  const refs: string[] = [];
  for (const entry of value.layers ?? []) if (entry[1] !== undefined) refs.push(entry[1]);
  for (const entry of value.buckets ?? []) if (entry[1] !== undefined) refs.push(entry[1]);
  for (const entry of value.objects ?? []) if (entry[1] !== undefined) refs.push(entry[1]);
  return refs;
}

/**
 * Nạp **mọi** object đi tới được từ một danh sách cây gốc.
 *
 * Bốn truy vấn gộp cho toàn bộ lô: root → layer tree → bucket → blob.
 */
export async function loadTreeObjects(
  pool: Pool,
  repoId: number,
  roots: readonly string[],
): Promise<Map<string, ObjectRow>> {
  const store = new Map<string, ObjectRow>();

  const loadLevel = async (hashes: readonly string[]): Promise<ObjectRow[]> => {
    const unique = [...new Set(hashes)];
    if (unique.length === 0) return [];
    const result = await pool.query<ObjectRow>(
      'SELECT hash, kind, body FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
      [repoId, unique],
    );
    for (const row of result.rows) store.set(row.hash, row);
    return result.rows;
  };

  const rootRows = await loadLevel(roots);
  const layerRows = await loadLevel(rootRows.flatMap((row) => referencesOf(row.body)));
  const bucketRows = await loadLevel(layerRows.flatMap((row) => referencesOf(row.body)));
  await loadLevel(bucketRows.flatMap((row) => referencesOf(row.body)));

  return store;
}

/** Hàm nạp **đồng bộ** cho `core-ts` từ một kho đã nạp trong bộ nhớ. */
export function loaderOf(store: ReadonlyMap<string, ObjectRow>): ObjectLoader {
  return (hash: string) => {
    const row = store.get(hash);
    if (row === undefined) return undefined;
    return { kind: row.kind as 'blob' | 'tree' | 'commit', body: row.body };
  };
}

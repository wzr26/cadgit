/**
 * Kho object: `has` và ghi object.
 *
 * Tham chiếu của một object phải tồn tại **trong DB hoặc đã xuất hiện trước đó
 * trong cùng lô** (`spec/protocol.md` §3 bước 5).
 */

import type { ObjectKind } from '@cadgit/core';
import type { Pool, PoolClient } from 'pg';

import { badObject, bodySize, type WireObject } from './validate.js';

/** Một tham chiếu: mã băm và loại object được mong đợi. */
export interface Reference {
  readonly hash: string;
  readonly kind: 'blob' | 'tree' | 'commit';
  /** Đường dẫn trong thân, để báo lỗi. */
  readonly path: string;
}

/** Lấy các tham chiếu của một object theo loại. */
export function referencesOf(object: WireObject): Reference[] {
  if (object.kind === 'blob') return [];

  const value = object.body === '' ? {} : (JSON.parse(object.body) as Record<string, unknown>);

  if (object.kind === 'commit') {
    const refs: Reference[] = [];
    const tree = value.tree;
    if (typeof tree === 'string') refs.push({ hash: tree, kind: 'tree', path: 'tree' });
    const parents = value.parents;
    if (Array.isArray(parents)) {
      parents.forEach((parent, index) => {
        if (typeof parent === 'string') {
          refs.push({ hash: parent, kind: 'commit', path: `parents[${index}]` });
        }
      });
    }
    return refs;
  }

  // Cây: root -> layer tree, layer -> bucket, bucket -> blob.
  const t = value.t;
  if (t === 'root') {
    const layers = value.layers;
    if (!Array.isArray(layers)) return [];
    return layers
      .filter((entry): entry is [string, string] => Array.isArray(entry) && entry.length === 2)
      .map((entry, index) => ({ hash: entry[1], kind: 'tree' as const, path: `layers[${index}][1]` }));
  }
  if (t === 'layer') {
    const buckets = value.buckets;
    if (!Array.isArray(buckets)) return [];
    return buckets
      .filter((entry): entry is [string, string] => Array.isArray(entry) && entry.length === 2)
      .map((entry, index) => ({ hash: entry[1], kind: 'tree' as const, path: `buckets[${index}][1]` }));
  }
  // bucket
  const objects = value.objects;
  if (!Array.isArray(objects)) return [];
  return objects
    .filter((entry): entry is [string, string] => Array.isArray(entry) && entry.length === 2)
    .map((entry, index) => ({ hash: entry[1], kind: 'blob' as const, path: `objects[${index}][1]` }));
}

/** Danh sách mã băm còn thiếu trong kho. */
export async function missingHashes(
  client: Pool | PoolClient,
  repoId: number,
  hashes: readonly string[],
): Promise<string[]> {
  if (hashes.length === 0) return [];
  const result = await client.query<{ hash: string }>(
    'SELECT hash FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
    [repoId, [...hashes]],
  );
  const present = new Set(result.rows.map((row) => row.hash));
  return hashes.filter((hash) => !present.has(hash));
}

/** Loại object đã có trong kho. */
export async function existingHashes(
  client: Pool | PoolClient,
  repoId: number,
  hashes: readonly string[],
): Promise<Set<string>> {
  if (hashes.length === 0) return new Set();
  const result = await client.query<{ hash: string }>(
    'SELECT hash FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
    [repoId, [...hashes]],
  );
  return new Set(result.rows.map((row) => row.hash));
}

/**
 * Loại của nhiều object trong **một** truy vấn (P4-04b). Dùng để nạp trước
 * `known` cho `checkReferences`, tránh một query cho mỗi tham chiếu (bucket
 * của bản vẽ lớn tham chiếu hàng nghìn blob).
 */
export async function objectKinds(
  client: Pool | PoolClient,
  repoId: number,
  hashes: readonly string[],
): Promise<Map<string, ObjectKind>> {
  const kinds = new Map<string, ObjectKind>();
  const list = [...new Set(hashes)];
  const chunk = 10000;
  for (let start = 0; start < list.length; start += chunk) {
    const result = await client.query<{ hash: string; kind: ObjectKind }>(
      'SELECT hash, kind FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
      [repoId, list.slice(start, start + chunk)],
    );
    for (const row of result.rows) kinds.set(row.hash, row.kind);
  }
  return kinds;
}

/** Ghi một object vào kho (bỏ qua nếu đã có). */
export async function storeObject(
  client: Pool | PoolClient,
  repoId: number,
  object: WireObject,
): Promise<boolean> {
  const result = await client.query(
    `INSERT INTO objects (repo_id, hash, kind, body, size) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (repo_id, hash) DO NOTHING`,
    [repoId, object.hash, object.kind, object.body, bodySize(object.body)],
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * Ghi nhiều blob trong ít lệnh SQL (P4-04a).
 *
 * Push lần đầu bản vẽ lớn gửi hàng chục nghìn blob; ghi từng dòng làm một
 * query/dòng nên phí chủ yếu là round-trip, không phải dữ liệu. Blob không có
 * tham chiếu nên gộp được an toàn; cây/commit vẫn ghi riêng để giữ đúng thứ tự
 * kiểm tham chiếu. Trả số dòng thực sự thêm và số đã có.
 */
export async function storeBlobs(
  client: Pool | PoolClient,
  repoId: number,
  objects: readonly WireObject[],
): Promise<{ accepted: number; existing: number }> {
  const chunk = 1000;
  let accepted = 0;
  for (let start = 0; start < objects.length; start += chunk) {
    const slice = objects.slice(start, start + chunk);
    const hashes = slice.map((object) => object.hash);
    const bodies = slice.map((object) => object.body);
    const sizes = slice.map((object) => bodySize(object.body));
    const result = await client.query(
      `INSERT INTO objects (repo_id, hash, kind, body, size)
       SELECT $1, t.hash, 'blob', t.body, t.size
         FROM unnest($2::text[], $3::text[], $4::integer[]) AS t(hash, body, size)
       ON CONFLICT (repo_id, hash) DO NOTHING
       RETURNING hash`,
      [repoId, hashes, bodies, sizes],
    );
    accepted += result.rowCount ?? 0;
  }
  return { accepted, existing: objects.length - accepted };
}

/** Đọc thân của một object trong kho. */
export async function readObjectBody(
  client: Pool | PoolClient,
  repoId: number,
  hash: string,
): Promise<string | undefined> {
  const result = await client.query<{ body: string }>(
    'SELECT body FROM objects WHERE repo_id = $1 AND hash = $2',
    [repoId, hash],
  );
  return result.rows[0]?.body;
}

/** Kiểm tra mọi tham chiếu của một object đã tồn tại và đúng loại. */
export async function checkReferences(
  client: Pool | PoolClient,
  repoId: number,
  object: WireObject,
  known: ReadonlyMap<string, ObjectKind>,
): Promise<void> {
  for (const reference of referencesOf(object)) {
    let kind = known.get(reference.hash);
    if (kind === undefined) {
      // Tham chieu co the da co trong kho (client gui lai object da ton tai).
      const result = await client.query<{ kind: ObjectKind }>(
        'SELECT kind FROM objects WHERE repo_id = $1 AND hash = $2',
        [repoId, reference.hash],
      );
      kind = result.rows[0]?.kind;
    }
    if (kind === undefined) {
      throw badObject('missing_reference', 'Tham chiếu chưa có trong kho.', {
        hash: reference.hash,
        path: reference.path,
      });
    }
    if (kind !== reference.kind) {
      throw badObject('bad_reference_kind', 'Tham chiếu sai loại object.', {
        hash: reference.hash,
        path: reference.path,
        expected: reference.kind,
        actual: kind,
      });
    }
  }
}

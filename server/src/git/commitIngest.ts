/**
 * Nạp commit: tính `generation`, kiểm tra tác giả và **bất biến của cây**, ghi
 * `commits`, `commit_changes`, `commit_layer_changes`.
 *
 * Dùng lại `core-ts` để dựng snapshot, kiểm bất biến và diff (`AGENTS.md` mục 8).
 */

import { buildTree, checkInvariantsIncremental, diffSnapshots, flatten, validateTree } from '@cadgit/core';
import type { Pool, PoolClient } from 'pg';

import { writeLayerFlags } from '../layers/owners.js';

import { badObject, toApiError, type WireObject } from './validate.js';

/** Một commit đã đọc. */
export interface CommitBody {
  readonly author: { readonly id: number; readonly name: string };
  readonly message: string;
  readonly parents: readonly string[];
  readonly time: string;
  readonly tree: string;
  readonly v: number;
}

/** Đọc thân commit (đã được `core-ts` kiểm nghiêm ngặt trước đó). */
export function readCommit(object: WireObject): CommitBody {
  return JSON.parse(object.body) as CommitBody;
}

/** Hàm nạp object cho `core-ts` (đồng bộ). */
export type Loader = (hash: string) => { kind: 'blob' | 'tree' | 'commit'; body: string } | undefined;

/** Dựng snapshot từ một root, dùng hàm nạp cho trước. */
export function snapshotOf(root: string, load: Loader): ReturnType<typeof flatten> {
  return flatten(root, load);
}

/** Tính `generation` của một commit từ các cha trong DB. */
export async function computeGeneration(
  client: Pool | PoolClient,
  repoId: number,
  parents: readonly string[],
): Promise<number> {
  if (parents.length === 0) return 0;
  const result = await client.query<{ generation: number }>(
    'SELECT generation FROM commits WHERE repo_id = $1 AND hash = ANY($2::text[])',
    [repoId, [...parents]],
  );
  let max = -1;
  for (const row of result.rows) {
    if (row.generation > max) max = row.generation;
  }
  return max + 1;
}

/**
 * Nạp mọi object cây (root, layer tree, bucket, và blob nếu `includeBlobs`)
 * vào bộ nhớ để dùng hàm nạp **đồng bộ** của `core-ts`.
 *
 * P4-04b: nạp theo từng tầng bằng một truy vấn `= ANY(...)` mỗi tầng. Bản cũ
 * nạp từng hash một — push lần đầu 24.000 object thành ~24.000 round-trip chỉ
 * để kiểm bất biến.
 */
export async function loadTreeClosure(
  client: PoolClient,
  repoId: number,
  roots: readonly string[],
  includeBlobs: boolean,
): Promise<Map<string, { kind: 'blob' | 'tree' | 'commit'; body: string }>> {
  const store = new Map<string, { kind: 'blob' | 'tree' | 'commit'; body: string }>();
  const loadLevel = async (hashes: readonly string[]): Promise<void> => {
    const wanted = new Set<string>();
    for (const hash of hashes) {
      if (!store.has(hash)) wanted.add(hash);
    }
    if (wanted.size === 0) return;
    const list = [...wanted];
    const chunk = 5000;
    for (let start = 0; start < list.length; start += chunk) {
      const result = await client.query<{ hash: string; kind: 'blob' | 'tree' | 'commit'; body: string }>(
        'SELECT hash, kind, body FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
        [repoId, list.slice(start, start + chunk)],
      );
      for (const row of result.rows) store.set(row.hash, { kind: row.kind, body: row.body });
    }
  };

  const layers: string[] = [];
  await loadLevel(roots);
  for (const root of roots) {
    const rootBody = store.get(root)?.body;
    if (rootBody === undefined) continue;
    const rootValue = JSON.parse(rootBody) as { layers?: Array<[string, string]> };
    for (const entry of rootValue.layers ?? []) {
      const layerHash = entry[1];
      if (layerHash !== undefined) layers.push(layerHash);
    }
  }

  const buckets: string[] = [];
  await loadLevel(layers);
  for (const layerHash of layers) {
    const layerBody = store.get(layerHash)?.body;
    if (layerBody === undefined) continue;
    const layerValue = JSON.parse(layerBody) as { buckets?: Array<[string, string]> };
    for (const bucket of layerValue.buckets ?? []) {
      const bucketHash = bucket[1];
      if (bucketHash !== undefined) buckets.push(bucketHash);
    }
  }

  const blobs: string[] = [];
  await loadLevel(buckets);
  for (const bucketHash of buckets) {
    const bucketBody = store.get(bucketHash)?.body;
    if (bucketBody === undefined) continue;
    const bucketValue = JSON.parse(bucketBody) as { objects?: Array<[string, string]> };
    for (const entry of bucketValue.objects ?? []) {
      const blobHash = entry[1];
      if (blobHash !== undefined) blobs.push(blobHash);
    }
  }

  if (includeBlobs) await loadLevel(blobs);
  return store;
}

/** Như `loadTreeClosure` nhưng luôn nạp cả blob (dùng khi kiểm bất biến). */
export async function loadTreeObjects(
  client: PoolClient,
  repoId: number,
  roots: readonly string[],
): Promise<Map<string, { kind: 'blob' | 'tree' | 'commit'; body: string }>> {
  return loadTreeClosure(client, repoId, roots, true);
}

/**
 * Kiểm tra **toàn bộ** bất biến của cây (`spec/format.md` §7.4).
 *
 * Commit gốc: quét toàn bộ. Commit có cha: kiểm tăng dần so với cây của cha thứ
 * nhất (`spec/protocol.md` §3 bước 6c).
 */
export async function assertTreeInvariants(
  client: PoolClient,
  repoId: number,
  parentRoot: string | null,
  root: string,
): Promise<void> {
  const roots = parentRoot === null ? [root] : [parentRoot, root];
  const store = await loadTreeObjects(client, repoId, roots);
  const load: Loader = (hash) => store.get(hash);

  try {
    if (parentRoot === null) {
      validateTree(root, load);
    } else {
      checkInvariantsIncremental(parentRoot, root, load);
    }
  } catch (error) {
    throw toApiError(error);
  }
}

/** Kiểu entity của nhiều blob trong một truy vấn (P4-04b). */
async function entityTypes(
  client: PoolClient,
  repoId: number,
  hashes: readonly string[],
): Promise<Map<string, string | null>> {
  const types = new Map<string, string | null>();
  const list = [...new Set(hashes)];
  const chunk = 5000;
  for (let start = 0; start < list.length; start += chunk) {
    const result = await client.query<{ hash: string; body: string }>(
      'SELECT hash, body FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
      [repoId, list.slice(start, start + chunk)],
    );
    for (const row of result.rows) {
      try {
        const value = JSON.parse(row.body) as { type?: unknown };
        types.set(row.hash, typeof value.type === 'string' ? value.type : null);
      } catch {
        types.set(row.hash, null);
      }
    }
  }
  return types;
}

/** Ghi `commit_changes` và `commit_layer_changes`. */
export async function writeChanges(
  client: PoolClient,
  repoId: number,
  commitHash: string,
  from: ReturnType<typeof flatten>,
  to: ReturnType<typeof flatten>,
  authorId: number,
): Promise<void> {
  const diff = diffSnapshots(from, to);

  // P4-04b: doc kieu entity cua moi blob trong MOT truy van roi ghi
  // commit_changes theo lo. Ban cu la 2 query/change (24.000 change ~ 48.000
  // round-trip).
  const blobHashes: string[] = [];
  for (const change of diff.changes) {
    const blobHash = change.newBlob ?? change.oldBlob ?? null;
    if (blobHash !== null) blobHashes.push(blobHash);
  }
  const types = await entityTypes(client, repoId, blobHashes);

  const oids: string[] = [];
  const changes: string[] = [];
  const oldLayers: (string | null)[] = [];
  const newLayers: (string | null)[] = [];
  const oldBlobs: (string | null)[] = [];
  const newBlobs: (string | null)[] = [];
  const changeTypes: (string | null)[] = [];
  for (const change of diff.changes) {
    const blobHash = change.newBlob ?? change.oldBlob ?? null;
    oids.push(change.oid);
    changes.push(change.change);
    oldLayers.push(change.oldLayer);
    newLayers.push(change.newLayer);
    oldBlobs.push(change.oldBlob);
    newBlobs.push(change.newBlob);
    changeTypes.push(blobHash === null ? null : (types.get(blobHash) ?? null));
  }

  const chunk = 1000;
  for (let start = 0; start < oids.length; start += chunk) {
    const end = start + chunk;
    await client.query(
      `INSERT INTO commit_changes (repo_id, commit_hash, oid, change, old_layer, new_layer, old_blob, new_blob, type)
       SELECT $1, $2, t.oid, t.change, t.old_layer, t.new_layer, t.old_blob, t.new_blob, t.type
         FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[])
              AS t(oid, change, old_layer, new_layer, old_blob, new_blob, type)
       ON CONFLICT (repo_id, commit_hash, oid) DO NOTHING`,
      [
        repoId,
        commitHash,
        oids.slice(start, end),
        changes.slice(start, end),
        oldLayers.slice(start, end),
        newLayers.slice(start, end),
        oldBlobs.slice(start, end),
        newBlobs.slice(start, end),
        changeTypes.slice(start, end),
      ],
    );
  }

  for (const change of diff.layerChanges) {
    await client.query(
      `INSERT INTO commit_layer_changes (repo_id, commit_hash, layer, change, old_props, new_props)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (repo_id, commit_hash, layer) DO NOTHING`,
      [
        repoId,
        commitHash,
        change.layer,
        change.change,
        change.old === null ? null : JSON.stringify(change.old.props),
        JSON.stringify(change.new.props),
      ],
    );
  }

  // P7-05: co "sua layer cua doi khac" (chi canh bao, khong chan).
  await writeLayerFlags(client, repoId, commitHash, authorId, diff);
}

/** Dựng cây từ một snapshot (dùng khi cần cây gốc của commit). */
export function treeOf(snapshot: ReturnType<typeof flatten>): string {
  return buildTree(snapshot).root;
}

/** Lỗi khi tham chiếu của object không hợp lệ (giữ nguyên cho route). */
export function referenceError(message: string, details: Record<string, unknown> = {}): Error {
  return badObject('missing_reference', message, details);
}

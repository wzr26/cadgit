/**
 * Tính phản gửi cho `POST …/git/fetch` — `spec/protocol.md` §5.
 *
 * ```
 * C_have = mọi tổ tiên (kể cả chính nó) của các commit trong `have` mà server biết
 * C_new  = mọi tổ tiên của các commit trong `want`, TRỪ C_have,
 *          sắp theo thứ tự cha trước con (tăng dần generation, hòa thì theo hash)
 * X_have = mọi tree và blob đi tới được từ cây gốc của các commit ĐỈNH trong
 *          `have` (chỉ cây của chính các commit liệt kê, không đi ngược lịch sử)
 * ```
 *
 * Phản hồi theo từng commit của `C_new`: các blob, bucket, layer tree, root
 * chưa gửi và không thuộc `X_have`, rồi chính commit. **Luôn dừng ở ranh giới
 * commit** và luôn trả ít nhất một commit.
 *
 * Số truy vấn SQL **không phụ thuộc số commit**: tổ tiên lấy bằng một CTE đệ
 * quy, object lấy theo từng cấp (root → layer → bucket → blob) bằng 4 truy vấn
 * gộp cho toàn bộ lô.
 */

import type { Pool } from 'pg';

import { compareCodePoints } from '@cadgit/core';

import { ApiError } from '../http/errors.js';

/** Mặc định và trần của `maxBytes`. */
export const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
export const MAX_MAX_BYTES = 16 * 1024 * 1024;

/** Một object gửi đi. */
export interface WireObjectOut {
  readonly hash: string;
  readonly kind: 'blob' | 'tree' | 'commit';
  readonly body: string;
}

/** Kết quả một lô fetch. */
export interface FetchResult {
  readonly objects: WireObjectOut[];
  readonly commits: string[];
  readonly complete: boolean;
}

/** Tham số fetch. */
export interface FetchRequest {
  readonly want: readonly string[];
  readonly have: readonly string[];
  readonly maxBytes?: number | undefined;
}

/** Một commit trong đồ thị. */
interface CommitRow {
  readonly hash: string;
  readonly tree: string;
  readonly parents: readonly string[];
  readonly generation: number;
}

/** Một object trong kho. */
interface ObjectRow {
  readonly hash: string;
  readonly kind: string;
  readonly body: string;
}

/**
 * Lấy mọi tổ tiên (kể cả chính nó) của một danh sách commit — **một** truy vấn.
 *
 * CTE đệ quy với `UNION` (không `UNION ALL`) nên vòng lặp không bao giờ quay
 * vô hạn. Commit mà server không biết chỉ đơn giản không xuất hiện.
 */
const ANCESTORS_SQL = `
  WITH RECURSIVE anc(hash) AS (
    SELECT unnest($2::text[])
    UNION
    SELECT unnest(c.parents)
      FROM commits c
      JOIN anc a ON c.hash = a.hash
     WHERE c.repo_id = $1
  )
  SELECT c.hash, c.tree, c.parents, c.generation
    FROM commits c
   WHERE c.repo_id = $1 AND c.hash IN (SELECT hash FROM anc)
`;

/** Lấy tổ tiên của một danh sách commit. */
async function loadAncestors(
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
  }>(ANCESTORS_SQL, [repoId, [...hashes]]);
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

/** Sắp các commit theo thứ tự cha trước con (generation tăng dần, hòa thì theo hash). */
function sortCommits(rows: CommitRow[]): CommitRow[] {
  return [...rows].sort((a, b) => {
    if (a.generation !== b.generation) return a.generation - b.generation;
    return compareCodePoints(a.hash, b.hash);
  });
}

/** Các trường tham chiếu trong thân của một object cây. */
function referencesOf(body: string): string[] {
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
 * Nạp **mọi** object của một danh sách cây gốc, theo từng cấp.
 *
 * Bốn truy vấn gộp cho toàn bộ lô (root → layer tree → bucket → blob), không
 * phụ thuộc số commit.
 */
async function loadTreeObjects(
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

/**
 * Lập kế hoạch một lô fetch.
 */
export async function planFetch(
  pool: Pool,
  repoId: number,
  request: FetchRequest,
): Promise<FetchResult> {
  const maxBytes = Math.min(request.maxBytes ?? DEFAULT_MAX_BYTES, MAX_MAX_BYTES);

  if (request.want.length === 0) {
    return { objects: [], commits: [], complete: true };
  }

  // 1. C_have: moi to tien cua cac commit trong `have` ma server biet.
  //    Hash server khong biet thi bo qua, khong loi.
  const haveAncestors = await loadAncestors(pool, repoId, request.have);
  const cHave = new Map<string, CommitRow>(haveAncestors);

  // 2. C_new: moi to tien cua `want` tru C_have.
  const wanted = await loadAncestors(pool, repoId, request.want);

  // Commit trong `want` ma server khong biet -> 404 unknown_commit.
  for (const hash of request.want) {
    if (!wanted.has(hash)) {
      throw new ApiError(404, 'unknown_commit', 'Commit không tồn tại trong kho bản vẽ này.', { hash });
    }
  }

  const cNew = new Map<string, CommitRow>();
  for (const row of wanted.values()) {
    if (cHave.has(row.hash)) continue;
    cNew.set(row.hash, row);
  }
  const ordered = sortCommits([...cNew.values()]);

  // 3. X_have: cay va blob di toi duoc tu cay goc cua cac commit DINH trong `have`.
  const haveRoots = [...haveAncestors.values()].map((commit) => commit.tree);
  const haveObjects = await loadTreeObjects(pool, repoId, haveRoots);
  const xHave = new Set<string>(haveObjects.keys());

  // 4. Object cua cac commit trong C_new (4 truy van gop cho ca lot).
  const nextObjects = await loadTreeObjects(pool, repoId, ordered.map((commit) => commit.tree));
  const commitRows = await pool.query<ObjectRow>(
    'SELECT hash, kind, body FROM objects WHERE repo_id = $1 AND hash = ANY($2::text[])',
    [repoId, ordered.map((commit) => commit.hash)],
  );
  for (const row of commitRows.rows) nextObjects.set(row.hash, row);

  const objects: WireObjectOut[] = [];
  const commits: string[] = [];
  const sent = new Set<string>();
  let bytes = 0;
  let complete = true;

  for (const commit of ordered) {
    const commitObjects = objectsOfCommit(commit, nextObjects, xHave, sent);

    // Luon tra it nhat mot commit, ke ca khi no vuot maxBytes.
    const commitBytes = commitObjects.reduce(
      (sum, object) => sum + Buffer.byteLength(object.body, 'utf8'),
      0,
    );
    if (commits.length > 0 && bytes + commitBytes > maxBytes) {
      complete = false;
      break;
    }

    for (const object of commitObjects) {
      objects.push(object);
      sent.add(object.hash);
      bytes += Buffer.byteLength(object.body, 'utf8');
    }
    commits.push(commit.hash);
  }

  return { objects, commits, complete };
}

/**
 * Các object của một commit, theo thứ tự tham chiếu trước: blob → bucket →
 * layer tree → root → commit.
 */
function objectsOfCommit(
  commit: CommitRow,
  store: ReadonlyMap<string, ObjectRow>,
  xHave: ReadonlySet<string>,
  sent: ReadonlySet<string>,
): WireObjectOut[] {
  const out: WireObjectOut[] = [];

  const root = store.get(commit.tree);
  if (root === undefined) return out;

  const layerHashes = referencesOf(root.body);
  const bucketHashes: string[] = [];
  for (const hash of layerHashes) {
    const layer = store.get(hash);
    if (layer === undefined) continue;
    for (const bucketHash of referencesOf(layer.body)) bucketHashes.push(bucketHash);
  }
  const blobHashes: string[] = [];
  for (const hash of bucketHashes) {
    const bucket = store.get(hash);
    if (bucket === undefined) continue;
    for (const blobHash of referencesOf(bucket.body)) blobHashes.push(blobHash);
  }

  const push = (hash: string, kind: 'blob' | 'tree' | 'commit'): void => {
    if (xHave.has(hash) || sent.has(hash)) return;
    const row = store.get(hash);
    if (row === undefined) return;
    out.push({ hash: row.hash, kind, body: row.body });
  };

  for (const hash of blobHashes) push(hash, 'blob');
  for (const hash of bucketHashes) push(hash, 'tree');
  for (const hash of layerHashes) push(hash, 'tree');
  push(root.hash, 'tree');
  push(commit.hash, 'commit');

  return out;
}

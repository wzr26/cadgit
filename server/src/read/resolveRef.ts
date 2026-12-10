/**
 * Giải tên nhánh / hash thành commit — dùng chung cho API đọc (P3-08).
 */

import type { Pool } from 'pg';

import { ApiError } from '../http/errors.js';

/** Mẫu của mã băm đầy đủ. */
const HASH_PATTERN = /^[0-9a-f]{64}$/;

/** Một ref đã giải. */
export interface ResolvedRef {
  /** Mã băm commit. */
  readonly commit: string;
  /** Cây gốc của commit. */
  readonly tree: string;
  /** Tên ref đầy đủ (`refs/heads/...`) nếu là nhánh; `null` nếu là hash. */
  readonly refName: string | null;
}

/**
 * Giải một `ref` (tên nhánh viết tắt, `refs/heads/...` hoặc hash 64 ký tự).
 *
 * - `undefined` ⇒ nhánh mặc định của repo.
 * - Tên nhánh viết tắt (`main`) được hiểu là `refs/heads/main`.
 * - Hash phải đủ 64 ký tự; hash không thuộc repo ⇒ `404`.
 */
export async function resolveRef(
  pool: Pool,
  repoId: number,
  ref: string | undefined,
  defaultBranch: string,
): Promise<ResolvedRef> {
  const name = ref ?? defaultBranch;

  if (HASH_PATTERN.test(name)) {
    const result = await pool.query<{ hash: string; tree: string }>(
      'SELECT hash, tree FROM commits WHERE repo_id = $1 AND hash = $2',
      [repoId, name],
    );
    const row = result.rows[0];
    if (row === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy commit.', { hash: name });
    }
    return { commit: row.hash, tree: row.tree, refName: null };
  }

  const refName = name.startsWith('refs/') ? name : `refs/heads/${name}`;
  if (!refName.startsWith('refs/heads/')) {
    throw new ApiError(404, 'not_found', 'Không tìm thấy ref.', { ref: name });
  }

  const result = await pool.query<{ commit_hash: string; tree: string }>(
    `SELECT r.commit_hash, c.tree
       FROM refs r
       JOIN commits c ON c.repo_id = r.repo_id AND c.hash = r.commit_hash
      WHERE r.repo_id = $1 AND r.name = $2`,
    [repoId, refName],
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new ApiError(404, 'not_found', 'Không tìm thấy nhánh.', { ref: name });
  }
  return { commit: row.commit_hash, tree: row.tree, refName };
}

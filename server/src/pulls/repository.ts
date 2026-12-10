/**
 * Truy vấn `pull_requests` (P7-01).
 *
 * `number` được cấp bằng một dòng đếm riêng (`pull_numbers`) trong cùng
 * transaction với câu INSERT, không dùng `MAX()+1`.
 */

import type { Pool, PoolClient } from 'pg';

import { ApiError } from '../http/errors.js';

export type PullState = 'open' | 'closed' | 'merged';

/** Một dòng PR kèm thông tin tác giả. */
export interface PullRow {
  readonly id: number;
  readonly repo_id: number;
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly head_ref: string;
  readonly base_ref: string;
  readonly state: PullState;
  readonly author_id: number;
  readonly author_login: string;
  readonly author_display_name: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly merged_commit: string | null;
  readonly merged_by: number | null;
  readonly merged_at: Date | null;
}

const PULL_SELECT = `SELECT p.*, a.login::text AS author_login, a.display_name AS author_display_name
                       FROM pull_requests p
                       JOIN accounts a ON a.id = p.author_id`;

/** Dữ liệu trả về đúng schema `Pull` trong `spec/openapi.yaml`. */
export interface PullBody {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: PullState;
  readonly head: string;
  readonly base: string;
  readonly author: { readonly id: number; readonly name: string; readonly login: string | null };
  readonly createdAt: string;
  readonly mergeable: boolean | null;
  readonly mergeCommit: string | null;
  ahead?: number;
  behind?: number;
  changes?: readonly unknown[];
  conflicts?: readonly PullConflict[];
}

/** Một object (hoặc thuộc tính layer) xung đột, dạng trả về của API (P7-02a). */
export interface PullConflict {
  readonly oid: string | null;
  readonly layer: string | null;
  readonly kind: string;
}

/** Các trường động tính thêm khi đọc PR. */
export interface PullExtra {
  mergeable?: boolean | null;
  ahead?: number;
  behind?: number;
  changes?: readonly unknown[];
  conflicts?: readonly PullConflict[];
}

/** Đổi một dòng thành thân phản hồi API. */
export function toPullBody(row: PullRow, extra: PullExtra = {}): PullBody {
  const body: PullBody = {
    number: row.number,
    title: row.title,
    body: row.body ?? '',
    state: row.state,
    head: row.head_ref,
    base: row.base_ref,
    author: {
      id: row.author_id,
      name: row.author_display_name ?? row.author_login,
      login: row.author_login,
    },
    createdAt: row.created_at.toISOString(),
    mergeable: extra.mergeable ?? null,
    mergeCommit: row.merged_commit,
  };
  if (extra.ahead !== undefined) body.ahead = extra.ahead;
  if (extra.behind !== undefined) body.behind = extra.behind;
  if (extra.changes !== undefined) body.changes = extra.changes;
  if (extra.conflicts !== undefined) body.conflicts = extra.conflicts;
  return body;
}

/** Danh sách PR của một repo, mới nhất trước. */
export async function listPulls(
  pool: Pool | PoolClient,
  repoId: number,
  state: PullState | 'all',
): Promise<PullRow[]> {
  const where = state === 'all' ? '' : ' AND p.state = $2';
  const values: unknown[] = state === 'all' ? [repoId] : [repoId, state];
  const result = await pool.query<PullRow>(
    `${PULL_SELECT} WHERE p.repo_id = $1${where} ORDER BY p.number DESC`,
    values,
  );
  return result.rows;
}

/** Một PR theo số thứ tự trong repo. */
export async function findPull(
  pool: Pool | PoolClient,
  repoId: number,
  number: number,
): Promise<PullRow | undefined> {
  const result = await pool.query<PullRow>(
    `${PULL_SELECT} WHERE p.repo_id = $1 AND p.number = $2`,
    [repoId, number],
  );
  return result.rows[0];
}

/** Khóa dòng PR trong transaction để các merge cùng một PR không chồng nhau. */
export async function lockPull(
  client: PoolClient,
  repoId: number,
  number: number,
): Promise<PullRow | undefined> {
  await client.query('SELECT id FROM pull_requests WHERE repo_id = $1 AND number = $2 FOR UPDATE', [
    repoId,
    number,
  ]);
  return findPull(client, repoId, number);
}

/** Nhận diện lỗi vi phạm UNIQUE của PostgreSQL. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505'
  );
}

/** Cấp số thứ tự tiếp theo của repo (nguyên tử). */
async function nextNumber(client: PoolClient, repoId: number): Promise<number> {
  const result = await client.query<{ next: number }>(
    `INSERT INTO pull_numbers (repo_id, next) VALUES ($1, 1)
       ON CONFLICT (repo_id) DO UPDATE SET next = pull_numbers.next + 1
     RETURNING next`,
    [repoId],
  );
  const value = result.rows[0]?.next;
  if (value === undefined) throw new Error('khong cap duoc so thu tu PR');
  return value;
}

/** Tạo PR; trả `409 conflict` nếu đã có PR mở cùng cặp head/base. */
export async function insertPull(
  client: PoolClient,
  input: {
    readonly repoId: number;
    readonly authorId: number;
    readonly title: string;
    readonly body: string | null;
    readonly head: string;
    readonly base: string;
  },
): Promise<PullRow> {
  const duplicate = await client.query<{ id: number }>(
    `SELECT id FROM pull_requests
      WHERE repo_id = $1 AND head_ref = $2 AND base_ref = $3 AND state = 'open'`,
    [input.repoId, input.head, input.base],
  );
  if (duplicate.rows.length > 0) {
    throw new ApiError(409, 'conflict', 'Đã có pull request mở cùng cặp nhánh này.', {
      head: input.head,
      base: input.base,
    });
  }

  const number = await nextNumber(client, input.repoId);
  try {
    await client.query(
      `INSERT INTO pull_requests
         (repo_id, number, title, body, head_ref, base_ref, state, author_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, now(), now())`,
      [input.repoId, number, input.title, input.body, input.head, input.base, input.authorId],
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(409, 'conflict', 'Đã có pull request mở cùng cặp nhánh này.', {
        head: input.head,
        base: input.base,
      });
    }
    throw error;
  }
  const row = await findPull(client, input.repoId, number);
  if (row === undefined) throw new Error('khong doc duoc PR vua tao');
  return row;
}

/** Sửa title/body/state của PR. */
export async function updatePull(
  client: PoolClient,
  id: number,
  fields: { title?: string; body?: string | null; state?: PullState },
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    values.push(value);
    sets.push(`${key} = $${values.length}`);
  }
  if (sets.length === 0) return;
  values.push(id);
  await client.query(
    `UPDATE pull_requests SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length}`,
    values,
  );
}

/** Đánh dấu đã merge (cùng transaction với việc đẩy ref). */
export async function markMerged(
  client: PoolClient,
  id: number,
  mergeCommit: string,
  mergedBy: number,
): Promise<void> {
  await client.query(
    `UPDATE pull_requests
        SET state = 'merged', merged_commit = $2, merged_by = $3, merged_at = now(), updated_at = now()
      WHERE id = $1`,
    [id, mergeCommit, mergedBy],
  );
}

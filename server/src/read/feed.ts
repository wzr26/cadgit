/**
 * Luồng hoạt động của người dùng — `GET /me/events` (P6-11).
 *
 * Sự kiện của mọi repo mà người gọi có quyền Read (kể cả repo public), mới
 * nhất trước. Site admin KHÔNG thấy hết chỉ vì là site admin: dùng đúng
 * quyền đọc repo (truyền `isSiteAdmin = false`).
 */

import type { Pool } from 'pg';

import { listEffectivePermissions } from '../permissions/effective.js';

/** Một sự kiện trong luồng (`spec/openapi.yaml` — `FeedEvent`). */
export interface FeedEventOut {
  readonly id: number;
  readonly type: string;
  readonly actor?: { id: number; login: string | null; name: string };
  readonly at: string;
  readonly ref: string | null;
  readonly data?: Record<string, unknown>;
  readonly repo: { owner: string; name: string; fullName: string };
}

/** Lấy luồng hoạt động của một tài khoản (phân trang bằng `before`). */
export async function userFeed(
  pool: Pool,
  accountId: number,
  before: number | undefined,
  limit: number,
): Promise<FeedEventOut[]> {
  const permissions = await listEffectivePermissions(pool, accountId, false);
  const repoIds = [...permissions.keys()];
  if (repoIds.length === 0) return [];

  const result = await pool.query<{
    id: number;
    type: string;
    actor_id: number | null;
    actor_login: string | null;
    actor_display_name: string | null;
    at: Date;
    ref: string | null;
    data: Record<string, unknown> | null;
    owner_login: string;
    repo_name: string;
  }>(
    `SELECT e.id, e.type, e.actor_id, e.at, e.ref, e.data,
            a.login::text AS actor_login, a.display_name AS actor_display_name,
            o.login::text AS owner_login, r.name::text AS repo_name
       FROM events e
       JOIN repos r ON r.id = e.repo_id
       JOIN accounts o ON o.id = r.owner_id
       LEFT JOIN accounts a ON a.id = e.actor_id
      WHERE e.repo_id = ANY($1::bigint[]) AND ($2::bigint IS NULL OR e.id < $2)
      ORDER BY e.id DESC
      LIMIT $3`,
    [repoIds, before ?? null, limit],
  );

  return result.rows.map((row) => ({
    id: row.id,
    type: row.type,
    ...(row.actor_id === null
      ? {}
      : {
          actor: {
            id: row.actor_id,
            login: row.actor_login,
            name: row.actor_display_name ?? row.actor_login ?? '',
          },
        }),
    at: row.at.toISOString(),
    ref: row.ref,
    ...(row.data !== null ? { data: row.data } : {}),
    repo: {
      owner: row.owner_login,
      name: row.repo_name,
      fullName: `${row.owner_login}/${row.repo_name}`,
    },
  }));
}

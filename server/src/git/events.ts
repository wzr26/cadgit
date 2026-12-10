/**
 * Ghi sự kiện (`events`).
 *
 * Ở task này chỉ ghi `push` / `branch_create` / `branch_delete`; ghi đủ và API đọc
 * làm ở P3-10. Sự kiện `push` (nhánh mặc định), `pull_open`, `pull_merge` còn sinh
 * thông báo (P7-04).
 */

import type { Pool, PoolClient } from 'pg';

import { notifyForEvent } from '../notifications/fanout.js';

/** Loại sự kiện. */
export type EventType =
  | 'push'
  | 'branch_create'
  | 'branch_delete'
  | 'push_ref'
  | 'repo_create'
  | 'repo_delete'
  | 'member_add'
  | 'member_remove'
  | 'team_create'
  | 'team_delete'
  | 'permission_change'
  | 'repo_update'
  | 'pull_open'
  | 'pull_merge';

/**
 * Dữ liệu giàu cho sự kiện `push` (P6-12): đếm commit mới (tối đa 100; vượt
 * thì `commitCountCapped: true`) và lời nhắn commit mới nhất. Tính ngay lúc
 * ghi, trong cùng transaction với cập nhật ref.
 */
export async function pushEventData(
  client: Pool | PoolClient,
  repoId: number,
  oldHash: string | null,
  newHash: string,
): Promise<{ commitCount: number; commitCountCapped: boolean; headMessage: string }> {
  const head = await client.query<{ message: string }>(
    'SELECT message FROM commits WHERE repo_id = $1 AND hash = $2',
    [repoId, newHash],
  );
  const headMessage = head.rows[0]?.message ?? '';
  const counted = await client.query<{ count: string }>(
    `WITH RECURSIVE new_anc(hash) AS (
       SELECT $2::text
       UNION
       SELECT unnest(c.parents)
         FROM commits c
         JOIN new_anc a ON c.hash = a.hash
        WHERE c.repo_id = $1
     ),
     old_anc(hash) AS (
       SELECT $3::text WHERE $3 IS NOT NULL
       UNION
       SELECT unnest(c.parents)
         FROM commits c
         JOIN old_anc a ON c.hash = a.hash
        WHERE c.repo_id = $1 AND $3 IS NOT NULL
     )
     SELECT COUNT(*)::text AS count FROM (
       SELECT hash FROM new_anc WHERE hash NOT IN (SELECT hash FROM old_anc) LIMIT 101
     ) t`,
    [repoId, newHash, oldHash],
  );
  const total = Number(counted.rows[0]?.count ?? '0');
  return {
    commitCount: Math.min(total, 100),
    commitCountCapped: total > 100,
    headMessage,
  };
}

/** Ghi một sự kiện. */
export async function writeEvent(
  client: Pool | PoolClient,
  input: {
    readonly repoId?: number | null;
    readonly orgId?: number | null;
    readonly type: EventType;
    readonly actorId: number | null;
    readonly ref?: string | null;
    readonly data?: Record<string, unknown>;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO events (repo_id, org_id, type, actor_id, ref, data) VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      input.repoId ?? null,
      input.orgId ?? null,
      input.type,
      input.actorId,
      input.ref ?? null,
      input.data === undefined ? null : JSON.stringify(input.data),
    ],
  );
  // Thông báo trong ứng dụng (P7-04), cùng transaction với sự kiện.
  if (input.repoId !== undefined && input.repoId !== null) {
    await notifyForEvent(client, {
      repoId: input.repoId,
      type: input.type,
      actorId: input.actorId,
      ref: input.ref ?? null,
      data: input.data,
    });
  }
}

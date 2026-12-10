/**
 * Tạo thông báo (P7-04).
 *
 * Người nhận = người theo dõi repo (rõ ràng hoặc mặc định theo quyền Write)
 * cộng thêm những người liên quan trực tiếp tới sự kiện (`alsoNotify`, ví dụ
 * tác giả PR), trừ người gây ra sự kiện, và **chỉ** những ai còn quyền Read.
 * Một sự kiện sinh tối đa một thông báo cho mỗi người nhận (một push là một
 * thông báo, không theo từng object).
 *
 * Loại thông báo mới (P7-06: theo layer) chỉ cần gọi `notifyRepo` với `kind`
 * và `data` mới; bảng không phải đổi.
 */

import type { Pool, PoolClient } from 'pg';

import { effectivePermission } from '../permissions/effective.js';

/** Loại thông báo đã có; chuỗi khác vẫn hợp lệ (mở rộng). */
export type NotificationKind = 'push' | 'pull_open' | 'pull_merge' | 'pull_comment' | (string & {});

type Db = Pool | PoolClient;

/** Ứng viên theo dõi mặc định: ai có quyền Write trở lên qua một trong năm nguồn trực tiếp. */
const DEFAULT_WATCHERS_SQL = `
  SELECT user_id FROM (
    SELECT r.owner_id AS user_id FROM repos r
     WHERE r.id = $1 AND r.owner_kind = 'user'
    UNION
    SELECT m.user_id FROM repos r JOIN org_members m ON m.org_id = r.org_id
     WHERE r.id = $1 AND m.role = 'owner'
    UNION
    SELECT m.user_id FROM repos r
      JOIN org_members m ON m.org_id = r.org_id
      JOIN organizations o ON o.account_id = r.org_id
     WHERE r.id = $1 AND o.default_repo_permission IN ('write', 'admin')
    UNION
    SELECT tm.user_id FROM team_repo_permissions p
      JOIN team_members tm ON tm.team_id = p.team_id
     WHERE p.repo_id = $1 AND p.permission IN ('write', 'maintain', 'admin')
    UNION
    SELECT c.user_id FROM repo_collaborators c
     WHERE c.repo_id = $1 AND c.permission IN ('write', 'maintain', 'admin')
  ) w
  WHERE NOT EXISTS (
    SELECT 1 FROM repo_subscriptions s
     WHERE s.repo_id = $1 AND s.account_id = w.user_id AND s.subscribed = false
  )
`;

/**
 * Những người đang theo dõi repo (chưa lọc quyền Read của người theo dõi
 * rõ ràng; `notifyRepo` lọc).
 */
export async function listWatcherIds(db: Db, repoId: number): Promise<number[]> {
  const implicit = await db.query<{ user_id: string }>(DEFAULT_WATCHERS_SQL, [repoId]);
  const explicit = await db.query<{ account_id: string }>(
    'SELECT account_id FROM repo_subscriptions WHERE repo_id = $1 AND subscribed = true',
    [repoId],
  );
  const ids = new Set<number>();
  for (const row of implicit.rows) ids.add(Number(row.user_id));
  for (const row of explicit.rows) ids.add(Number(row.account_id));
  return [...ids];
}

/** Người này có đang theo dõi repo không, và vì sao. */
export async function subscriptionState(
  db: Db,
  repoId: number,
  accountId: number,
  hasWrite: boolean,
): Promise<{ subscribed: boolean; source: 'explicit' | 'default' | 'none' }> {
  const row = await db.query<{ subscribed: boolean }>(
    'SELECT subscribed FROM repo_subscriptions WHERE repo_id = $1 AND account_id = $2',
    [repoId, accountId],
  );
  const explicit = row.rows[0];
  if (explicit !== undefined) return { subscribed: explicit.subscribed, source: 'explicit' };
  return hasWrite ? { subscribed: true, source: 'default' } : { subscribed: false, source: 'none' };
}

/** Trong các tài khoản này, những người hiện còn quyền Read repo (người mất quyền thì không nhận). */
export async function readableAmong(
  db: Db,
  repoId: number,
  accountIds: readonly number[],
): Promise<number[]> {
  if (accountIds.length === 0) return [];
  const users = await db.query<{ account_id: string; is_site_admin: boolean }>(
    `SELECT account_id, is_site_admin FROM users WHERE account_id = ANY($1::bigint[])`,
    [[...accountIds]],
  );
  const readable: number[] = [];
  for (const user of users.rows) {
    const accountId = Number(user.account_id);
    const permission = await effectivePermission(db, accountId, repoId, user.is_site_admin);
    if (permission.permission !== null) readable.push(accountId);
  }
  return readable;
}

/**
 * Tạo thông báo có nội dung riêng cho từng người (P7-06): không báo cho người gây
 * ra sự kiện, không báo cho ai đã mất quyền Read, tối đa một thông báo cho mỗi
 * người trong một lần gọi. Trả số thông báo đã tạo.
 */
export async function notifyUsers(
  db: Db,
  input: {
    readonly repoId: number;
    readonly kind: NotificationKind;
    readonly actorId: number | null;
    readonly entries: ReadonlyArray<{ readonly userId: number; readonly data: Record<string, unknown> }>;
  },
): Promise<number> {
  const byUser = new Map<number, Record<string, unknown>>();
  for (const entry of input.entries) {
    if (entry.userId !== input.actorId && !byUser.has(entry.userId)) byUser.set(entry.userId, entry.data);
  }
  const readable = await readableAmong(db, input.repoId, [...byUser.keys()]);
  if (readable.length === 0) return 0;
  await db.query(
    `INSERT INTO notifications (account_id, repo_id, kind, actor_id, data)
     SELECT t.account_id, $2, $3, $4, t.data
       FROM unnest($1::bigint[], $5::jsonb[]) AS t(account_id, data)`,
    [
      readable,
      input.repoId,
      input.kind,
      input.actorId,
      readable.map((id) => JSON.stringify(byUser.get(id))),
    ],
  );
  return readable.length;
}

/** Tạo thông báo cho người theo dõi repo (và `alsoNotify`); trả số thông báo đã tạo. */
export async function notifyRepo(
  db: Db,
  input: {
    readonly repoId: number;
    readonly kind: NotificationKind;
    readonly actorId: number | null;
    readonly data: Record<string, unknown>;
    readonly alsoNotify?: readonly number[];
  },
): Promise<number> {
  const candidates = new Set<number>(await listWatcherIds(db, input.repoId));
  for (const id of input.alsoNotify ?? []) candidates.add(id);
  if (input.actorId !== null) candidates.delete(input.actorId);
  if (candidates.size === 0) return 0;

  const recipients = await readableAmong(db, input.repoId, [...candidates]);
  if (recipients.length === 0) return 0;

  await db.query(
    `INSERT INTO notifications (account_id, repo_id, kind, actor_id, data)
     SELECT r, $2, $3, $4, $5::jsonb FROM unnest($1::bigint[]) AS r`,
    [recipients, input.repoId, input.kind, input.actorId, JSON.stringify(input.data)],
  );
  return recipients.length;
}

/**
 * Chuyển một sự kiện đã ghi (`events`) thành thông báo. Gọi từ `writeEvent`.
 * Chỉ ba loại đang sinh thông báo: push vào nhánh mặc định, mở PR, merge PR.
 */
export async function notifyForEvent(
  db: Db,
  event: {
    readonly repoId: number;
    readonly type: string;
    readonly actorId: number | null;
    readonly ref: string | null;
    readonly data: Record<string, unknown> | undefined;
  },
): Promise<void> {
  const data = event.data ?? {};
  if (event.type === 'push') {
    const repo = await db.query<{ default_branch: string }>(
      'SELECT default_branch FROM repos WHERE id = $1',
      [event.repoId],
    );
    const defaultBranch = repo.rows[0]?.default_branch;
    if (defaultBranch === undefined || event.ref !== `refs/heads/${defaultBranch}`) return;
    await notifyRepo(db, {
      repoId: event.repoId,
      kind: 'push',
      actorId: event.actorId,
      data: {
        branch: defaultBranch,
        commitCount: data.commitCount ?? null,
        commitCountCapped: data.commitCountCapped ?? false,
        headMessage: typeof data.headMessage === 'string' ? data.headMessage.slice(0, 200) : '',
        commit: data.new ?? null,
      },
    });
    return;
  }

  if (event.type === 'pull_open' || event.type === 'pull_merge') {
    const number = Number(data.number);
    if (!Number.isInteger(number)) return;
    const pull = await db.query<{ title: string; author_id: string }>(
      'SELECT title, author_id FROM pull_requests WHERE repo_id = $1 AND number = $2',
      [event.repoId, number],
    );
    const row = pull.rows[0];
    if (row === undefined) return;
    await notifyRepo(db, {
      repoId: event.repoId,
      kind: event.type,
      actorId: event.actorId,
      data: { number, title: row.title, head: data.head ?? null, base: data.base ?? null },
      // Tác giả PR được báo khi PR của mình được merge, dù không theo dõi repo.
      alsoNotify: event.type === 'pull_merge' ? [Number(row.author_id)] : [],
    });
  }
}

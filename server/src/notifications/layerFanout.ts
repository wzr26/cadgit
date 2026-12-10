/**
 * Thông báo theo layer (P7-06, D48). Chạy khi ref **nhánh mặc định** đổi (push hoặc
 * merge PR; cả hai đều đi qua `updateRef`), một lần cho cả khoảng (cũ, mới]:
 *
 * - `layer_watch`: người theo dõi mẫu layer nhận số object thêm, sửa, xóa của từng
 *   layer khớp. Đếm trên **diff ròng** giữa hai cây gốc (cùng cách `compare`), nên
 *   push 5 commit là một thông báo và object sửa hai lần chỉ tính một.
 * - `layer_foreign`: chủ layer nhận "X đã sửa layer Y của đội bạn", theo
 *   `commit_layer_flags` (P7-05) của các commit trong khoảng.
 * - `impact_review`: người theo dõi layer phụ thuộc nhận "N object cần xem lại",
 *   theo `impact_flags` (P7-07) vừa được ghi trong cùng transaction.
 *
 * Không báo cho người gây ra thay đổi; người đã mất quyền Read không nhận
 * (`notifyUsers`). Tạo nhánh mặc định lần đầu là nhập liệu ban đầu: không thông báo.
 * Lỗi nằm trong SAVEPOINT: nó không bao giờ làm hỏng một lần push.
 */

import { diffTrees, layerKey, type Change } from '@cadgit/core';
import type { PoolClient } from 'pg';

import { loadTreeClosure } from '../git/commitIngest.js';
import { rootsOf } from '../impact/service.js';
import { loadRules, patternMatches, ruleFor } from '../layers/owners.js';

import { notifyUsers } from './fanout.js';

/** Số object thêm, sửa, xóa của một layer. */
export interface LayerCounts {
  added: number;
  modified: number;
  removed: number;
}

/**
 * Gom thay đổi theo layer. Object chuyển layer (`move`) tính là "sửa" ở cả layer cũ
 * lẫn layer mới (nó rời đi và đến, không phải thêm hay xóa).
 */
export function layerStats(changes: readonly Change[]): Map<string, LayerCounts> {
  const stats = new Map<string, LayerCounts>();
  const at = (layer: string): LayerCounts => {
    let counts = stats.get(layer);
    if (counts === undefined) {
      counts = { added: 0, modified: 0, removed: 0 };
      stats.set(layer, counts);
    }
    return counts;
  };
  for (const change of changes) {
    if (change.change === 'add' && change.newLayer !== null) at(change.newLayer).added += 1;
    else if (change.change === 'delete' && change.oldLayer !== null) at(change.oldLayer).removed += 1;
    else if (change.change === 'modify') {
      const layer = change.newLayer ?? change.oldLayer;
      if (layer !== null) at(layer).modified += 1;
    } else if (change.change === 'move') {
      if (change.oldLayer !== null) at(change.oldLayer).modified += 1;
      if (change.newLayer !== null && change.newLayer !== change.oldLayer) at(change.newLayer).modified += 1;
    }
  }
  return stats;
}

interface Subscription {
  readonly userId: number;
  readonly pattern: string;
}

function sortedLayers<T extends { layer: string }>(items: T[]): T[] {
  return items.sort((a, b) => (a.layer < b.layer ? -1 : a.layer > b.layer ? 1 : 0));
}

/** Các commit trong (old, new]. */
async function commitsInRange(
  client: PoolClient,
  repoId: number,
  oldCommit: string,
  newCommit: string,
): Promise<Array<{ hash: string; authorId: number; authorName: string }>> {
  const result = await client.query<{ hash: string; author_id: string; author_name: string }>(
    `WITH RECURSIVE new_anc(hash) AS (
       SELECT $2::text
       UNION
       SELECT unnest(c.parents) FROM commits c JOIN new_anc a ON c.hash = a.hash WHERE c.repo_id = $1
     ), old_anc(hash) AS (
       SELECT $3::text
       UNION
       SELECT unnest(c.parents) FROM commits c JOIN old_anc a ON c.hash = a.hash WHERE c.repo_id = $1
     )
     SELECT c.hash, c.author_id, c.author_name
       FROM commits c
      WHERE c.repo_id = $1
        AND c.hash IN (SELECT hash FROM new_anc WHERE hash NOT IN (SELECT hash FROM old_anc))`,
    [repoId, newCommit, oldCommit],
  );
  return result.rows.map((row) => ({
    hash: row.hash,
    authorId: Number(row.author_id),
    authorName: row.author_name,
  }));
}

/** Diff ròng giữa hai commit (rỗng nếu thiếu commit). */
async function netChanges(
  client: PoolClient,
  repoId: number,
  oldCommit: string,
  newCommit: string,
): Promise<Change[]> {
  const roots = await rootsOf(client, repoId, oldCommit, newCommit);
  if (roots === undefined || roots.oldRoot === null) return [];
  const store = await loadTreeClosure(client, repoId, [roots.oldRoot, roots.newRoot], false);
  const load = (hash: string): { kind: 'blob' | 'tree' | 'commit'; body: string } | undefined =>
    store.get(hash);
  return diffTrees(roots.oldRoot, roots.newRoot, load).changes;
}

/** Tạo ba loại thông báo theo layer; trả số thông báo đã tạo. */
export async function notifyLayerChanges(
  client: PoolClient,
  repoId: number,
  actorId: number | null,
  oldCommit: string,
  newCommit: string,
): Promise<number> {
  if (oldCommit === newCommit) return 0;
  const base = { from: oldCommit, to: newCommit };
  let created = 0;

  const subscriptionRows = await client.query<{ user_id: string; pattern: string }>(
    'SELECT user_id, pattern FROM layer_subscriptions WHERE repo_id = $1',
    [repoId],
  );
  const subscriptions: Subscription[] = subscriptionRows.rows.map((row) => ({
    userId: Number(row.user_id),
    pattern: row.pattern,
  }));

  const range = await commitsInRange(client, repoId, oldCommit, newCommit);
  const hashes = range.map((commit) => commit.hash);

  // 1. Theo dõi layer.
  if (subscriptions.length > 0) {
    const stats = layerStats(await netChanges(client, repoId, oldCommit, newCommit));
    if (stats.size > 0) {
      const byUser = new Map<number, Set<string>>();
      for (const subscription of subscriptions) {
        for (const layer of stats.keys()) {
          if (!patternMatches(subscription.pattern, layer)) continue;
          const set = byUser.get(subscription.userId) ?? new Set<string>();
          set.add(layer);
          byUser.set(subscription.userId, set);
        }
      }
      const entries = [...byUser.entries()].map(([userId, layers]) => {
        const list = sortedLayers(
          [...layers].map((layer) => ({ layer, ...(stats.get(layer) as LayerCounts) })),
        );
        const totals = list.reduce(
          (sum, item) => ({
            added: sum.added + item.added,
            modified: sum.modified + item.modified,
            removed: sum.removed + item.removed,
          }),
          { added: 0, modified: 0, removed: 0 },
        );
        return { userId, data: { ...base, commitCount: hashes.length, layers: list, totals } };
      });
      created += await notifyUsers(client, { repoId, kind: 'layer_watch', actorId, entries });
    }
  }

  // 2. Chủ layer: commit trong khoảng mang cờ "sửa layer của đội khác".
  if (hashes.length > 0) {
    const flags = await client.query<{ commit_hash: string; layer: string }>(
      'SELECT commit_hash, layer FROM commit_layer_flags WHERE repo_id = $1 AND commit_hash = ANY($2::text[])',
      [repoId, hashes],
    );
    if (flags.rows.length > 0) {
      const rules = await loadRules(client, repoId);
      const authorOf = new Map(range.map((commit) => [commit.hash, commit]));
      // recipient -> layer -> tên người sửa
      const perUser = new Map<number, Map<string, Set<string>>>();
      for (const flag of flags.rows) {
        const rule = ruleFor(rules, flag.layer);
        const author = authorOf.get(flag.commit_hash);
        if (rule === undefined || author === undefined) continue;
        const recipients = new Set<number>();
        for (const owner of rule.owners) {
          if (owner.kind === 'user') recipients.add(owner.id);
          else for (const member of owner.memberIds) recipients.add(member);
        }
        for (const recipient of recipients) {
          if (recipient === author.authorId) continue;
          const layers = perUser.get(recipient) ?? new Map<string, Set<string>>();
          const editors = layers.get(flag.layer) ?? new Set<string>();
          editors.add(author.authorName);
          layers.set(flag.layer, editors);
          perUser.set(recipient, layers);
        }
      }
      const entries = [...perUser.entries()].map(([userId, layers]) => {
        const list = sortedLayers(
          [...layers.entries()].map(([layer, editors]) => ({ layer, editors: [...editors].sort() })),
        );
        const editors = [...new Set(list.flatMap((item) => item.editors))].sort();
        return { userId, data: { ...base, layers: list, editors } };
      });
      created += await notifyUsers(client, { repoId, kind: 'layer_foreign', actorId, entries });
    }
  }

  // 3. Người theo dõi layer phụ thuộc: cờ ảnh hưởng vừa ghi trong transaction này
  // (`now()` là giờ bắt đầu transaction nên khớp đúng những cờ do lần đổi ref này tạo).
  if (subscriptions.length > 0) {
    const flagged = await client.query<{ target_layer: string | null; count: string }>(
      `SELECT target_layer, count(DISTINCT target_oid)::text AS count
         FROM impact_flags
        WHERE repo_id = $1 AND resolved_commit IS NULL AND created_at = now()
        GROUP BY target_layer`,
      [repoId],
    );
    const byLayer = new Map<string, number>();
    for (const row of flagged.rows) {
      if (row.target_layer === null) continue;
      const key = layerKey(row.target_layer);
      byLayer.set(key, (byLayer.get(key) ?? 0) + Number(row.count));
    }
    if (byLayer.size > 0) {
      const byUser = new Map<number, Set<string>>();
      for (const subscription of subscriptions) {
        for (const layer of byLayer.keys()) {
          if (!patternMatches(subscription.pattern, layer)) continue;
          const set = byUser.get(subscription.userId) ?? new Set<string>();
          set.add(layer);
          byUser.set(subscription.userId, set);
        }
      }
      const entries = [...byUser.entries()].map(([userId, layers]) => {
        const list = sortedLayers(
          [...layers].map((layer) => ({ layer, count: byLayer.get(layer) as number })),
        );
        const count = list.reduce((sum, item) => sum + item.count, 0);
        return { userId, data: { ...base, count, layers: list } };
      });
      created += await notifyUsers(client, { repoId, kind: 'impact_review', actorId, entries });
    }
  }

  return created;
}

/** Như `notifyLayerChanges` nhưng lỗi không lan ra (SAVEPOINT) để push vẫn thành công. */
export async function notifyLayerChangesSafely(
  client: PoolClient,
  repoId: number,
  actorId: number | null,
  oldCommit: string,
  newCommit: string,
): Promise<void> {
  await client.query('SAVEPOINT layer_notify_sp');
  try {
    await notifyLayerChanges(client, repoId, actorId, oldCommit, newCommit);
    await client.query('RELEASE SAVEPOINT layer_notify_sp');
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT layer_notify_sp');
    console.error('[notify] không tạo được thông báo theo layer', error);
  }
}

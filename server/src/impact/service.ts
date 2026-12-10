/**
 * Ghi cờ "cần xem lại" khi nhánh mặc định đổi (P7-07).
 *
 * Chọn tính **trong cùng transaction** với việc đổi ref (`updateRef`): cờ và ref
 * luôn khớp nhau, không có khoảng hở mà người khác đã thấy commit mới nhưng chưa
 * thấy cờ. Chi phí đo được ở `docs/report/P7-07.md`; khi repo không có quy tắc
 * và không có cờ mở thì hàm thoát sau hai truy vấn nhỏ. Lỗi tính cờ nằm trong
 * SAVEPOINT: nó không bao giờ làm hỏng một lần push.
 */

import type { PoolClient } from 'pg';

import { diffTrees, flatten, type Change } from '@cadgit/core';

import { loadTreeClosure } from '../git/commitIngest.js';

import { applyChanges, findImpacts, type ImpactPair, type ImpactRule } from './compute.js';

/** Đọc quy tắc của repo. */
export async function loadRules(
  client: Pick<PoolClient, 'query'>,
  repoId: number,
): Promise<ImpactRule[]> {
  const result = await client.query<{
    id: string;
    source_pattern: string;
    target_pattern: string;
    distance: number;
  }>(
    'SELECT id, source_pattern, target_pattern, distance FROM impact_rules WHERE repo_id = $1 ORDER BY id',
    [repoId],
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    sourcePattern: row.source_pattern,
    targetPattern: row.target_pattern,
    distance: Number(row.distance),
  }));
}

/** Cây gốc của hai commit (cũ có thể không có). */
export async function rootsOf(
  client: PoolClient,
  repoId: number,
  oldCommit: string | null,
  newCommit: string,
): Promise<{ oldRoot: string | null; newRoot: string } | undefined> {
  const result = await client.query<{ hash: string; tree: string }>(
    'SELECT hash, tree FROM commits WHERE repo_id = $1 AND hash = ANY($2::text[])',
    [repoId, oldCommit === null ? [newCommit] : [oldCommit, newCommit]],
  );
  const byHash = new Map(result.rows.map((row) => [row.hash, row.tree]));
  const newRoot = byHash.get(newCommit);
  if (newRoot === undefined) return undefined;
  return { oldRoot: oldCommit === null ? null : (byHash.get(oldCommit) ?? null), newRoot };
}

/** Với mỗi oid nguồn, commit mới nhất trong khoảng (old, new] đã đổi nó. */
async function causingCommits(
  client: PoolClient,
  repoId: number,
  oldCommit: string,
  newCommit: string,
  oids: readonly string[],
): Promise<Map<string, string>> {
  const result = await client.query<{ oid: string; commit_hash: string }>(
    `WITH RECURSIVE new_anc(hash) AS (
       SELECT $2::text
       UNION
       SELECT unnest(c.parents) FROM commits c JOIN new_anc a ON c.hash = a.hash WHERE c.repo_id = $1
     ), old_anc(hash) AS (
       SELECT $3::text
       UNION
       SELECT unnest(c.parents) FROM commits c JOIN old_anc a ON c.hash = a.hash WHERE c.repo_id = $1
     )
     SELECT DISTINCT ON (cc.oid) cc.oid, cc.commit_hash
       FROM commit_changes cc
       JOIN commits c ON c.repo_id = cc.repo_id AND c.hash = cc.commit_hash
      WHERE cc.repo_id = $1
        AND cc.oid = ANY($4::text[])
        AND cc.commit_hash IN (SELECT hash FROM new_anc WHERE hash NOT IN (SELECT hash FROM old_anc))
      ORDER BY cc.oid, c.generation DESC, c.hash`,
    [repoId, newCommit, oldCommit, [...oids]],
  );
  return new Map(result.rows.map((row) => [row.oid, row.commit_hash]));
}

/** Kết quả ghi cờ (dùng cho test và đo). */
export interface ImpactRecord {
  readonly created: number;
  readonly resolved: number;
}

/**
 * Đóng cờ đang mở của object đích bị đổi, rồi ghi cờ mới cho commit này.
 * Chỉ gọi khi `ref` là nhánh mặc định và `oldCommit` không null (tạo nhánh mặc
 * định lần đầu là nhập liệu ban đầu, không phải "thay đổi").
 */
export async function recordImpact(
  client: PoolClient,
  repoId: number,
  oldCommit: string,
  newCommit: string,
): Promise<ImpactRecord> {
  if (oldCommit === newCommit) return { created: 0, resolved: 0 };

  const rules = await loadRules(client, repoId);
  const open = await client.query(
    'SELECT 1 FROM impact_flags WHERE repo_id = $1 AND resolved_commit IS NULL LIMIT 1',
    [repoId],
  );
  if (rules.length === 0 && open.rows.length === 0) return { created: 0, resolved: 0 };

  const roots = await rootsOf(client, repoId, oldCommit, newCommit);
  if (roots === undefined || roots.oldRoot === null) return { created: 0, resolved: 0 };

  const store = await loadTreeClosure(client, repoId, [roots.oldRoot, roots.newRoot], false);
  const load = (hash: string): { kind: 'blob' | 'tree' | 'commit'; body: string } | undefined =>
    store.get(hash);
  const { changes } = diffTrees(roots.oldRoot, roots.newRoot, load);
  if (changes.length === 0) return { created: 0, resolved: 0 };

  // 1. Object đích bị sửa, chuyển layer hay xóa thì cờ đang mở của nó là "đã xem".
  let resolved = 0;
  if (open.rows.length > 0) {
    const touchedOids = changes.map((change: Change) => change.oid);
    const done = await client.query(
      `UPDATE impact_flags
          SET resolved_commit = $3, resolved_at = now()
        WHERE repo_id = $1 AND resolved_commit IS NULL AND target_oid = ANY($2::text[])`,
      [repoId, touchedOids, newCommit],
    );
    resolved = done.rowCount ?? 0;
  }

  // 2. Cờ mới.
  if (rules.length === 0) return { created: 0, resolved };
  const snapshot = flatten(roots.newRoot, load);
  const pairs = await findImpacts(client, repoId, rules, changes, new Map(Object.entries(snapshot.objects)));
  if (pairs.length === 0) return { created: 0, resolved };

  const sourceOids = [...new Set(pairs.map((pair) => pair.sourceOid))];
  const causes = await causingCommits(client, repoId, oldCommit, newCommit, sourceOids);
  const created = await insertFlags(client, repoId, pairs, causes, newCommit);
  return { created, resolved };
}

/** Ghi cờ; cặp (đích, nguồn) đã có cờ mở thì giữ cờ cũ. */
async function insertFlags(
  client: PoolClient,
  repoId: number,
  pairs: readonly ImpactPair[],
  causes: ReadonlyMap<string, string>,
  fallbackCommit: string,
): Promise<number> {
  const chunk = 1000;
  let created = 0;
  for (let start = 0; start < pairs.length; start += chunk) {
    const part = pairs.slice(start, start + chunk);
    const result = await client.query(
      `INSERT INTO impact_flags (repo_id, rule_id, target_oid, target_layer, source_oid, source_layer, source_commit, distance)
       SELECT $1, t.rule_id, t.target_oid, t.target_layer, t.source_oid, t.source_layer, t.source_commit, t.distance
         FROM unnest($2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::float8[])
              AS t(rule_id, target_oid, target_layer, source_oid, source_layer, source_commit, distance)
       ON CONFLICT (repo_id, target_oid, source_oid) WHERE resolved_commit IS NULL DO NOTHING`,
      [
        repoId,
        part.map((pair) => pair.ruleId),
        part.map((pair) => pair.targetOid),
        part.map((pair) => pair.targetLayer),
        part.map((pair) => pair.sourceOid),
        part.map((pair) => pair.sourceLayer),
        part.map((pair) => causes.get(pair.sourceOid) ?? fallbackCommit),
        part.map((pair) => pair.distance),
      ],
    );
    created += result.rowCount ?? 0;
  }
  return created;
}

/**
 * Gọi từ `updateRef` sau khi ref nhánh mặc định đổi. Lỗi bị chặn bằng SAVEPOINT
 * để push vẫn thành công; lỗi được ghi ra log.
 */
export async function recordImpactSafely(
  client: PoolClient,
  repoId: number,
  oldCommit: string,
  newCommit: string,
): Promise<void> {
  await client.query('SAVEPOINT impact_flags_sp');
  try {
    await recordImpact(client, repoId, oldCommit, newCommit);
    await client.query('RELEASE SAVEPOINT impact_flags_sp');
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT impact_flags_sp');
    console.error('[impact] không ghi được cờ ảnh hưởng', error);
  }
}

/** Các object đích sau khi áp thay đổi (dùng cho dự báo PR). */
export { applyChanges };

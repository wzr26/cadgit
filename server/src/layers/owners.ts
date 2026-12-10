/**
 * Chủ sở hữu layer (P7-05, D48): quy ước và cảnh báo, **không bao giờ chặn**.
 *
 * Mẫu là `layerKey` (chữ hoa ASCII, NFC) hoặc tiền tố kết thúc bằng một dấu `*`.
 * Layer khớp nhiều mẫu thì mẫu cụ thể hơn thắng: chính xác hơn tiền tố, tiền tố
 * dài hơn hơn tiền tố ngắn.
 */

import { layerKey, type DiffResult } from '@cadgit/core';
import type { Pool, PoolClient } from 'pg';

type Db = Pool | PoolClient;

export const PATTERN_MAX_LENGTH = 200;

/** Một chủ (người hoặc team) của một mẫu. */
export interface LayerOwner {
  readonly kind: 'user' | 'team';
  readonly id: number;
  /** `login` của người hoặc `slug` của team. */
  readonly name: string;
  /** Thành viên team (rỗng với người). */
  readonly memberIds: readonly number[];
}

/** Quy tắc: mẫu và các chủ. */
export interface OwnerRule {
  readonly pattern: string;
  readonly owners: readonly LayerOwner[];
}

/** Chuẩn hóa mẫu; `null` nếu không hợp lệ (rỗng, quá dài, `*` không ở cuối hoặc nhiều hơn một). */
export function normalizePattern(raw: string): string | null {
  const key = layerKey(raw.trim());
  if (key.length === 0 || key.length > PATTERN_MAX_LENGTH) return null;
  const star = key.indexOf('*');
  if (star !== -1 && star !== key.length - 1) return null;
  return key;
}

/** Mẫu có khớp khóa layer không. */
export function patternMatches(pattern: string, key: string): boolean {
  if (pattern.endsWith('*')) return key.startsWith(pattern.slice(0, -1));
  return pattern === key;
}

function specificity(pattern: string): number {
  return pattern.endsWith('*') ? pattern.length - 1 : Number.MAX_SAFE_INTEGER;
}

/** Quy tắc cụ thể nhất khớp một khóa layer, hoặc `undefined` nếu layer chưa có chủ. */
export function ruleFor(rules: readonly OwnerRule[], key: string): OwnerRule | undefined {
  let best: OwnerRule | undefined;
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, key)) continue;
    if (best === undefined || specificity(rule.pattern) > specificity(best.pattern)) best = rule;
  }
  return best;
}

/** Người này có thuộc một trong các chủ không (trực tiếp hoặc qua team). */
export function belongsTo(owners: readonly LayerOwner[], userId: number): boolean {
  return owners.some((owner) =>
    owner.kind === 'user' ? owner.id === userId : owner.memberIds.includes(userId),
  );
}

/** Mô tả chủ để lưu vào `owner_summary`. */
export function ownerSummary(owners: readonly LayerOwner[]): string {
  return owners.map((owner) => (owner.kind === 'team' ? `team:${owner.name}` : owner.name)).join(', ');
}

/** Một layer bị sửa ngoài quyền sở hữu. */
export interface ForeignLayer {
  readonly layer: string;
  readonly ownerSummary: string;
}

/** Trong các khóa layer, những layer có chủ mà `userId` không thuộc chủ đó. */
export function foreignLayersOf(
  rules: readonly OwnerRule[],
  userId: number,
  keys: Iterable<string>,
): ForeignLayer[] {
  const out: ForeignLayer[] = [];
  for (const key of new Set(keys)) {
    const rule = ruleFor(rules, key);
    if (rule === undefined || rule.owners.length === 0) continue;
    if (belongsTo(rule.owners, userId)) continue;
    out.push({ layer: key, ownerSummary: ownerSummary(rule.owners) });
  }
  return out.sort((a, b) => (a.layer < b.layer ? -1 : a.layer > b.layer ? 1 : 0));
}

/**
 * Layer mà một diff chạm vào: có object thêm, sửa, xóa, chuyển vào hoặc chuyển ra,
 * hoặc thuộc tính layer đổi.
 */
export function touchedLayers(diff: DiffResult): Set<string> {
  const keys = new Set<string>();
  for (const change of diff.changes) {
    if (change.oldLayer !== null) keys.add(change.oldLayer);
    if (change.newLayer !== null) keys.add(change.newLayer);
  }
  for (const change of diff.layerChanges) keys.add(change.layer);
  return keys;
}

/** Đọc mọi quy tắc của kho (bỏ qua chủ đã bị xóa). */
export async function loadRules(db: Db, repoId: number): Promise<OwnerRule[]> {
  const users = await db.query<{ pattern: string; id: string; name: string }>(
    `SELECT lo.pattern, a.id, a.login::text AS name
       FROM layer_owners lo JOIN accounts a ON a.id = lo.owner_id
      WHERE lo.repo_id = $1 AND lo.owner_kind = 'user'`,
    [repoId],
  );
  const teams = await db.query<{ pattern: string; id: string; name: string; members: string[] }>(
    `SELECT lo.pattern, t.id, t.slug AS name,
            COALESCE(array_agg(tm.user_id) FILTER (WHERE tm.user_id IS NOT NULL), '{}') AS members
       FROM layer_owners lo
       JOIN teams t ON t.id = lo.owner_id
       LEFT JOIN team_members tm ON tm.team_id = t.id
      WHERE lo.repo_id = $1 AND lo.owner_kind = 'team'
      GROUP BY lo.pattern, t.id, t.slug`,
    [repoId],
  );
  const byPattern = new Map<string, LayerOwner[]>();
  const push = (pattern: string, owner: LayerOwner): void => {
    const list = byPattern.get(pattern) ?? [];
    list.push(owner);
    byPattern.set(pattern, list);
  };
  for (const row of users.rows) {
    push(row.pattern, { kind: 'user', id: Number(row.id), name: row.name, memberIds: [] });
  }
  for (const row of teams.rows) {
    push(row.pattern, {
      kind: 'team',
      id: Number(row.id),
      name: row.name,
      memberIds: row.members.map(Number),
    });
  }
  return [...byPattern.entries()]
    .map(([pattern, owners]) => ({
      pattern,
      owners: owners.sort((a, b) => (a.kind + a.name < b.kind + b.name ? -1 : 1)),
    }))
    .sort((a, b) => (a.pattern < b.pattern ? -1 : a.pattern > b.pattern ? 1 : 0));
}

/**
 * Ghi cờ của một commit vừa nạp (cùng transaction với `writeChanges`).
 * Cờ phản ánh quy tắc **lúc nạp**; đổi quy tắc sau này không sửa cờ cũ.
 */
export async function writeLayerFlags(
  client: PoolClient,
  repoId: number,
  commitHash: string,
  authorId: number,
  diff: DiffResult,
): Promise<void> {
  const rules = await loadRules(client, repoId);
  if (rules.length === 0) return;
  const flags = foreignLayersOf(rules, authorId, touchedLayers(diff));
  for (const flag of flags) {
    await client.query(
      `INSERT INTO commit_layer_flags (repo_id, commit_hash, layer, owner_summary)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (repo_id, commit_hash, layer) DO NOTHING`,
      [repoId, commitHash, flag.layer, flag.ownerSummary],
    );
  }
}

/** `foreignLayers` của nhiều commit trong một truy vấn (mỗi commit một mảng, rỗng nếu không có cờ). */
export async function foreignLayersByCommit(
  db: Db,
  repoId: number,
  hashes: readonly string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for (const hash of hashes) map.set(hash, []);
  if (hashes.length === 0) return map;
  const result = await db.query<{ commit_hash: string; layer: string }>(
    `SELECT commit_hash, layer FROM commit_layer_flags
      WHERE repo_id = $1 AND commit_hash = ANY($2::text[])
      ORDER BY layer`,
    [repoId, [...new Set(hashes)]],
  );
  for (const row of result.rows) map.get(row.commit_hash)?.push(row.layer);
  return map;
}

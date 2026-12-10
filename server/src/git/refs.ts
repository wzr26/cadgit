/**
 * Ref — nơi **không bao giờ cho phép mất thay đổi của người khác**
 * (`spec/protocol.md` §4).
 *
 * Mọi kiểm tra và ghi nằm trong **một transaction** với khoá dòng ref
 * (`SELECT … FOR UPDATE`); tạo mới dùng `INSERT … ON CONFLICT DO NOTHING` rồi đếm
 * số dòng. Không có tham số nào bỏ qua kiểm tra fast-forward.
 */

import type { Pool, PoolClient } from 'pg';

import { ApiError } from '../http/errors.js';
import { listRules } from '../protection/repository.js';
import { ruleFor } from '../protection/rules.js';

import { recordImpactSafely } from '../impact/service.js';
import { notifyLayerChangesSafely } from '../notifications/layerFanout.js';

import { isAncestor } from './ancestry.js';
import { pushEventData, writeEvent, type EventType } from './events.js';

/** Một ref. */
export interface RefRow {
  readonly name: string;
  readonly commitHash: string;
}

/** Tên nhánh hợp lệ (`spec/protocol.md` §1). */
const BRANCH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,98}[A-Za-z0-9_]$/;

/** Kiểm tra tên ref: chỉ `refs/heads/*` và tên nhánh hợp lệ. */
export function isValidRefName(name: string): boolean {
  if (!name.startsWith('refs/heads/')) return false;
  const branch = name.slice('refs/heads/'.length);
  if (branch.length === 0) return false;
  if (!/^[A-Za-z0-9]/.test(branch)) return false;
  if (branch.includes('//')) return false;
  if (branch.includes('..')) return false;
  if (branch.endsWith('.lock')) return false;
  if (branch.includes('.lock')) return false;
  return BRANCH_PATTERN.test(branch);
}

/** Danh sách ref của một repo. */
export async function listRefs(client: Pool | PoolClient, repoId: number): Promise<RefRow[]> {
  const result = await client.query<{ name: string; commit_hash: string }>(
    'SELECT name, commit_hash FROM refs WHERE repo_id = $1 ORDER BY name',
    [repoId],
  );
  return result.rows.map((row) => ({ name: row.name, commitHash: row.commit_hash }));
}

/** Tham số cập nhật ref. */
export interface RefUpdate {
  readonly ref: string;
  readonly old: string | null;
  readonly new: string | null;
  readonly userId: number | null;
  readonly asSiteAdmin: boolean;
  /**
   * `true` chỉ khi lời gọi đến từ đường merge pull request trên server (P7-01).
   * Mặc định (`false`) là đường push: nhánh có quy tắc `requirePullRequest` bị
   * chặn cập nhật và xóa (P7-03). Đây là tham số của lời gọi nội bộ, không đọc
   * từ request.
   */
  readonly viaPullMerge?: boolean;
}

/** Kết quả cập nhật ref. */
export interface RefUpdateResult {
  readonly ref: string;
  readonly commit: string | null;
  /** Loại sự kiện đã ghi. */
  readonly event: EventType | null;
}

/**
 * Cập nhật một ref theo bảng quyết định của `spec/protocol.md` §4.
 *
 * | old | new | Hành động | Lỗi |
 * |---|---|---|---|
 * | `null` | hash | tạo nhánh | `409 ref_exists` |
 * | hash | hash | cập nhật (fast-forward) | `409 non_fast_forward` |
 * | hash | `null` | xoá nhánh | `409 non_fast_forward`, `409 default_branch` |
 *
 * Mọi lỗi `409 non_fast_forward` kèm `details.current` (hash hiện tại của ref) để
 * client biết cần pull. Client KHÔNG được tự thử lại bằng cách đặt
 * `old = current`.
 */
export async function updateRef(
  client: PoolClient,
  repoId: number,
  defaultBranch: string,
  update: RefUpdate,
): Promise<RefUpdateResult> {
  if (!isValidRefName(update.ref)) {
    throw new ApiError(422, 'validation_failed', 'Tên ref không hợp lệ.', {
      fields: [{ path: 'ref', message: 'Tên ref không hợp lệ.' }],
    });
  }

  // Khoa dong ref de khong dua nhau (SELECT ... FOR UPDATE).
  const current = await client.query<{ name: string; commit_hash: string }>(
    'SELECT name, commit_hash FROM refs WHERE repo_id = $1 AND name = $2 FOR UPDATE',
    [repoId, update.ref],
  );
  const row = current.rows[0];
  const currentHash = row?.commit_hash ?? null;

  // Nhánh được bảo vệ (P7-03): chỉ đường merge PR được cập nhật hoặc xóa.
  // Tạo nhánh mới (old = null) không ghi đè gì nên không bị chặn.
  if (update.old !== null && update.viaPullMerge !== true) {
    const rule = ruleFor(await listRules(client, repoId), update.ref.slice('refs/heads/'.length));
    if (rule?.requirePullRequest === true) {
      throw new ApiError(403, 'protected_branch', 'Nhánh được bảo vệ: chỉ merge pull request mới cập nhật được.', {
        ref: update.ref,
        pattern: rule.pattern,
      });
    }
  }

  if (update.old === null) {
    // TAO nhanh.
    if (currentHash !== null) {
      throw new ApiError(409, 'ref_exists', 'Ref đã tồn tại.', { current: currentHash });
    }
    if (update.new === null) {
      throw new ApiError(422, 'validation_failed', 'Ref mới phải có commit.', {
        fields: [{ path: 'new', message: 'Phải có commit.' }],
      });
    }
    await assertCommitExists(client, repoId, update.new);

    const inserted = await client.query(
      'INSERT INTO refs (repo_id, name, commit_hash) VALUES ($1, $2, $3) ON CONFLICT (repo_id, name) DO NOTHING',
      [repoId, update.ref, update.new],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      throw new ApiError(409, 'ref_exists', 'Ref đã tồn tại.', { current: currentHash });
    }
    await writeRefLog(client, repoId, update, null, update.new);
    const event: EventType = update.ref === `refs/heads/${defaultBranch}` ? 'push' : 'branch_create';
    const extra =
      event === 'push' ? await pushEventData(client, repoId, null, update.new) : {};
    await writeEvent(client, {
      repoId,
      type: event,
      actorId: update.userId,
      ref: update.ref,
      data: {
        old: null,
        new: update.new,
        ...extra,
        ...(update.asSiteAdmin ? { asSiteAdmin: true } : {}),
      },
    });
    return { ref: update.ref, commit: update.new, event };
  }

  // Cap nhat hoac xoa.
  if (currentHash === null) {
    throw new ApiError(409, 'non_fast_forward', 'Ref không tồn tại.', { current: null });
  }
  if (currentHash !== update.old) {
    throw new ApiError(409, 'non_fast_forward', 'Ref đã bị người khác cập nhật.', {
      current: currentHash,
    });
  }

  if (update.new === null) {
    // XOA nhanh.
    if (update.ref === `refs/heads/${defaultBranch}`) {
      throw new ApiError(409, 'default_branch', 'Không thể xoá nhánh mặc định.');
    }
    await client.query('DELETE FROM refs WHERE repo_id = $1 AND name = $2', [repoId, update.ref]);
    await writeRefLog(client, repoId, update, update.old, null);
    await writeEvent(client, {
      repoId,
      type: 'branch_delete',
      actorId: update.userId,
      ref: update.ref,
      data: { old: update.old, new: null, ...(update.asSiteAdmin ? { asSiteAdmin: true } : {}) },
    });
    return { ref: update.ref, commit: null, event: 'branch_delete' };
  }

  // CAP NHAT: chi khi fast-forward.
  await assertCommitExists(client, repoId, update.new);
  const fastForward = await isAncestor(client, repoId, update.old, update.new);
  if (!fastForward) {
    throw new ApiError(409, 'non_fast_forward', 'Không phải fast-forward.', { current: currentHash });
  }
  await client.query('UPDATE refs SET commit_hash = $3, updated_at = now() WHERE repo_id = $1 AND name = $2', [
    repoId,
    update.ref,
    update.new,
  ]);
  await writeRefLog(client, repoId, update, update.old, update.new);
  // P7-07: chỉ nhánh mặc định mới sinh cờ ảnh hưởng theo không gian.
  if (update.ref === `refs/heads/${defaultBranch}`) {
    await recordImpactSafely(client, repoId, update.old, update.new);
  }
  const extra = await pushEventData(client, repoId, update.old, update.new);
  await writeEvent(client, {
    repoId,
    type: 'push',
    actorId: update.userId,
    ref: update.ref,
    data: {
      old: update.old,
      new: update.new,
      ...extra,
      ...(update.asSiteAdmin ? { asSiteAdmin: true } : {}),
    },
  });
  // P7-06: thông báo theo layer, một lần cho cả khoảng (cũ, mới]; chỉ nhánh mặc định.
  if (update.ref === `refs/heads/${defaultBranch}`) {
    await notifyLayerChangesSafely(client, repoId, update.userId, update.old, update.new);
  }
  return { ref: update.ref, commit: update.new, event: 'push' };
}

/** Ghi mot dong `ref_log`. */
async function writeRefLog(
  client: PoolClient,
  repoId: number,
  update: RefUpdate,
  old: string | null,
  next: string | null,
): Promise<void> {
  await client.query(
    `INSERT INTO ref_log (repo_id, name, old, new, user_id, as_site_admin) VALUES ($1, $2, $3, $4, $5, $6)`,
    [repoId, update.ref, old, next, update.userId, update.asSiteAdmin],
  );
}

/** Commit phai ton tai va thuoc dung repo. */
async function assertCommitExists(
  client: PoolClient,
  repoId: number,
  commitHash: string,
): Promise<void> {
  const result = await client.query(
    'SELECT 1 FROM commits WHERE repo_id = $1 AND hash = $2',
    [repoId, commitHash],
  );
  if (result.rows.length === 0) {
    throw new ApiError(422, 'bad_object', 'Commit không tồn tại trong kho bản vẽ này.', {
      reason: 'missing_reference',
      hash: commitHash,
    });
  }
}

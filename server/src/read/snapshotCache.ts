/**
 * Cache snapshot theo **hash root** — P3-09.
 *
 * Cây bất biến theo nội dung nên cache theo hash root là đúng: cùng một root
 * luôn cho cùng một snapshot, không cần vô hiệu hóa.
 */

import type { Pool } from 'pg';

import { flatten, type LayerInfo, type Snapshot } from '@cadgit/core';

import { loadTreeObjects, loaderOf } from '../git/treeObjects.js';

/** Một kiểu entity và số object (dùng cho `GET /stats`). */
export interface SnapshotTypeCount {
  readonly type: string;
  readonly count: number;
}

/** Snapshot của một ref. */
export interface RepoSnapshot {
  /** Hash root. */
  readonly root: string;
  /** Layer theo KEY. */
  readonly layers: Record<string, LayerInfo>;
  /** Object theo `oid`. */
  readonly objects: Record<string, { layer: string; blob: string }>;
  /**
   * Đếm kiểu entity của mọi blob trong cây, tính một lần khi dựng snapshot
   * (P6-10a). Cây bất biến theo root nên không cần vô hiệu hóa.
   */
  readonly objectTypes: readonly SnapshotTypeCount[];
}

/** Đếm kiểu entity từ các dòng object đã nạp (blob dùng `type`, cây dùng `t`). */
function countTypes(rows: Iterable<{ kind: string; body: string }>): SnapshotTypeCount[] {
  const byType = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== 'blob') continue;
    let type = 'unknown';
    try {
      const parsed: unknown = JSON.parse(row.body);
      if (typeof parsed === 'object' && parsed !== null) {
        const record = parsed as { type?: unknown; t?: unknown };
        if (typeof record.type === 'string') type = record.type;
        else if (typeof record.t === 'string') type = record.t;
      }
    } catch {
      // Thân không phải JSON hợp lệ: giữ 'unknown' thay vì đoán.
    }
    byType.set(type, (byType.get(type) ?? 0) + 1);
  }
  return [...byType.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.type < b.type ? -1 : 1));
}

/** Số snapshot giữ trong bộ nhớ. */
export const DEFAULT_CACHE_SIZE = 8;

/**
 * Bộ nhớ đệm LRU của snapshot.
 *
 * Khi đầy, loại bỏ mục **ít dùng nhất** (vào trước, ra sau).
 */
export class SnapshotCache {
  private readonly entries = new Map<string, RepoSnapshot>();

  constructor(private readonly maxSize: number = DEFAULT_CACHE_SIZE) {}

  /** Lấy snapshot (đồng thời đánh dấu là mới dùng nhất). */
  get(root: string): RepoSnapshot | undefined {
    const value = this.entries.get(root);
    if (value === undefined) return undefined;
    // Chuyen len cuoi -> vua duoc dung nhat.
    this.entries.delete(root);
    this.entries.set(root, value);
    return value;
  }

  /** Luu snapshot, loai cai it dung nhat neu day. */
  set(root: string, snapshot: RepoSnapshot): void {
    if (this.entries.has(root)) this.entries.delete(root);
    this.entries.set(root, snapshot);
    while (this.entries.size > this.maxSize) {
      const oldest = this.entries.keys().next();
      if (oldest.done === true) break;
      this.entries.delete(oldest.value);
    }
  }

  /** So phan tu hien co. */
  get size(): number {
    return this.entries.size;
  }

  /** Xoa het. */
  clear(): void {
    this.entries.clear();
  }
}

/** Cache dung chung cho server. */
export const snapshotCache = new SnapshotCache();

/** Dung snapshot tu cay (flatten) va dua vao cache. */
export async function snapshotOf(
  pool: Pool,
  repoId: number,
  root: string,
  cache: SnapshotCache = snapshotCache,
): Promise<RepoSnapshot> {
  const cached = cache.get(root);
  if (cached !== undefined) return cached;

  const store = await loadTreeObjects(pool, repoId, [root]);
  const snapshot: Snapshot = flatten(root, loaderOf(store));
  const value: RepoSnapshot = {
    root,
    layers: snapshot.layers,
    objects: snapshot.objects,
    // P6-10a: dem ngay tai day vi `store` da co than blob, khoi doc lai 10.000 blob.
    objectTypes: countTypes(store.values()),
  };
  cache.set(root, value);
  return value;
}

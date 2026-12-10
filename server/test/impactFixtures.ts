/**
 * Dữ liệu dựng sẵn (FIXTURE) cho test ảnh hưởng theo không gian (P7-07).
 *
 * Mọi bản vẽ ở đây do test tự dựng, không phải dữ liệu thật. Một `Drawing` giữ
 * trạng thái bản vẽ (oid → layer + entity); `push` nạp một commit qua API thật
 * của server (chỉ gửi blob chưa gửi), còn nhánh thì do test tự cập nhật bằng
 * `POST …/git/refs/update`.
 */

import request from 'supertest';
import type { Express } from 'express';

import {
  buildTree,
  canonicalize,
  entityToBlob,
  hashObject,
  layerKey,
  type Snapshot,
} from '@cadgit/core';

const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };
const BATCH = 4000;

/** Oid hợp lệ (UUID v4) sinh ra từ một số thứ tự. */
export function oidOf(index: number): string {
  const hex = index.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

/** Oid có hai ký tự đầu ngẫu nhiên hơn để trải đều bucket (dùng cho repo lớn). */
export function spreadOidOf(index: number): string {
  const hex = (index * 2654435761 % 4294967296).toString(16).padStart(8, '0');
  const tail = index.toString(16).padStart(12, '0');
  return `${hex}-0000-4000-8000-${tail}`;
}

/** Entity Line (đơn vị bản vẽ). */
export function line(x1: number, y1: number, x2: number, y2: number): unknown {
  return {
    type: 'Line',
    geom: { start: [x1, y1, 0], end: [x2, y2, 0] },
    props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  };
}

/** Entity Line đổi màu (hình học giữ nguyên). */
export function coloredLine(x1: number, y1: number, x2: number, y2: number, color: string): unknown {
  return {
    type: 'Line',
    geom: { start: [x1, y1, 0], end: [x2, y2, 0] },
    props: { color, linetype: 'bylayer', lineweight: 'bylayer' },
  };
}

interface Entry {
  readonly layer: string;
  readonly blob: string;
}

/** Trạng thái một bản vẽ trong bộ nhớ test. */
export class Drawing {
  private readonly entries = new Map<string, Entry>();
  private readonly layerNames = new Map<string, string>();
  private readonly blobs = new Map<string, { body: string; hash: string }>();
  private readonly sent = new Set<string>();

  /** Thêm hoặc sửa một object. */
  set(oid: string, layer: string, entity: unknown): this {
    const { body, hash } = entityToBlob(entity as never);
    this.blobs.set(hash, { body, hash });
    this.layerNames.set(layerKey(layer), layer);
    this.entries.set(oid, { layer: layerKey(layer), blob: hash });
    return this;
  }

  /** Xóa một object. */
  remove(oid: string): this {
    this.entries.delete(oid);
    return this;
  }

  /** Bản sao độc lập (để dựng commit con). */
  clone(): Drawing {
    const copy = new Drawing();
    for (const [oid, entry] of this.entries) copy.entries.set(oid, entry);
    for (const [key, name] of this.layerNames) copy.layerNames.set(key, name);
    for (const [hash, blob] of this.blobs) copy.blobs.set(hash, blob);
    for (const hash of this.sent) copy.sent.add(hash);
    return copy;
  }

  /** Số object. */
  get size(): number {
    return this.entries.size;
  }

  private snapshot(): Snapshot {
    const layers: Record<string, { name: string; props: typeof PROPS }> = {};
    const used = new Set<string>();
    for (const entry of this.entries.values()) used.add(entry.layer);
    for (const key of used) {
      layers[key] = { name: this.layerNames.get(key) ?? key, props: PROPS };
    }
    const objects: Record<string, Entry> = {};
    for (const [oid, entry] of this.entries) objects[oid] = entry;
    return { layers, objects } as Snapshot;
  }

  /**
   * Nạp một commit chứa trạng thái hiện tại; trả mã băm commit. Blob đã gửi
   * trong lần trước không gửi lại.
   */
  async push(
    app: Express,
    cookie: string,
    authorId: number,
    parents: readonly string[],
    message: string,
    repoPath = 'chu/repo',
  ): Promise<string> {
    const built = buildTree(this.snapshot());
    const commitBody = canonicalize({
      author: { id: authorId, name: 'Chu' },
      message,
      parents: [...parents],
      time: '2026-11-25T09:00:00Z',
      tree: built.root,
      v: 1,
    });
    const commitHash = hashObject('commit', commitBody);

    const objects: Array<{ kind: string; body: string; hash: string }> = [];
    const used = new Set<string>();
    for (const entry of this.entries.values()) used.add(entry.blob);
    for (const hash of used) {
      if (this.sent.has(hash)) continue;
      const blob = this.blobs.get(hash);
      if (blob !== undefined) objects.push({ kind: 'blob', body: blob.body, hash });
    }
    for (const object of built.objects) {
      objects.push({ kind: 'tree', body: object.body, hash: object.hash });
    }
    objects.push({ kind: 'commit', body: commitBody, hash: commitHash });

    for (let start = 0; start < objects.length; start += BATCH) {
      const response = await request(app)
        .post(`/api/v1/repos/${repoPath}/git/objects`)
        .set('Cookie', cookie)
        .send({ objects: objects.slice(start, start + BATCH) });
      if (response.status !== 200) {
        throw new Error(`nap commit that bai: ${response.status} ${JSON.stringify(response.body)}`);
      }
    }
    for (const hash of used) this.sent.add(hash);
    return commitHash;
  }
}

/** Cập nhật ref qua API; trả mã HTTP. */
export async function updateRefHttp(
  app: Express,
  cookie: string,
  ref: string,
  oldHash: string | null,
  newHash: string,
  repoPath = 'chu/repo',
): Promise<number> {
  const response = await request(app)
    .post(`/api/v1/repos/${repoPath}/git/refs/update`)
    .set('Cookie', cookie)
    .send({ ref: `refs/heads/${ref}`, old: oldHash, new: newHash });
  return response.status;
}

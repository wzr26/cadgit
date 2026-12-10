/**
 * Lịch sử mẫu dùng chung cho test API đọc (P3-08).
 *
 * Cấu trúc (8 commit, 2 nhánh, 1 commit merge, có đổi layer và xoá):
 *
 * ```text
 *   c1 ── c2 ── c3 ── c4 ── c7(merge) ── c8   (main)
 *            └──── c5 ── c6 ────────────┘        (feature)
 * ```
 */

import request from 'supertest';
import type { Express } from 'express';

import { canonicalize, hashObject, layerKey } from '@cadgit/core';

import { blobOf, circleEntity, lineEntity, pointEntity, textEntity } from './factories.js';

const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

/** Các `oid` cố định của lịch sử mẫu. */
export const OIDS = {
  a: '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
  b: 'bf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
  c: 'cf2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
  d: 'df2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
} as const;

/** Một object sẵn sàng gửi. */
export interface WireObject {
  readonly kind: 'blob' | 'tree' | 'commit';
  readonly body: string;
  readonly hash: string;
}

/** Một layer trong cây. */
export interface LayerSpec {
  readonly name: string;
  readonly props?: Record<string, string>;
  readonly objects: ReadonlyArray<readonly [string, string]>;
}

/** Dựng cây từ danh sách layer. */
export function buildTree(layers: readonly LayerSpec[]): {
  objects: WireObject[];
  rootHash: string;
} {
  const objects: WireObject[] = [];
  const rootLayers: Array<[string, string]> = [];

  const sortedLayers = [...layers].sort((a, b) => (layerKey(a.name) < layerKey(b.name) ? -1 : 1));

  for (const layer of sortedLayers) {
    const byBucket = new Map<string, Array<readonly [string, string]>>();
    for (const entry of layer.objects) {
      const prefix = entry[0].slice(0, 2);
      const list = byBucket.get(prefix) ?? [];
      list.push(entry);
      byBucket.set(prefix, list);
    }

    const bucketEntries: Array<[string, string]> = [];
    for (const prefix of [...byBucket.keys()].sort()) {
      const list = [...(byBucket.get(prefix) ?? [])].sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const bucketBody = canonicalize({ objects: list, t: 'bucket', v: 1 });
      const bucketHash = hashObject('tree', bucketBody);
      objects.push({ kind: 'tree', body: bucketBody, hash: bucketHash });
      bucketEntries.push([prefix, bucketHash]);
    }

    const layerBody = canonicalize({
      buckets: bucketEntries,
      name: layer.name,
      props: layer.props ?? PROPS,
      t: 'layer',
      v: 1,
    });
    const layerHash = hashObject('tree', layerBody);
    objects.push({ kind: 'tree', body: layerBody, hash: layerHash });
    rootLayers.push([layerKey(layer.name), layerHash]);
  }

  const rootBody = canonicalize({ layers: rootLayers, t: 'root', v: 1 });
  const rootHash = hashObject('tree', rootBody);
  objects.push({ kind: 'tree', body: rootBody, hash: rootHash });

  return { objects, rootHash };
}

/** Kết quả dựng lịch sử mẫu. */
export interface SampleHistory {
  /** Mã băm từng commit, theo thứ tự tạo. */
  readonly commits: string[];
  /** Commit đầu của nhánh `main`. */
  readonly main: string;
  /** Commit đầu của nhánh `feature`. */
  readonly feature: string;
  /** Commit merge. */
  readonly merge: string;
  /** Mã băm blob của từng object (theo oid). */
  readonly blobs: Record<string, string>;
}

/**
 * Dựng lịch sử mẫu trong repo (đã đăng nhập).
 *
 * ```text
 *   c1: them A (layer A)
 *   c2: them B (layer A)
 *   c3: sua A
 *   c4: xoa B
 *   c5: them C (layer B)      <- nhanh `feature`, cha = c2
 *   c6: sua C
 *   c7: merge feature vao main  (cha = [c4, c6])
 *   c8: them D (layer B)
 * ```
 */
export async function buildSampleHistory(
  app: Express,
  cookie: string,
  authorId: number,
): Promise<SampleHistory> {
  const commits: string[] = [];
  const blobs: Record<string, string> = {};

  const blobA = blobOf(lineEntity(0, 0, 10, 0));
  const blobA2 = blobOf(circleEntity(5, 5, 2));
  const blobB = blobOf(textEntity(1, 1, 'chu'));
  const blobC = blobOf(lineEntity(0, 0, 1, 1));
  const blobC2 = blobOf(lineEntity(1, 1, 2, 2));
  const blobD = blobOf(pointEntity(3, 3));
  blobs[OIDS.a] = blobA.hash;
  blobs[OIDS.b] = blobB.hash;
  blobs[OIDS.c] = blobC.hash;
  blobs[OIDS.d] = blobD.hash;
  const blobA2Hash = blobA2.hash;
  const blobC2Hash = blobC2.hash;
  const allBlobs = [blobA, blobA2, blobB, blobC, blobC2, blobD];

  const send = async (
    layers: readonly LayerSpec[],
    parents: readonly string[],
    message: string,
  ): Promise<string> => {
    const tree = buildTree(layers);
    const commitBody = canonicalize({
      author: { id: authorId, name: 'Chu' },
      message,
      parents: [...parents],
      time: '2026-10-16T09:00:00Z',
      tree: tree.rootHash,
      v: 1,
    });
    const commitHash = hashObject('commit', commitBody);

    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/objects')
      .set('Cookie', cookie)
      .send({
        objects: [
          ...allBlobs.map((blob) => ({ kind: 'blob', body: blob.body, hash: blob.hash })),
          ...tree.objects,
          { kind: 'commit', body: commitBody, hash: commitHash },
        ],
      });
    if (response.status !== 200) {
      throw new Error(`nap commit that bai: ${response.status} ${JSON.stringify(response.body)}`);
    }
    commits.push(commitHash);
    return commitHash;
  };

  const layerA = (objects: ReadonlyArray<readonly [string, string]>): LayerSpec[] => [
    { name: 'A', objects },
  ];

  const c1 = await send(layerA([[OIDS.a, blobs[OIDS.a] as string]]), [], 'c1 them A');
  const c2 = await send(
    layerA([
      [OIDS.a, blobs[OIDS.a] as string],
      [OIDS.b, blobs[OIDS.b] as string],
    ]),
    [c1],
    'c2 them B',
  );
  const c3 = await send(
    layerA([
      [OIDS.a, blobA2Hash],
      [OIDS.b, blobs[OIDS.b] as string],
    ]),
    [c2],
    'c3 sua A',
  );
  const c4 = await send(
    layerA([[OIDS.a, blobA2Hash]]),
    [c3],
    'c4 xoa B',
  );
  const c5 = await send(
    [
      { name: 'A', objects: [[OIDS.a, blobA2Hash]] },
      { name: 'B', objects: [[OIDS.c, blobs[OIDS.c] as string]] },
    ],
    [c2],
    'c5 them C o layer B',
  );
  const c6 = await send(
    [
      { name: 'A', objects: [[OIDS.a, blobA2Hash]] },
      { name: 'B', objects: [[OIDS.c, blobC2Hash]] },
    ],
    [c5],
    'c6 sua C',
  );
  const merge = await send(
    [
      { name: 'A', objects: [[OIDS.a, blobA2Hash]] },
      { name: 'B', objects: [[OIDS.c, blobC2Hash]] },
    ],
    [c4, c6],
    'c7 merge feature vao main',
  );
  const c8 = await send(
    [
      { name: 'A', objects: [[OIDS.a, blobA2Hash]] },
      { name: 'B', objects: [[OIDS.c, blobC2Hash]] },
      { name: 'C', objects: [[OIDS.d, blobs[OIDS.d] as string]] },
    ],
    [merge],
    'c8 them D o layer C',
  );

  return { commits, main: c8, feature: c6, merge, blobs };
}

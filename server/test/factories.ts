/**
 * Dựng object hợp lệ bằng chính `core-ts` (không tự viết lại chuẩn hóa/hash).
 */

import {
  buildTree,
  canonicalize,
  entityToBlob,
  hashObject,
  type ObjectKind,
  type Snapshot,
} from '@cadgit/core';

/** Một object sẵn sàng gửi lên server. */
export interface FactoryObject {
  readonly hash: string;
  readonly kind: ObjectKind;
  readonly body: string;
}

/** Tạo blob từ một entity working tree. */
export function blobObject(entity: unknown, oid: string): FactoryObject {
  const { body, hash } = entityToBlob(entity as never);
  void oid;
  return { hash, kind: 'blob', body };
}

/** Tạo blob từ entity, dùng hash làm `oid` (oid = hash blob trong ví dụ này). */
export function blobOf(entity: unknown): FactoryObject {
  const { body, hash } = entityToBlob(entity as never);
  return { hash, kind: 'blob', body };
}

/** Tạo mọi object cây (bucket, layer tree, root) từ một snapshot. */
export function treeObjects(snapshot: Snapshot): FactoryObject[] {
  const built = buildTree(snapshot);
  return built.objects.map((object) => ({
    hash: object.hash,
    kind: 'tree' as const,
    body: object.body,
  }));
}

/** Thân commit chuẩn hóa. */
export function commitBody(input: {
  readonly authorId: number;
  readonly authorName: string;
  readonly message: string;
  readonly parents: readonly string[];
  readonly tree: string;
  readonly time?: string;
}): string {
  return canonicalize({
    author: { id: input.authorId, name: input.authorName },
    message: input.message,
    parents: [...input.parents],
    time: input.time ?? '2026-10-16T09:00:00Z',
    tree: input.tree,
    v: 1,
  });
}

/** Tạo object commit. */
export function commitObject(input: {
  readonly authorId: number;
  readonly authorName: string;
  readonly message: string;
  readonly parents: readonly string[];
  readonly tree: string;
  readonly time?: string;
}): FactoryObject {
  const body = commitBody(input);
  return { hash: hashObject('commit', body), kind: 'commit', body };
}

/** Một entity Line đơn giản. */
export function lineEntity(x1: number, y1: number, x2: number, y2: number): unknown {
  return {
    type: 'Line',
    geom: { start: [x1, y1, 0], end: [x2, y2, 0] },
    props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  };
}

/** Một entity Point. */
export function pointEntity(x: number, y: number): unknown {
  return {
    type: 'Point',
    geom: { position: [x, y, 0] },
    props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  };
}

/** Một entity Text. */
export function textEntity(x: number, y: number, text: string): unknown {
  return {
    type: 'Text',
    geom: { position: [x, y, 0], height: 2.5, rotation: 0, contents: text, style: 'standard' },
    props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  };
}

/** Một entity Circle. */
export function circleEntity(x: number, y: number, radius: number): unknown {
  return {
    type: 'Circle',
    geom: { center: [x, y, 0], radius },
    props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
  };
}

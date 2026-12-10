/**
 * So sánh hai snapshot hoặc hai cây (`spec/protocol.md` §7).
 *
 * ```
 * changes:      [{"oid", "change": "add"|"delete"|"modify"|"move",
 *                 "oldLayer": KEY|null, "newLayer": KEY|null,
 *                 "oldBlob": hash|null, "newBlob": hash|null}, …]
 * layerChanges: [{"layer": KEY, "change": "add"|"modify",
 *                 "old": info|null, "new": info}, …]
 * ```
 *
 * `diffSnapshots` so trực tiếp hai snapshot. `diffTrees` là bản **tăng dần**:
 * nó bỏ qua mọi nhánh cây có cùng mã băm (root, layer tree, bucket), nên sửa
 * một object trong cây rất lớn chỉ nạp vài object.
 */

import { compareCodePoints } from './canonical.js';
import { flatten, readBucket, readLayer, readRoot, type ObjectLoader } from './tree.js';
import type { LayerInfo, Snapshot } from './snapshot.js';

/** Loại thay đổi của một object. */
export type ChangeKind = 'add' | 'delete' | 'modify' | 'move';

/** Một thay đổi của object. */
export interface Change {
  readonly oid: string;
  readonly change: ChangeKind;
  readonly oldLayer: string | null;
  readonly newLayer: string | null;
  readonly oldBlob: string | null;
  readonly newBlob: string | null;
}

/**
 * Một thay đổi của layer.
 *
 * `spec/protocol.md` §7 chỉ có `add` và `modify`: layer bị xoá không được ghi
 * trong `layerChanges`.
 */
export interface LayerChange {
  readonly layer: string;
  readonly change: 'add' | 'modify';
  readonly old: LayerInfo | null;
  readonly new: LayerInfo;
}

/** Kết quả so sánh. */
export interface DiffResult {
  readonly changes: Change[];
  readonly layerChanges: LayerChange[];
}

function sameLayerInfo(a: LayerInfo, b: LayerInfo): boolean {
  if (a.name !== b.name) return false;
  if (a.props.color !== b.props.color) return false;
  if (a.props.linetype !== b.props.linetype) return false;
  if (a.props.lineweight !== b.props.lineweight) return false;
  return (a.props.description ?? '') === (b.props.description ?? '');
}

function layerInfoFrom(name: string, props: Readonly<Record<string, string>>): LayerInfo {
  const description = props.description;
  const base = {
    color: props.color ?? '',
    linetype: props.linetype ?? '',
    lineweight: props.lineweight ?? '',
  };
  return description === undefined
    ? { name, props: base }
    : { name, props: { ...base, description } };
}

function classify(
  oid: string,
  oldObject: { layer: string; blob: string } | undefined,
  newObject: { layer: string; blob: string } | undefined,
): Change | undefined {
  if (oldObject === undefined && newObject !== undefined) {
    return {
      oid,
      change: 'add',
      oldLayer: null,
      newLayer: newObject.layer,
      oldBlob: null,
      newBlob: newObject.blob,
    };
  }
  if (oldObject !== undefined && newObject === undefined) {
    return {
      oid,
      change: 'delete',
      oldLayer: oldObject.layer,
      newLayer: null,
      oldBlob: oldObject.blob,
      newBlob: null,
    };
  }
  if (oldObject === undefined || newObject === undefined) return undefined;

  if (oldObject.blob !== newObject.blob) {
    // Đổi nội dung, kể cả khi đổi cả layer: vẫn là "modify".
    return {
      oid,
      change: 'modify',
      oldLayer: oldObject.layer,
      newLayer: newObject.layer,
      oldBlob: oldObject.blob,
      newBlob: newObject.blob,
    };
  }
  if (oldObject.layer !== newObject.layer) {
    return {
      oid,
      change: 'move',
      oldLayer: oldObject.layer,
      newLayer: newObject.layer,
      oldBlob: oldObject.blob,
      newBlob: newObject.blob,
    };
  }
  return undefined;
}

/**
 * So sánh hai snapshot (`spec/protocol.md` §7).
 */
export function diffSnapshots(from: Snapshot, to: Snapshot): DiffResult {
  const oids = new Set([...Object.keys(from.objects), ...Object.keys(to.objects)]);
  const changes: Change[] = [];
  for (const oid of [...oids].sort(compareCodePoints)) {
    const change = classify(oid, from.objects[oid], to.objects[oid]);
    if (change !== undefined) changes.push(change);
  }

  const layerKeys = new Set([...Object.keys(from.layers), ...Object.keys(to.layers)]);
  const layerChanges: LayerChange[] = [];
  for (const key of [...layerKeys].sort(compareCodePoints)) {
    const oldInfo = from.layers[key];
    const newInfo = to.layers[key];
    if (newInfo === undefined) continue; // layer bị xoá: §7 không có "delete"
    if (oldInfo === undefined) {
      layerChanges.push({ layer: key, change: 'add', old: null, new: newInfo });
    } else if (!sameLayerInfo(oldInfo, newInfo)) {
      layerChanges.push({ layer: key, change: 'modify', old: oldInfo, new: newInfo });
    }
  }

  return { changes, layerChanges };
}

/**
 * So sánh hai cây, **tăng dần** (`spec/protocol.md` §3 bước 6c và §7).
 *
 * `from` = null nghĩa là cây rỗng (commit gốc), mọi thứ đều là `add`.
 *
 * Vì một thay đổi thành phần luôn làm đổi mã băm của bucket chứa nó, nên mọi
 * object bị thêm, xoá, sửa hay chuyển layer đều nằm trong các bucket đã đổi ở
 * cả hai phía. Vì vậy chỉ cần nạp các nhánh đã đổi là đủ để kết luận giống hệt
 * `diffSnapshots(flatten(from), flatten(to))`.
 */
export function diffTrees(from: string | null, to: string, load: ObjectLoader): DiffResult {
  if (from === null) {
    const snapshot = flatten(to, load);
    return diffSnapshots({ layers: {}, objects: {} }, snapshot);
  }
  if (from === to) {
    return { changes: [], layerChanges: [] };
  }

  const parentRoot = readRoot(from, load);
  const nextRoot = readRoot(to, load);

  const parentLayers = new Map(parentRoot.layers.map(([key, hash]) => [key, hash]));
  const nextLayers = new Map(nextRoot.layers.map(([key, hash]) => [key, hash]));

  const parentSide = new Map<string, { layer: string; blob: string }>();
  const nextSide = new Map<string, { layer: string; blob: string }>();
  const layerChanges: LayerChange[] = [];

  const layerKeys = new Set([...parentLayers.keys(), ...nextLayers.keys()]);
  for (const key of [...layerKeys].sort(compareCodePoints)) {
    const parentHash = parentLayers.get(key);
    const nextHash = nextLayers.get(key);

    // Nhánh cây có cùng mã băm: bỏ qua, không nạp.
    if (parentHash === nextHash) continue;

    const parentLayer = parentHash !== undefined ? readLayer(parentHash, load) : undefined;
    const nextLayer = nextHash !== undefined ? readLayer(nextHash, load) : undefined;

    if (nextLayer !== undefined) {
      const newInfo = layerInfoFrom(nextLayer.name, nextLayer.props);
      if (parentLayer === undefined) {
        layerChanges.push({ layer: key, change: 'add', old: null, new: newInfo });
      } else {
        const oldInfo = layerInfoFrom(parentLayer.name, parentLayer.props);
        if (!sameLayerInfo(oldInfo, newInfo)) {
          layerChanges.push({ layer: key, change: 'modify', old: oldInfo, new: newInfo });
        }
      }
    }

    const parentBuckets = new Map((parentLayer?.buckets ?? []).map(([k, h]) => [k, h]));
    const nextBuckets = new Map((nextLayer?.buckets ?? []).map(([k, h]) => [k, h]));
    const bucketKeys = new Set([...parentBuckets.keys(), ...nextBuckets.keys()]);

    for (const bucketKey of [...bucketKeys].sort(compareCodePoints)) {
      const parentBucketHash = parentBuckets.get(bucketKey);
      const nextBucketHash = nextBuckets.get(bucketKey);
      if (parentBucketHash === nextBucketHash) continue;

      const parentBucket =
        parentBucketHash !== undefined ? readBucket(parentBucketHash, load) : undefined;
      const nextBucket = nextBucketHash !== undefined ? readBucket(nextBucketHash, load) : undefined;

      for (const [oid, blob] of parentBucket?.objects ?? []) {
        parentSide.set(oid, { layer: key, blob });
      }
      for (const [oid, blob] of nextBucket?.objects ?? []) {
        nextSide.set(oid, { layer: key, blob });
      }
    }
  }

  const oids = new Set([...parentSide.keys(), ...nextSide.keys()]);
  const changes: Change[] = [];
  for (const oid of [...oids].sort(compareCodePoints)) {
    const change = classify(oid, parentSide.get(oid), nextSide.get(oid));
    if (change !== undefined) changes.push(change);
  }

  return { changes, layerChanges: layerChanges.sort((a, b) => compareCodePoints(a.layer, b.layer)) };
}

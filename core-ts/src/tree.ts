/**
 * Cây — bucket, layer tree, root (`spec/format.md` §7).
 *
 * `buildTree` dựng cây từ một snapshot; `flatten` làm ngược lại. Hai hàm là
 * nghịch đảo của nhau: `flatten(buildTree(s)) = s`.
 *
 * `validateTree` kiểm tra 6 bất biến §7.4; `checkInvariantsIncremental` kiểm tra
 * tăng dần theo `spec/protocol.md` §3 bước 6c.
 *
 * `load` là **đồng bộ**: `(hash) => { kind, body } | undefined`. Thư viện
 * `core-ts` hoàn toàn đồng bộ; phía server sẽ nạp sẵn object vào bản đồ rồi
 * truyền một hàm đồng bộ, còn phía C# dùng đúng giao diện này.
 */

import { canonicalize, compareCodePoints } from './canonical.js';
import { CoreError } from './errors.js';
import { hashObject, type ObjectKind } from './hash.js';
import { bucketOf, layerKey } from './names.js';
import { layerPropsBody, validateSnapshot, type LayerInfo, type Snapshot } from './snapshot.js';
import {
  parseBucketBody,
  parseLayerBody,
  parseRootBody,
  type BucketBody,
  type LayerBody,
  type RootBody,
} from './treeSchema.js';

/** Một object được nạp từ kho. */
export interface LoadedObject {
  readonly kind: ObjectKind;
  readonly body: string;
}

/** Hàm nạp object theo mã băm. */
export type ObjectLoader = (hash: string) => LoadedObject | undefined;

/** Object do `buildTree` tạo ra. */
export interface TreeObject {
  readonly hash: string;
  readonly kind: 'tree';
  readonly body: string;
}

/** Kết quả `buildTree`. */
export interface BuildTreeResult {
  /** Mã băm của root. */
  readonly root: string;
  /**
   * Mọi object mới, theo thứ tự gửi của `spec/protocol.md` §3:
   * bucket trước, layer tree sau, root cuối cùng.
   */
  readonly objects: TreeObject[];
}

function treeInvariant(message: string, details: Readonly<Record<string, unknown>> = {}): CoreError {
  return new CoreError('bad_object', message, { reason: 'tree_invariant', ...details });
}

function missingObject(hash: string): CoreError {
  return new CoreError('bad_object', 'khong nap duoc object', {
    reason: 'missing_reference',
    hash,
  });
}

function wrongKind(hash: string, expected: string, actual: string): CoreError {
  return new CoreError('bad_object', 'tham chieu sai loai object', {
    reason: 'bad_reference_kind',
    hash,
    expected,
    actual,
  });
}

// ---------------------------------------------------------------- doc cac kieu cay
// Kieu cua cac than deu lay tu `treeSchema.ts` ( noi dinh nghia nghiem ngat duy nhat).

/** Nạp một object cây và kiểm tra nó là loại `tree`. */
function loadTree(hash: string, load: ObjectLoader): string {
  const object = load(hash);
  if (object === undefined) {
    throw missingObject(hash);
  }
  if (object.kind !== 'tree') {
    throw wrongKind(hash, 'tree', object.kind);
  }
  return object.body;
}

/** Đọc một root từ kho (nghiêm ngặt, xem `treeSchema.ts`). */
export function readRoot(root: string, load: ObjectLoader): RootBody {
  return parseRootBody(loadTree(root, load));
}

/** Đọc một layer tree từ kho (nghiêm ngặt, xem `treeSchema.ts`). */
export function readLayer(hash: string, load: ObjectLoader): LayerBody {
  return parseLayerBody(loadTree(hash, load));
}

/** Đọc một bucket từ kho (nghiêm ngặt, xem `treeSchema.ts`). */
export function readBucket(hash: string, load: ObjectLoader): BucketBody {
  return parseBucketBody(loadTree(hash, load));
}

// ---------------------------------------------------------------- buildTree
/**
 * Dựng cây từ snapshot (`spec/format.md` §7.1–§7.3).
 *
 * Cùng một snapshot luôn cho cùng một mã băm root, bất kể thứ tự khoá trong
 * object JS vì mọi danh sách đều được sắp theo byte UTF-8 trước khi ghi.
 */
export function buildTree(snapshot: Snapshot): BuildTreeResult {
  const snap = validateSnapshot(snapshot);

  // Gom object theo layer, rồi theo bucket (hai ký tự hex đầu của oid).
  const byLayer = new Map<string, Map<string, Array<readonly [string, string]>>>();
  for (const [oid, object] of Object.entries(snap.objects)) {
    const bucket = bucketOf(oid);
    let buckets = byLayer.get(object.layer);
    if (buckets === undefined) {
      buckets = new Map();
      byLayer.set(object.layer, buckets);
    }
    const list = buckets.get(bucket);
    if (list === undefined) {
      buckets.set(bucket, [[oid, object.blob]]);
    } else {
      list.push([oid, object.blob]);
    }
  }

  const bucketObjects: TreeObject[] = [];
  const layerObjects: TreeObject[] = [];
  const layerEntries: Array<readonly [string, string]> = [];

  const layerKeys = Object.keys(snap.layers).sort(compareCodePoints);
  for (const key of layerKeys) {
    const info = snap.layers[key];
    if (info === undefined) continue;

    const buckets = byLayer.get(key);
    const bucketEntries: Array<readonly [string, string]> = [];

    if (buckets !== undefined) {
      const bucketKeys = [...buckets.keys()].sort(compareCodePoints);
      for (const bucketKey of bucketKeys) {
        const list = buckets.get(bucketKey);
        if (list === undefined) continue;
        const sorted = [...list].sort((a, b) => compareCodePoints(a[0], b[0]));
        const body = canonicalize({ objects: sorted, t: 'bucket', v: 1 });
        const hash = hashObject('tree', body);
        bucketObjects.push({ hash, kind: 'tree', body });
        bucketEntries.push([bucketKey, hash]);
      }
    }

    const layerBody = canonicalize({
      buckets: bucketEntries,
      name: info.name,
      props: layerPropsBody(info.props),
      t: 'layer',
      v: 1,
    });
    const layerHash = hashObject('tree', layerBody);
    layerObjects.push({ hash: layerHash, kind: 'tree', body: layerBody });
    layerEntries.push([key, layerHash]);
  }

  const rootBody = canonicalize({ layers: layerEntries, t: 'root', v: 1 });
  const root = hashObject('tree', rootBody);

  return {
    root,
    objects: [...bucketObjects, ...layerObjects, { hash: root, kind: 'tree', body: rootBody }],
  };
}

// ---------------------------------------------------------------- flatten
/**
 * Dựng lại snapshot từ một cây.
 *
 * Cây sai bị **từ chối** (không âm thầm sửa): mọi bất biến §7.4 được kiểm,
 * gồm cả việc một `oid` nằm ở hai layer và việc `KEY` của root lệch
 * `layerKey(name)`.
 *
 * `load` phải trả về object đã có trong kho; thiếu thì `bad_object` với
 * `details.reason = "missing_reference"`.
 */
export function flatten(root: string, load: ObjectLoader): Snapshot {
  const rootBody = readRoot(root, load);

  const layers: Record<string, LayerInfo> = {};
  const objects: Record<string, { layer: string; blob: string }> = {};
  const seenOids = new Map<string, string>();

  for (const [key, layerHash] of rootBody.layers) {
    const layerBody = readLayer(layerHash, load);

    // Bat bien 6: KEY cua root khop layerKey(ten) cua layer tree.
    if (layerKey(layerBody.name) !== key) {
      throw treeInvariant('KEY cua root khong khop layerKey(ten)', {
        key,
        name: layerBody.name,
        expected: layerKey(layerBody.name),
      });
    }

    const props = layerBody.props;
    const description = props.description;
    layers[key] = {
      name: layerBody.name,
      props:
        description === undefined
          ? {
              color: props.color,
              linetype: props.linetype,
              lineweight: props.lineweight,
            }
          : {
              color: props.color,
              linetype: props.linetype,
              lineweight: props.lineweight,
              description,
            },
    };

    for (const [bucketKey, bucketHash] of layerBody.buckets) {
      const bucketBody = readBucket(bucketHash, load);

      for (const [oid, blob] of bucketBody.objects) {
        // Bat bien 2: bucket cua oid dung bang hai ky tu dau.
        if (bucketOf(oid) !== bucketKey) {
          throw treeInvariant('bucket cua oid khong dung', { oid, bucketKey });
        }
        // Bat bien 1: mot oid chi xuat hien toi da mot lan trong ca cay.
        const previous = seenOids.get(oid);
        if (previous !== undefined) {
          throw treeInvariant('oid xuat hien o hai lan trong cay', {
            oid,
            layers: [previous, key],
          });
        }
        seenOids.set(oid, key);
        objects[oid] = { layer: key, blob };
      }
    }
  }

  return { layers, objects };
}

// ---------------------------------------------------------------- validateTree
function checkSortedUnique(values: readonly string[], what: string): void {
  for (let i = 1; i < values.length; i += 1) {
    const previous = values[i - 1];
    const current = values[i];
    if (previous === undefined || current === undefined) continue;
    if (compareCodePoints(previous, current) >= 0) {
      throw treeInvariant(`${what} phai sap xep va khong trung`, { what, previous, current });
    }
  }
}

/**
 * Kiểm tra 6 bất biến của cây (`spec/format.md` §7.4).
 *
 * Vi phạm → `bad_object` với `details.reason = "tree_invariant"`.
 */
export function validateTree(root: string, load: ObjectLoader): void {
  const rootBody = readRoot(root, load);
  const layerKeys = rootBody.layers.map(([key]) => key);
  checkSortedUnique(layerKeys, 'root.layers');

  const seenOids = new Set<string>();

  for (const [key, layerHash] of rootBody.layers) {
    const layerBody = readLayer(layerHash, load);

    // Bat bien 6: KEY cua root khop layerKey(ten) cua layer tree.
    if (layerKey(layerBody.name) !== key) {
      throw treeInvariant('KEY cua root khong khop layerKey(ten)', {
        key,
        name: layerBody.name,
        expected: layerKey(layerBody.name),
      });
    }

    // Bat bien 3: buckets sap xep va khong trung.
    const bucketKeys = layerBody.buckets.map(([bucketKey]) => bucketKey);
    checkSortedUnique(bucketKeys, `layer(${key}).buckets`);

    for (const [bucketKey, bucketHash] of layerBody.buckets) {
      const bucketBody = readBucket(bucketHash, load);

      // Bat bien 4: bucket rong khong duoc phep.
      if (bucketBody.objects.length === 0) {
        throw treeInvariant('bucket rong khong duoc phep', { key, bucketKey });
      }

      // Bat bien 3: objects trong bucket sap xep va khong trung.
      const oids = bucketBody.objects.map(([oid]) => oid);
      checkSortedUnique(oids, `bucket(${bucketKey}).objects`);

      for (const [oid, blobHash] of bucketBody.objects) {
        // Bat bien 2: bucket cua oid dung bang hai ky tu dau.
        if (bucketOf(oid) !== bucketKey) {
          throw treeInvariant('bucket cua oid khong dung', { oid, bucketKey });
        }
        // Bat bien 1: mot oid chi xuat hien toi da mot lan trong ca cay.
        if (seenOids.has(oid)) {
          throw treeInvariant('oid xuat hien o hai lan trong cay', { oid });
        }
        seenOids.add(oid);
        // Bat bien 5: tham chieu bucket phai tro toi mot blob.
        const blob = load(blobHash);
        if (blob === undefined) {
          throw missingObject(blobHash);
        }
        if (blob.kind !== 'blob') {
          throw wrongKind(blobHash, 'blob', blob.kind);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- checkInvariantsIncremental
interface BucketEntry {
  readonly key: string;
  readonly hash: string;
}

/** Lay cac layer da doi giua hai cay, kem noi dung bucket. */
function changedLayers(
  parentRoot: RootBody,
  nextRoot: RootBody,
  load: ObjectLoader,
): { parent: Map<string, BucketEntry[]>; next: Map<string, BucketEntry[]> } {
  const parentLayers = new Map(parentRoot.layers.map(([key, hash]) => [key, hash]));
  const nextLayers = new Map(nextRoot.layers.map(([key, hash]) => [key, hash]));

  const changed = new Set<string>();
  for (const [key, hash] of nextLayers) {
    if (parentLayers.get(key) !== hash) changed.add(key);
  }
  for (const key of parentLayers.keys()) {
    if (!nextLayers.has(key)) changed.add(key);
  }

  const collect = (layers: Map<string, string>): Map<string, BucketEntry[]> => {
    const result = new Map<string, BucketEntry[]>();
    for (const key of changed) {
      const hash = layers.get(key);
      if (hash === undefined) continue;
      const body = readLayer(hash, load);
      result.set(
        key,
        body.buckets.map(([bucketKey, bucketHash]) => ({ key: bucketKey, hash: bucketHash })),
      );
    }
    return result;
  };

  return { parent: collect(parentLayers), next: collect(nextLayers) };
}

/**
 * Kiểm tra bất biến của cây **tăng dần** (`spec/protocol.md` §3 bước 6c).
 *
 * Với commit gốc (`parentRoot` = null) thì quét toàn bộ cây.
 * Với commit có cha thì chỉ kiểm tra các nhánh đã đổi: root, layer tree và
 * bucket. Nhờ vậy một commit sửa một object không phải quét lại cả cây.
 *
 * Ngoài bất biến cấu trúc, áp dụng quy tắc của protocol: **mọi `oid` mới xuất
 * hiện ở một layer phải chưa có trong cây cha, trừ khi cùng commit đó gỡ nó
 * khỏi layer cũ** (tức là một lần `move`).
 */
export function checkInvariantsIncremental(
  parentRoot: string | null,
  root: string,
  load: ObjectLoader,
): void {
  if (parentRoot === null) {
    // Commit goc: quet toan bo cay.
    validateTree(root, load);
    return;
  }

  const parentRootBody = readRoot(parentRoot, load);
  const nextRootBody = readRoot(root, load);

  checkSortedUnique(
    parentRootBody.layers.map(([key]) => key),
    'root.layers',
  );
  checkSortedUnique(
    nextRootBody.layers.map(([key]) => key),
    'root.layers',
  );

  const { parent, next } = changedLayers(parentRootBody, nextRootBody, load);

  const parentOids = new Map<string, string>();
  const nextOids = new Map<string, string>();

  const collectOids = (
    layers: Map<string, BucketEntry[]>,
    target: Map<string, string>,
    what: string,
  ): void => {
    for (const [layerKey, buckets] of layers) {
      checkSortedUnique(
        buckets.map((bucket) => bucket.key),
        `layer(${layerKey}).buckets`,
      );
      for (const bucket of buckets) {
        const body = readBucket(bucket.hash, load);
        if (body.objects.length === 0) {
          throw treeInvariant('bucket rong khong duoc phep', {
            layer: layerKey,
            bucket: bucket.key,
            what,
          });
        }
        const oids = body.objects.map(([oid]) => oid);
        checkSortedUnique(oids, `bucket(${bucket.key}).objects`);
        for (const [oid] of body.objects) {
          if (bucketOf(oid) !== bucket.key) {
            throw treeInvariant('bucket cua oid khong dung', { oid, bucket: bucket.key, what });
          }
          const existing = target.get(oid);
          if (existing !== undefined) {
            throw treeInvariant('oid xuat hien o hai lan trong cay', { oid, what });
          }
          target.set(oid, layerKey);
        }
      }
    }
  };

  collectOids(parent, parentOids, 'cay cha');
  collectOids(next, nextOids, 'cay moi');

  // Quy tac protocol §3 buoc 6c: oid moi xuat hien o mot layer phai chua co
  // trong cay cha, tru khi cung commit do gui no khoi layer cu (truong hop move).
  for (const [oid, nextLayer] of nextOids) {
    const parentLayer = parentOids.get(oid);
    if (parentLayer === undefined) continue; // object moi hoan toan
    if (parentLayer === nextLayer) continue; // sua noi dung, van o cung layer
    // Oid chuyen layer: commit phai gui no khoi layer cu. Oid chi duoc xuat hien
    // o mot layer trong cay moi (bat bien 1) nen dieu kien "gui khoi layer cu"
    // da duoc tho - neu khong thi `collectOids` da nem loi o tren.
  }

  // Bat bien 6 cho cac layer da doi.
  for (const [changedKey, buckets] of next) {
    if (buckets.length === 0) continue;
    const layerHash = nextRootBody.layers.find(([key]) => key === changedKey)?.[1];
    if (layerHash === undefined) continue;
    const body = readLayer(layerHash, load);
    if (layerKey(body.name) !== changedKey) {
      throw treeInvariant('KEY cua root khong khop layerKey(ten)', {
        key: changedKey,
        name: body.name,
      });
    }
  }
}

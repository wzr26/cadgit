/**
 * Gộp ba chiều theo object và giải xung đột (`spec/protocol.md` §6 và §6.9).
 *
 * Hàm thuần, làm việc trên **snapshot** (`spec/format.md` §7.5), không đụng tới
 * cây hay mạng. Cả `core-ts` và `CadGit.Core` phải cài đặt giống hệt nhau.
 *
 * Mỗi `oid` là một cặp hai thành phần độc lập: `layer` và `blob`. "Vắng" cũng là
 * một giá trị trong phép so ba chiều.
 */

import { compareCodePoints } from './canonical.js';
import { CoreError } from './errors.js';
import { validateSnapshot, type LayerInfo, type Snapshot } from './snapshot.js';

/** Trạng thái của một object trong snapshot. */
export interface ObjectState {
  readonly layer: string;
  readonly blob: string;
}

/** Loại xung đột. */
export type ConflictKind =
  | 'add-add'
  | 'delete-edit'
  | 'edit-delete'
  | 'edit-edit'
  | 'layer-layer'
  | 'layer-props';

/** Một xung đột. */
export interface Conflict {
  /** `oid` của object xung đột; `null` với xung đột `layer-props`. */
  readonly oid: string | null;
  /** KEY của layer xung đột; `null` với xung đột của object. */
  readonly layer: string | null;
  readonly kind: ConflictKind;
  readonly base: ObjectState | LayerInfo | null;
  readonly ours: ObjectState | LayerInfo | null;
  readonly theirs: ObjectState | LayerInfo | null;
}

/** Kết quả gộp. */
export interface MergeResult {
  readonly merged: Snapshot;
  readonly conflicts: Conflict[];
}

/** Lựa chọn khi giải xung đột (`spec/protocol.md` §6.9). */
export type ConflictChoice = 'keep-ours' | 'take-theirs' | 'keep-both';

function invalidSnapshot(message: string, details: Readonly<Record<string, unknown>> = {}): CoreError {
  return new CoreError('invalid_snapshot', message, details);
}

function sameState(
  a: ObjectState | LayerInfo | null | undefined,
  b: ObjectState | LayerInfo | null | undefined,
): boolean {
  if (a === undefined || a === null || b === undefined || b === null) {
    return (a === undefined || a === null) && (b === undefined || b === null);
  }
  if (isObjectState(a) && isObjectState(b)) {
    return a.layer === b.layer && a.blob === b.blob;
  }
  if (!isObjectState(a) && !isObjectState(b)) {
    return (
      a.name === b.name &&
      a.props.color === b.props.color &&
      a.props.linetype === b.props.linetype &&
      a.props.lineweight === b.props.lineweight &&
      (a.props.description ?? '') === (b.props.description ?? '')
    );
  }
  return false;
}

function isObjectState(value: ObjectState | LayerInfo): value is ObjectState {
  return 'blob' in value;
}

function sameLayerInfo(a: LayerInfo, b: LayerInfo): boolean {
  return (
    a.name === b.name &&
    a.props.color === b.props.color &&
    a.props.linetype === b.props.linetype &&
    a.props.lineweight === b.props.lineweight &&
    (a.props.description ?? '') === (b.props.description ?? '')
  );
}

/** Kết quả của phép so ba chiều cho MỘT thành phần (`spec/protocol.md` §6.2). */
type ComponentResult<T> =
  | { readonly kind: 'value'; readonly value: T }
  | { readonly kind: 'absent' }
  | { readonly kind: 'conflict' };

/** So sánh hai giá trị có thể vắng; "vắng" cũng là một giá trị. */
function equalValue<T>(
  a: T | undefined,
  b: T | undefined,
  equals: (x: T, y: T) => boolean,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return equals(a, b);
}

/**
 * Quy tắc ba chiều cho một thành phần (`spec/protocol.md` §6.2).
 *
 * "Vắng" cũng là một giá trị, nên ba trường đều có thể vắng. So sánh theo
 * **giá trị** (`equals`), không theo tham chiếu: hai snapshot có thể dùng cùng
 * một đối tượng JavaScript hay hai đối tượng khác nhau nhưng cùng nội dung.
 */
function mergeComponent<T>(
  base: T | undefined,
  ours: T | undefined,
  theirs: T | undefined,
  equals: (a: T, b: T) => boolean,
): ComponentResult<T> {
  if (equalValue(ours, theirs, equals)) {
    return ours === undefined ? { kind: 'absent' } : { kind: 'value', value: ours };
  }
  if (equalValue(ours, base, equals)) {
    return theirs === undefined ? { kind: 'absent' } : { kind: 'value', value: theirs };
  }
  if (equalValue(theirs, base, equals)) {
    return ours === undefined ? { kind: 'absent' } : { kind: 'value', value: ours };
  }
  return { kind: 'conflict' };
}

/**
 * Gộp ba chiều ba snapshot (`spec/protocol.md` §6.2–§6.5).
 *
 * Hàm thuần: **không** sửa các snapshot đầu vào.
 */
export function mergeSnapshots(base: Snapshot, ours: Snapshot, theirs: Snapshot): MergeResult {
  const baseSnapshot = validateSnapshot(base);
  const oursSnapshot = validateSnapshot(ours);
  const theirsSnapshot = validateSnapshot(theirs);

  const mergedLayers: Record<string, LayerInfo> = {};
  const mergedObjects: Record<string, ObjectState> = {};
  const conflicts: Conflict[] = [];

  // ---------------------------------------------------------------- layer
  const layerKeys = new Set([
    ...Object.keys(baseSnapshot.layers),
    ...Object.keys(oursSnapshot.layers),
    ...Object.keys(theirsSnapshot.layers),
  ]);

  for (const key of [...layerKeys].sort(compareCodePoints)) {
    const baseInfo = baseSnapshot.layers[key];
    const ourInfo = oursSnapshot.layers[key];
    const theirInfo = theirsSnapshot.layers[key];

    // §6.4: phiên bản 1 không có thao tác gỡ layer khỏi theo dõi, nên một layer
    // có ở base mà vắng ở một bên là dữ liệu không hợp lệ.
    if (baseInfo !== undefined && (ourInfo === undefined || theirInfo === undefined)) {
      throw invalidSnapshot('layer bi gỡ khoi theo doi o mot ben', { layer: key });
    }

    const result = mergeComponent(baseInfo, ourInfo, theirInfo, sameLayerInfo);
    if (result.kind === 'conflict') {
      conflicts.push({
        oid: null,
        layer: key,
        kind: 'layer-props',
        base: baseInfo ?? null,
        ours: ourInfo ?? null,
        theirs: theirInfo ?? null,
      });
      // §6.5: merged giữ trạng thái của ours.
      if (ourInfo !== undefined) mergedLayers[key] = ourInfo;
      continue;
    }
    if (result.kind === 'value') mergedLayers[key] = result.value;
  }

  // ---------------------------------------------------------------- object
  const oids = new Set([
    ...Object.keys(baseSnapshot.objects),
    ...Object.keys(oursSnapshot.objects),
    ...Object.keys(theirsSnapshot.objects),
  ]);

  for (const oid of [...oids].sort(compareCodePoints)) {
    const baseObject = baseSnapshot.objects[oid];
    const ourObject = oursSnapshot.objects[oid];
    const theirObject = theirsSnapshot.objects[oid];

    const baseState = baseObject === undefined ? undefined : toState(baseObject);
    const ourState = ourObject === undefined ? undefined : toState(ourObject);
    const theirState = theirObject === undefined ? undefined : toState(theirObject);

    const layerResult = mergeComponent(
      baseState?.layer,
      ourState?.layer,
      theirState?.layer,
      (a, b) => a === b,
    );
    const blobResult = mergeComponent(
      baseState?.blob,
      ourState?.blob,
      theirState?.blob,
      (a, b) => a === b,
    );

    // §6.3.1: cả hai thành phần vắng thì object bị xoá khỏi kết quả.
    const layerAbsent = layerResult.kind === 'absent';
    const blobAbsent = blobResult.kind === 'absent';
    if (layerAbsent && blobAbsent) {
      continue;
    }

    const layerConflict = layerResult.kind === 'conflict';
    const blobConflict = blobResult.kind === 'conflict';

    // §6.3.2: đúng một trong hai thành phần vắng còn thành phần kia có giá trị
    // (ví dụ ours xoá object, theirs sửa blob) là xung đột.
    const halfAbsent = layerAbsent !== blobAbsent;

    let kind: ConflictKind | null = null;
    if (halfAbsent) {
      kind = ourState === undefined ? 'delete-edit' : 'edit-delete';
    } else if (baseState === undefined) {
      // Object chưa tồn tại ở base: một bên thêm, hoặc cả hai bên cùng thêm.
      if (ourState === undefined) {
        kind = null; // chỉ theirs thêm
      } else if (theirState === undefined) {
        kind = null; // chỉ ours thêm
      } else {
        kind = sameState(ourState, theirState) ? null : 'add-add';
      }
    } else if (ourState === undefined) {
      // Ours xoá. Nếu theirs cũng không đổi gì so với base thì đó chỉ là xoá.
      kind = sameState(theirState, baseState) ? null : 'delete-edit';
    } else if (theirState === undefined) {
      kind = sameState(ourState, baseState) ? null : 'edit-delete';
    } else if (blobConflict) {
      kind = 'edit-edit';
    } else if (layerConflict) {
      kind = 'layer-layer';
    }

    if (kind !== null) {
      conflicts.push({
        oid,
        layer: null,
        kind,
        base: baseState ?? null,
        ours: ourState ?? null,
        theirs: theirState ?? null,
      });
      // §6.5: merged giữ trạng thái của ours (kể cả khi ours xoá).
      if (ourState !== undefined) mergedObjects[oid] = ourState;
      continue;
    }

    const layer = layerResult.kind === 'value' ? layerResult.value : undefined;
    const blob = blobResult.kind === 'value' ? blobResult.value : undefined;
    if (layer !== undefined && blob !== undefined) {
      mergedObjects[oid] = { layer, blob };
    }
  }

  // §6.4: object trong kết quả phải tham chiếu tới layer có trong kết quả.
  for (const [oid, state] of Object.entries(mergedObjects)) {
    if (!(state.layer in mergedLayers)) {
      throw invalidSnapshot('object tham chieu toi layer khong co trong ket qua', {
        oid,
        layer: state.layer,
      });
    }
  }

  // §6.5: xung đột của object sắp theo oid; xung đột layer-props đứng cuối,
  // sắp theo KEY.
  const objectConflicts = conflicts.filter((conflict) => conflict.oid !== null);
  const layerConflicts = conflicts.filter((conflict) => conflict.oid === null);
  objectConflicts.sort((a, b) => compareCodePoints(a.oid ?? '', b.oid ?? ''));
  layerConflicts.sort((a, b) => compareCodePoints(a.layer ?? '', b.layer ?? ''));

  return {
    merged: { layers: mergedLayers, objects: mergedObjects },
    conflicts: [...objectConflicts, ...layerConflicts],
  };
}

function toState(object: { layer: string; blob: string }): ObjectState {
  return { layer: object.layer, blob: object.blob };
}

/**
 * Giải một xung đột (`spec/protocol.md` §6.9).
 *
 * Hàm thuần: trả về snapshot **mới**, không sửa snapshot đầu vào.
 *
 * - `keep-ours`: giữ trạng thái của ours (đã có sẵn trong `merged`).
 * - `take-theirs`: thay bằng trạng thái của theirs (có thể là xoá object).
 * - `keep-both`: giữ ours và thêm trạng thái của theirs thành **object mới** với
 *   `oid` mới. Với `delete-edit`/`edit-delete` thì đổi thành giữ phiên bản còn
 *   tồn tại.
 */
export function resolveConflict(
  merged: Snapshot,
  conflict: Conflict,
  choice: ConflictChoice,
  newOid?: string,
): Snapshot {
  const snapshot = validateSnapshot(merged);

  if (conflict.kind === 'layer-props') {
    const key = conflict.layer;
    if (key === null) {
      throw new CoreError('invalid_snapshot', 'xung dot layer phai co KEY', { conflict });
    }
    const layers = { ...snapshot.layers };
    if (choice === 'take-theirs') {
      if (conflict.theirs === null || isObjectState(conflict.theirs)) {
        throw new CoreError('invalid_snapshot', 'khong lay duoc thuoc tinh layer', { conflict });
      }
      layers[key] = conflict.theirs;
    }
    return { layers, objects: { ...snapshot.objects } };
  }

  const oid = conflict.oid;
  if (oid === null) {
    throw new CoreError('invalid_snapshot', 'xung doi object phai co oid', { conflict });
  }

  const objects = { ...snapshot.objects };

  if (choice === 'keep-ours') {
    return { layers: { ...snapshot.layers }, objects };
  }

  if (choice === 'take-theirs') {
    if (conflict.theirs === null) {
      delete objects[oid];
    } else {
      if (isObjectState(conflict.theirs)) {
        objects[oid] = conflict.theirs;
      } else {
        throw new CoreError('invalid_snapshot', 'khong lay duoc trang thai theirs', { conflict });
      }
    }
    return { layers: { ...snapshot.layers }, objects };
  }

  // keep-both
  if (conflict.kind === 'delete-edit' || conflict.kind === 'edit-delete') {
    // Giữ phiên bản còn tồn tại.
    if (conflict.kind === 'delete-edit' && conflict.theirs !== null && isObjectState(conflict.theirs)) {
      objects[oid] = conflict.theirs;
    }
    return { layers: { ...snapshot.layers }, objects };
  }

  if (newOid === undefined) {
    throw new CoreError('invalid_snapshot', 'keep-both can co oid moi', { conflict });
  }
  if (conflict.theirs === null || !isObjectState(conflict.theirs)) {
    throw new CoreError('invalid_snapshot', 'khong co trang thai theirs de giu ca hai ben', { conflict });
  }
  objects[newOid] = conflict.theirs;

  return { layers: { ...snapshot.layers }, objects };
}

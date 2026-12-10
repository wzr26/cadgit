/**
 * Snapshot — ảnh chụp của một bản vẽ ở một thời điểm (`spec/format.md` §7.5).
 *
 * ```
 * Snapshot = {
 *   "layers":  { "<KEY>": { "name": str, "props": {…} }, … },
 *   "objects": { "<oid>": { "layer": "<KEY>", "blob": "<hash>" }, … }
 * }
 * ```
 *
 * Snapshot là đơn vị đầu vào của merge (`spec/protocol.md` §6) và là đơn vị đo
 * cho diff (`spec/protocol.md` §7). Cả hai phía TypeScript và C# dùng cùng
 * định nghĩa này.
 */

import { z } from 'zod';

import { CoreError } from './errors.js';
import { HASH_PATTERN } from './names.js';
import {
  isLayerColor,
  isLayerLineweight,
  isLayerLinetype,
  isLayerName,
  isOid,
  layerKey,
} from './names.js';

/** Thuộc tính của chính layer (`spec/format.md` §4.3 và §7.2). */
export interface LayerProps {
  readonly color: string;
  readonly linetype: string;
  readonly lineweight: string;
  /** Mô tả, tối đa 255 ký tự. Bỏ hẳn nếu rỗng. */
  readonly description?: string;
}

/** Thông tin của một layer: tên hiển thị gốc và thuộc tính. */
export interface LayerInfo {
  readonly name: string;
  readonly props: LayerProps;
}

/** Vị trí của một object trong snapshot. */
export interface SnapshotObject {
  /** KEY của layer chứa object. */
  readonly layer: string;
  /** Mã băm blob của object. */
  readonly blob: string;
}

/** Ảnh chụp của bản vẽ. */
export interface Snapshot {
  /** Theo KEY của layer. */
  readonly layers: Readonly<Record<string, LayerInfo>>;
  /** Theo `oid` của object. */
  readonly objects: Readonly<Record<string, SnapshotObject>>;
}

const layerPropsSchema = z.object({
  color: z.string().refine(isLayerColor, { message: 'mau cua layer khong hop le' }),
  linetype: z.string().refine(isLayerLinetype, { message: 'linetype cua layer khong hop le' }),
  lineweight: z.string().refine(isLayerLineweight, { message: 'lineweight cua layer khong hop le' }),
  description: z.string().max(255, { message: 'description qua 255 ky tu' }).optional(),
});

const layerInfoSchema = z.object({
  name: z.string().refine(isLayerName, { message: 'ten layer khong hop le' }),
  props: layerPropsSchema,
});

const snapshotObjectSchema = z.object({
  layer: z.string(),
  blob: z.string().regex(HASH_PATTERN, { message: 'ma bam blob khong hop le' }),
});

const snapshotSchema = z.object({
  layers: z.record(z.string(), layerInfoSchema),
  objects: z.record(z.string(), snapshotObjectSchema),
});

function invalidSnapshot(message: string, details: Readonly<Record<string, unknown>> = {}): CoreError {
  return new CoreError('invalid_snapshot', message, details);
}

/**
 * Kiểm tra một snapshot và trả về dạng đã chuẩn hóa.
 *
 * Ngoài schema còn kiểm tra hai điều không thể biểu đạt bằng schema:
 *  - khoá của `layers` phải đúng bằng `layerKey(name)` (`spec/format.md` §4.2);
 *  - mọi object phải nằm trong một layer có trong snapshot.
 */
export function validateSnapshot(snapshot: unknown): Snapshot {
  const parsed = snapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    throw invalidSnapshot('snapshot khong khop schema', { issues });
  }

  const value = parsed.data;

  for (const [key, info] of Object.entries(value.layers)) {
    const expected = layerKey(info.name);
    if (key !== expected) {
      throw invalidSnapshot('khoa layer phai bang layerKey(ten)', { key, expected });
    }
  }

  for (const [oid, object] of Object.entries(value.objects)) {
    if (!isOid(oid)) {
      throw invalidSnapshot('oid khong hop le', { oid });
    }
    if (!(object.layer in value.layers)) {
      throw invalidSnapshot('object nam o layer khong ton tai', { oid, layer: object.layer });
    }
  }

  return value;
}

/** Thuộc tính layer khi ghi vào layer tree: bỏ `description` nếu rỗng. */
export function layerPropsBody(props: LayerProps): Record<string, string> {
  const body: Record<string, string> = {
    color: props.color,
    linetype: props.linetype,
    lineweight: props.lineweight,
  };
  if (props.description !== undefined && props.description.length > 0) {
    body.description = props.description;
  }
  return body;
}

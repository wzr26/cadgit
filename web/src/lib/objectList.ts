import type {DisplayFeature, LayerSummary} from '../api/client';

/** Một dòng object trong danh sách (đủ dữ liệu để mở panel thông tin). */
export interface ObjectRow {
  oid: string;
  oidShort: string;
  entityType: string;
  layerKey: string;
  layerName: string;
  colorRaw: string;
  linetypeRaw: string;
  lineweightRaw: string;
  closed: boolean;
}

/** Nhóm object theo layer; `objectCount` là tổng, không phải số dòng đang hiện. */
export interface LayerGroup {
  key: string;
  name: string;
  objectCount: number;
  objects: ObjectRow[];
}

/** Số dòng hiện mỗi lần của một layer (phân trang; 24.000 object vẫn nhẹ). */
export const OBJECT_PAGE_SIZE = 50;

function stringOf(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

/**
 * Dựng dòng object từ props GeoJSON. Trả `null` khi thiếu `oid`/`layer` —
 * feature lỗi không được lọt vào danh sách hay ô tìm.
 */
export function objectRowFromProperties(
  props: Record<string, unknown>,
  layers: readonly LayerSummary[],
): ObjectRow | null {
  if (typeof props.oid !== 'string' || props.oid === '') return null;
  if (typeof props.layer !== 'string' || props.layer === '') return null;
  const layer = layers.find(item => item.key === props.layer);
  return {
    oid: props.oid,
    oidShort: props.oid.slice(0, 8),
    entityType: stringOf(props.type, '?'),
    layerKey: props.layer,
    layerName: layer?.name ?? props.layer,
    colorRaw: stringOf(props.color, 'bylayer'),
    linetypeRaw: stringOf(props.linetype, 'bylayer'),
    lineweightRaw: typeof props.lineweight === 'string' ? props.lineweight : '',
    closed: props.closed === true,
  };
}

/**
 * Danh sách object từ features: bỏ feature thiếu oid/layer, gộp oid trùng
 * (COPY nhân bản XData — cùng object chỉ hiện một dòng), sắp theo oid.
 */
export function buildObjectRows(
  features: readonly DisplayFeature[],
  layers: readonly LayerSummary[],
): ObjectRow[] {
  const byOid = new Map<string, ObjectRow>();
  for (const feature of features) {
    const row = objectRowFromProperties(
      feature.properties as unknown as Record<string, unknown>,
      layers,
    );
    if (row === null) continue;
    if (!byOid.has(row.oid)) byOid.set(row.oid, row);
  }
  return [...byOid.values()].sort((left, right) => left.oid.localeCompare(right.oid));
}

/** Nhóm theo layer, layer nhiều object trước rồi theo tên (giống bảng layer). */
export function groupObjectRows(rows: readonly ObjectRow[]): LayerGroup[] {
  const grouped = new Map<string, LayerGroup>();
  for (const row of rows) {
    const group = grouped.get(row.layerKey);
    if (group === undefined) {
      grouped.set(row.layerKey, {
        key: row.layerKey,
        name: row.layerName,
        objectCount: 1,
        objects: [row],
      });
    } else {
      group.objectCount += 1;
      group.objects.push(row);
    }
  }
  return [...grouped.values()].sort(
    (left, right) =>
      right.objectCount - left.objectCount || left.name.localeCompare(right.name),
  );
}

/**
 * Tìm theo phần đầu oid (không phân biệt hoa/thường, ít nhất 4 ký tự).
 * Trả tối đa `limit` kết quả để ô tìm không dựng hàng nghìn dòng.
 */
export function searchObjects(
  rows: readonly ObjectRow[],
  query: string,
  limit = 50,
): ObjectRow[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 4) return [];
  const found: ObjectRow[] = [];
  for (const row of rows) {
    if (!row.oid.toLowerCase().startsWith(needle)) continue;
    found.push(row);
    if (found.length >= limit) break;
  }
  return found;
}

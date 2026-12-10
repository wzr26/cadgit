import {createEmpty, extend, intersects, isEmpty, type Extent} from 'ol/extent';

/** Object có khung bao (cùng hệ tọa độ với khung nhìn) và oid của nó. */
export interface KeepItem {
  oid: string;
  extent: Extent;
}

/** Oid của các object có khung bao cắt khung nhìn. */
export function oidsInView(view: Extent, items: readonly KeepItem[]): string[] {
  return items.filter(item => intersects(view, item.extent)).map(item => item.oid);
}

/** Khung bao hợp của các oid theo bảng tra; `null` khi không oid nào có hình học. */
export function extentOfOids(
  oids: readonly string[],
  lookup: (oid: string) => Extent | undefined,
): Extent | null {
  const merged = createEmpty();
  for (const oid of oids) {
    const extent = lookup(oid);
    if (extent !== undefined) extend(merged, extent);
  }
  return isEmpty(merged) ? null : merged;
}

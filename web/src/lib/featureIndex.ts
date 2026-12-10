import type Feature from 'ol/Feature';
import type {Geometry} from 'ol/geom';
import type LineString from 'ol/geom/LineString';

/** Một feature kèm giá trị phân loại (layer, kind diff…). */
export interface IndexItem<T> {
  feature: Feature<Geometry>;
  value: T;
  /** Polyline khép kín: coi như đa giác khi hit-test (fill trong bản vẽ). */
  closed?: boolean;
}

export interface ClosestHit<T> {
  item: IndexItem<T>;
  distance: number;
}

const DEFAULT_CELLS = 48;

/**
 * Lưới không gian nhỏ để tìm feature gần con trỏ mà không quét cả 24.000
 * object mỗi lần `pointermove` (bẫy P6-15: `forEachFeatureAtPixel` rất nặng).
 *
 * Mỗi feature được đăng ký vào mọi ô lưới mà khung bao của nó phủ. Truy vấn
 * lấy các ô quanh con trỏ rồi mới tính khoảng cách tới hình học; với bản vẽ
 * rải đều, mỗi lần rê chuột chỉ xét vài chục feature.
 */
export class FeatureIndex<T> {
  private readonly items: IndexItem<T>[];
  private readonly cells: number;
  private readonly minX: number;
  private readonly minY: number;
  private readonly cellWidth: number;
  private readonly cellHeight: number;
  private readonly buckets: Map<number, number[]>;

  constructor(items: readonly IndexItem<T>[], cells = DEFAULT_CELLS) {
    this.items = [...items];
    this.cells = Math.max(1, Math.floor(cells));
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const item of this.items) {
      const geometry = item.feature.getGeometry();
      if (geometry === undefined) continue;
      const extent = geometry.getExtent();
      if (!extent.every(Number.isFinite)) continue;
      minX = Math.min(minX, extent[0] ?? 0);
      minY = Math.min(minY, extent[1] ?? 0);
      maxX = Math.max(maxX, extent[2] ?? 0);
      maxY = Math.max(maxY, extent[3] ?? 0);
    }
    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = 1;
      maxY = 1;
    }
    this.minX = minX;
    this.minY = minY;
    this.cellWidth = Math.max((maxX - minX) / this.cells, 1e-9);
    this.cellHeight = Math.max((maxY - minY) / this.cells, 1e-9);
    this.buckets = new Map();
    for (let index = 0; index < this.items.length; index++) {
      const item = this.items[index];
      if (item === undefined) continue;
      const geometry = item.feature.getGeometry();
      if (geometry === undefined) continue;
      const extent = geometry.getExtent();
      if (!extent.every(Number.isFinite)) continue;
      const x0 = this.clampCell((extent[0]! - this.minX) / this.cellWidth);
      const y0 = this.clampCell((extent[1]! - this.minY) / this.cellHeight);
      const x1 = this.clampCell((extent[2]! - this.minX) / this.cellWidth);
      const y1 = this.clampCell((extent[3]! - this.minY) / this.cellHeight);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const key = y * this.cells + x;
          const bucket = this.buckets.get(key);
          if (bucket === undefined) this.buckets.set(key, [index]);
          else bucket.push(index);
        }
      }
    }
  }

  private clampCell(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(this.cells - 1, Math.floor(value)));
  }

  /** Các feature trong ô chứa điểm và các ô lân cận (mặc định 1 ô). */
  candidates(coordinate: number[], paddingCells = 1): IndexItem<T>[] {
    const centerX = this.clampCell((coordinate[0]! - this.minX) / this.cellWidth);
    const centerY = this.clampCell((coordinate[1]! - this.minY) / this.cellHeight);
    const padding = Math.max(0, Math.floor(paddingCells));
    const seen = new Set<number>();
    const result: IndexItem<T>[] = [];
    for (let y = Math.max(0, centerY - padding); y <= Math.min(this.cells - 1, centerY + padding); y++) {
      for (let x = Math.max(0, centerX - padding); x <= Math.min(this.cells - 1, centerX + padding); x++) {
        const bucket = this.buckets.get(y * this.cells + x);
        if (bucket === undefined) continue;
        for (const index of bucket) {
          if (seen.has(index)) continue;
          seen.add(index);
          const item = this.items[index];
          if (item !== undefined) result.push(item);
        }
      }
    }
    return result;
  }

  /**
   * Feature gần con trỏ nhất trong bán kính `maxDistance` (đơn vị bản vẽ).
   * `accept` cho phép bỏ feature của layer đang ẩn trước khi so khoảng cách.
   */
  closest(
    coordinate: number[],
    maxDistance: number,
    accept?: (item: IndexItem<T>) => boolean,
  ): ClosestHit<T> | null {
    const x = coordinate[0] ?? 0;
    const y = coordinate[1] ?? 0;
    let best: ClosestHit<T> | null = null;
    for (const item of this.candidates(coordinate)) {
      if (accept !== undefined && !accept(item)) continue;
      const geometry = item.feature.getGeometry();
      if (geometry === undefined) continue;
      let distance: number;
      if (
        geometry.intersectsCoordinate(coordinate) ||
        (item.closed === true && insideClosedLine(geometry, x, y))
      ) {
        distance = 0;
      } else {
        const closest = geometry.getClosestPoint(coordinate);
        distance = Math.hypot((closest[0] ?? 0) - x, (closest[1] ?? 0) - y);
      }
      if (distance > maxDistance) continue;
      // Cùng khoảng cách: feature thêm sau (layer trên) thắng, khớp thứ tự vẽ.
      if (best === null || distance <= best.distance) best = {item, distance};
    }
    return best;
  }
}

/** Ray casting cho LineString khép kín (server giữ LWPolyline kín ở dạng LineString). */
function insideClosedLine(geometry: Geometry, x: number, y: number): boolean {
  if (geometry.getType() !== 'LineString') return false;
  const coordinates = (geometry as LineString).getCoordinates();
  let inside = false;
  for (let index = 0, previous = coordinates.length - 1; index < coordinates.length; previous = index++) {
    const a = coordinates[index];
    const b = coordinates[previous];
    if (a === undefined || b === undefined) continue;
    const ax = a[0] ?? 0;
    const ay = a[1] ?? 0;
    const bx = b[0] ?? 0;
    const by = b[1] ?? 0;
    const crosses = ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax;
    if (crosses) inside = !inside;
  }
  return inside;
}

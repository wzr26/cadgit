import type OlMap from 'ol/Map';
import type Feature from 'ol/Feature';
import type {Geometry} from 'ol/geom';
import type Circle from 'ol/geom/Circle';
import type {GeometryCollection} from 'ol/geom';
import type LineString from 'ol/geom/LineString';
import type MultiLineString from 'ol/geom/MultiLineString';
import type MultiPoint from 'ol/geom/MultiPoint';
import type MultiPolygon from 'ol/geom/MultiPolygon';
import type Point from 'ol/geom/Point';
import type Polygon from 'ol/geom/Polygon';

/** Một object cần tô sáng trên canvas phủ (không đụng layer OpenLayers). */
export interface HighlightSpec {
  feature: Feature<Geometry>;
  stroke: string;
  width: number;
  dash?: number[];
  closed?: boolean;
  /**
   * Thêm biểu tượng cảnh báo (tam giác có dấu !) ở giữa hình, để trạng thái
   * không chỉ phân biệt bằng màu. `markerInk` là màu dấu `!` (màu nền theme).
   */
  marker?: boolean;
  markerInk?: string;
}

/**
 * Vẽ object đang chọn/rê chuột lên canvas trong suốt đặt trên bản đồ.
 *
 * Không dùng `VectorLayer` cho highlight: đổi style/feature trong layer buộc
 * OpenLayers vẽ lại cả layer 24.000 object mỗi khung hình (đo được ~0,5 giây/
 * khung). Canvas phủ chỉ vẽ 1-2 hình, còn bản đồ gốc không phải render lại.
 */
export function paintHighlights(
  canvas: HTMLCanvasElement | null,
  map: OlMap,
  specs: readonly HighlightSpec[],
): void {
  if (canvas === null) return;
  // Chưa vẽ khung đầu tiên thì `getPixelFromCoordinate` trả null; sự kiện
  // `postrender` sẽ vẽ lại lớp phủ ngay sau khung đó.
  if (!map.isRendered()) return;
  const size = map.getSize();
  if (size === undefined) return;
  const width = size[0] ?? 0;
  const height = size[1] ?? 0;
  if (width <= 0 || height <= 0) return;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const pixelWidth = Math.max(1, Math.round(width * dpr));
  const pixelHeight = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext('2d');
  if (ctx === null) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  for (const spec of specs) {
    drawSpec(ctx, map, spec);
  }
}

function drawSpec(ctx: CanvasRenderingContext2D, map: OlMap, spec: HighlightSpec): void {
  ctx.save();
  ctx.strokeStyle = spec.stroke;
  ctx.fillStyle = `${spec.stroke}33`;
  ctx.lineWidth = spec.width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(spec.dash ?? []);
  ctx.beginPath();
  const result = traceGeometry(ctx, map, spec.feature.getGeometry());
  if (result.stroked) {
    ctx.stroke();
    if (spec.closed === true || result.fillable) {
      ctx.fill('evenodd');
    }
  }
  ctx.restore();
  if (spec.marker === true) drawWarningMarker(ctx, map, spec);
}

/** Tam giác cảnh báo cỡ 16 px đặt ở tâm khung của hình. */
function drawWarningMarker(ctx: CanvasRenderingContext2D, map: OlMap, spec: HighlightSpec): void {
  const extent = spec.feature.getGeometry()?.getExtent();
  if (extent === undefined) return;
  const [minX, minY, maxX, maxY] = extent;
  if (minX === undefined || minY === undefined || maxX === undefined || maxY === undefined) return;
  const pixel = map.getPixelFromCoordinate([(minX + maxX) / 2, (minY + maxY) / 2]);
  if (pixel === null) return;
  const [cx, cy] = pixel;
  if (cx === undefined || cy === undefined) return;
  const half = 8;
  ctx.save();
  ctx.setLineDash([]);
  ctx.fillStyle = spec.stroke;
  ctx.strokeStyle = spec.markerInk ?? '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - half);
  ctx.lineTo(cx + half, cy + half - 1);
  ctx.lineTo(cx - half, cy + half - 1);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = spec.markerInk ?? '#ffffff';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', cx, cy + 2);
  ctx.restore();
}

interface TraceResult {
  stroked: boolean;
  fillable: boolean;
}

function traceGeometry(
  ctx: CanvasRenderingContext2D,
  map: OlMap,
  geometry: Geometry | undefined,
): TraceResult {
  if (geometry === undefined) return {stroked: false, fillable: false};
  const type = geometry.getType();
  if (type === 'Point') {
    const coordinate = (geometry as Point).getCoordinates();
    const pixel = map.getPixelFromCoordinate(coordinate);
    if (pixel !== undefined) {
      ctx.moveTo((pixel[0] ?? 0) + 3, pixel[1] ?? 0);
      ctx.arc(pixel[0] ?? 0, pixel[1] ?? 0, 3, 0, Math.PI * 2);
    }
    return {stroked: true, fillable: true};
  }
  if (type === 'MultiPoint') {
    const coordinates = (geometry as MultiPoint).getCoordinates();
    for (const coordinate of coordinates) {
      const pixel = map.getPixelFromCoordinate(coordinate);
      if (pixel === undefined) continue;
      ctx.moveTo((pixel[0] ?? 0) + 3, pixel[1] ?? 0);
      ctx.arc(pixel[0] ?? 0, pixel[1] ?? 0, 3, 0, Math.PI * 2);
    }
    return {stroked: true, fillable: true};
  }
  if (type === 'LineString') {
    traceLine(ctx, map, (geometry as LineString).getCoordinates());
    return {stroked: true, fillable: false};
  }
  if (type === 'MultiLineString') {
    const lines = (geometry as MultiLineString).getCoordinates();
    for (const line of lines) traceLine(ctx, map, line);
    return {stroked: true, fillable: false};
  }
  if (type === 'Polygon') {
    const rings = (geometry as Polygon).getCoordinates();
    for (const ring of rings) traceLine(ctx, map, ring, true);
    return {stroked: true, fillable: true};
  }
  if (type === 'MultiPolygon') {
    const polygons = (geometry as MultiPolygon).getCoordinates();
    for (const polygon of polygons) {
      for (const ring of polygon) traceLine(ctx, map, ring, true);
    }
    return {stroked: true, fillable: true};
  }
  if (type === 'Circle') {
    const circle = geometry as Circle;
    const center = map.getPixelFromCoordinate(circle.getCenter());
    const resolution = map.getView().getResolution() ?? 0;
    if (center !== undefined && resolution > 0) {
      const radius = circle.getRadius() / resolution;
      ctx.moveTo((center[0] ?? 0) + radius, center[1] ?? 0);
      ctx.arc(center[0] ?? 0, center[1] ?? 0, radius, 0, Math.PI * 2);
    }
    return {stroked: true, fillable: true};
  }
  if (type === 'GeometryCollection') {
    const geometries = (geometry as GeometryCollection).getGeometries();
    let stroked = false;
    let fillable = false;
    for (const child of geometries) {
      const result = traceGeometry(ctx, map, child);
      stroked = stroked || result.stroked;
      fillable = fillable || result.fillable;
    }
    return {stroked, fillable};
  }
  return {stroked: false, fillable: false};
}

function traceLine(
  ctx: CanvasRenderingContext2D,
  map: OlMap,
  coordinates: number[][],
  close = false,
): void {
  if (coordinates.length === 0) return;
  let started = false;
  for (const coordinate of coordinates) {
    const pixel = map.getPixelFromCoordinate(coordinate);
    if (pixel === undefined) continue;
    if (!started) {
      ctx.moveTo(pixel[0] ?? 0, pixel[1] ?? 0);
      started = true;
    } else {
      ctx.lineTo(pixel[0] ?? 0, pixel[1] ?? 0);
    }
  }
  if (started && close) ctx.closePath();
}

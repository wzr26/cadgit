/**
 * Hình học hiển thị — suy ra hình 2D từ blob để **nhìn** (web, PostGIS).
 *
 * Kết quả ở đây **không bao giờ** tham gia tính mã băm hay so sánh
 * (`AGENTS.md` mục 8). Hai blob khác nhau có thể cho cùng một hình; điều đó
 * không sao.
 *
 * Quy tắc cố định:
 *  - toạ độ ra = số nguyên của blob chia cho 1e6, làm tròn 6 chữ số thập phân,
 *    chỉ lấy X và Y;
 *  - góc = số nguyên chia cho 1e9;
 *  - entity có `normal` khác mặc định thì hiển thị theo XY và đánh dấu
 *    `properties.approx = true`.
 */

import { parseCanonical } from './canonical.js';
import { blobEntitySchema } from './entities.js';
import { hashObject } from './hash.js';

/** Toạ độ hiển thị: [x, y] theo đơn vị bản vẽ. */
export type Position = readonly [number, number];

/** Hình học GeoJSON. */
export type Geometry =
  | { readonly type: 'Point'; readonly coordinates: Position }
  | { readonly type: 'LineString'; readonly coordinates: readonly Position[] }
  | { readonly type: 'Polygon'; readonly coordinates: readonly (readonly Position[])[] };

/** Thuộc tính của một Feature (xem `spec/openapi.yaml`, schema `Feature`). */
export interface FeatureProperties {
  readonly oid: string;
  readonly layer: string;
  readonly type: string;
  readonly blob?: string;
  readonly closed?: boolean;
  readonly text?: string;
  readonly approx?: boolean;
}

/** GeoJSON Feature. */
export interface Feature {
  readonly type: 'Feature';
  readonly geometry: Geometry;
  readonly properties: FeatureProperties;
}

/** Số đoạn của một vòng tròn / ellipse kín. */
const CIRCLE_SEGMENTS = 72;

/** Một đoạn ứng với góc 5° (π/36 radian). */
const SEGMENT_ANGLE = Math.PI / 36;

/** Chia cho 1e6 và làm tròn 6 chữ số thập phân; không bao giờ trả về -0. */
function display(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

/** Số in trong WKT: tối đa 6 chữ số thập phân, bỏ số 0 thừa, không in -0. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1e6) / 1e6;
  if (rounded === 0) return '0';
  let text = rounded.toFixed(6);
  if (text.includes('.')) {
    text = text.replace(/0+$/, '').replace(/\.$/, '');
  }
  return text;
}

function position(x: number, y: number): Position {
  return [display(x), display(y)];
}

/** Chuỗi 2π trong binary64 (khác `2 * Math.PI` ở chữ số cuối). */
const TWO_PI_EXACT = 6.283185307179586;

function normalizeSweep(start: number, end: number): number {
  let sweep = (end - start) % TWO_PI_EXACT;
  if (sweep < 0) sweep += TWO_PI_EXACT;
  if (sweep === 0) sweep = TWO_PI_EXACT;
  return sweep;
}

/** Số đoạn dùng để vẽ một cung theo sweep cho trước. */
export function segmentCount(sweep: number): number {
  return Math.max(2, Math.ceil(Math.abs(sweep) / SEGMENT_ANGLE));
}

/**
 * Lấy mẫu một cung tròn.
 *
 * @param center tâm cung
 * @param radius bán kính
 * @param startAngle góc bắt đầu (radian)
 * @param sweep góc quét (radian, có dấu)
 * @param segments số đoạn
 */
export function sampleArc(
  center: Position,
  radius: number,
  startAngle: number,
  sweep: number,
  segments: number,
): Position[] {
  const points: Position[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = startAngle + (sweep * i) / segments;
    points.push(position(center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)));
  }
  return points;
}

/** Cung của một đoạn polyline có `bulge`. */
function bulgeArc(
  from: Position,
  to: Position,
  bulge: number,
): Position[] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const chord = Math.hypot(dx, dy);

  // Goc qua duoc: theta = 4 * atan(bulge).
  const theta = 4 * Math.atan(bulge);
  if (chord === 0 || theta === 0) {
    return [to];
  }

  // Tam cung: cong = (c/2) * cot(theta/2), lech theo phap tuyen trai.
  const half = theta / 2;
  const offset = (chord / 2) * (Math.cos(half) / Math.sin(half));
  const midX = (from[0] + to[0]) / 2;
  const midY = (from[1] + to[1]) / 2;
  const leftX = -dy / chord;
  const leftY = dx / chord;
  const centerX = midX + offset * leftX;
  const centerY = midY + offset * leftY;

  const radius = Math.hypot(from[0] - centerX, from[1] - centerY);
  const startAngle = Math.atan2(from[1] - centerY, from[0] - centerX);

  return sampleArc([centerX, centerY], radius, startAngle, theta, segmentCount(theta)).slice(1);
}

/**
 * Polygon's co it hon 3 dinh phan biet thi tra LineString.
 *
 * Vong duoc khep kin neu diem cuoi trung diem dau; neu chua thi them diem dau
 * vao cuoi (quy uoc GeoJSON).
 */
function asRingOrLine(points: readonly Position[]): Geometry {
  const distinct = new Set(points.map((point) => `${point[0]},${point[1]}`));
  if (distinct.size < 3) {
    return { type: 'LineString', coordinates: points };
  }
  const first = points[0];
  const last = points[points.length - 1];
  const isClosed =
    first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1];
  const ring = isClosed ? [...points] : [...points, first as Position];
  return { type: 'Polygon', coordinates: [ring] };
}

/** Ghép cac dinh cua polyline, thay doan co bulge bang cung. */
function polylinePoints(
  vertices: ReadonlyArray<readonly [number, number]>,
  bulges: ReadonlyArray<number>,
  closed: boolean,
): Position[] {
  const points: Position[] = [position(vertices[0]?.[0] ?? 0, vertices[0]?.[1] ?? 0)];
  if (vertices.length === 0) return points;

  const count = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < count; i += 1) {
    const from = vertices[i % vertices.length];
    const to = vertices[(i + 1) % vertices.length];
    if (from === undefined || to === undefined) continue;
    const bulge = bulges[i % bulges.length] ?? 0;
    const start = position(from[0], from[1]);
    const end = position(to[0], to[1]);
    if (bulge === 0) {
      points.push(end);
    } else {
      points.push(...bulgeArc(start, end, bulge));
    }
  }
  return points;
}

function isDefaultNormal(normal: readonly number[] | undefined): boolean {
  if (normal === undefined) return true;
  return normal[0] === 0 && normal[1] === 0 && normal[2] === 1000000000;
}

/**
 * Suy ra Feature hiển thị từ một blob.
 *
 * Trả `null` khi kiểu entity không được hỗ trợ (ví dụ `Hatch`). Không đọc
 * `props`: màu và linetype là việc của web.
 */
export function blobToFeature(oid: string, layer: string, blobBody: string): Feature | null {
  const value = parseCanonical(blobBody);
  const parsed = blobEntitySchema.safeParse(value);
  if (!parsed.success) return null;

  const entity = parsed.data;
  const approx = !isDefaultNormal(
    'normal' in entity.geom ? entity.geom.normal : undefined,
  );

  let geometry: Geometry | null = null;
  let closed = false;
  let text: string | undefined;

  switch (entity.type) {
    case 'Line': {
      const g = entity.geom;
      geometry = {
        type: 'LineString',
        coordinates: [
          position(g.start[0] / 1e6, g.start[1] / 1e6),
          position(g.end[0] / 1e6, g.end[1] / 1e6),
        ],
      };
      break;
    }

    case 'Point': {
      const g = entity.geom;
      geometry = { type: 'Point', coordinates: position(g.position[0] / 1e6, g.position[1] / 1e6) };
      break;
    }

    case 'Circle': {
      const g = entity.geom;
      const center = position(g.center[0] / 1e6, g.center[1] / 1e6);
      const radius = g.radius / 1e6;
      const points = sampleArc(center, radius, 0, TWO_PI_EXACT, CIRCLE_SEGMENTS);
      geometry = asRingOrLine(points);
      closed = true;
      break;
    }

    case 'Arc': {
      const g = entity.geom;
      const center = position(g.center[0] / 1e6, g.center[1] / 1e6);
      const radius = g.radius / 1e6;
      const start = g.startAngle / 1e9;
      const end = g.endAngle / 1e9;
      const sweep = normalizeSweep(start, end);
      geometry = {
        type: 'LineString',
        coordinates: sampleArc(center, radius, start, sweep, segmentCount(sweep)),
      };
      break;
    }

    case 'Ellipse': {
      const g = entity.geom;
      const center = position(g.center[0] / 1e6, g.center[1] / 1e6);
      const majorX = g.majorAxis[0] / 1e6;
      const majorY = g.majorAxis[1] / 1e6;
      const ratio = g.radiusRatio / 1e9;
      // N = ratio * rot90(M), xoay +90 do trong XY.
      const minorX = -ratio * majorY;
      const minorY = ratio * majorX;
      const at = (t: number): Position =>
        position(
          center[0] + majorX * Math.cos(t) + minorX * Math.sin(t),
          center[1] + majorY * Math.cos(t) + minorY * Math.sin(t),
        );

      if (g.closed === true) {
        const points: Position[] = [];
        for (let i = 0; i <= CIRCLE_SEGMENTS; i += 1) {
          points.push(at((TWO_PI_EXACT * i) / CIRCLE_SEGMENTS));
        }
        geometry = asRingOrLine(points);
        closed = true;
      } else {
        const start = (g.startParam ?? 0) / 1e9;
        const end = (g.endParam ?? 0) / 1e9;
        const sweep = normalizeSweep(start, end);
        const segments = segmentCount(sweep);
        const points: Position[] = [];
        for (let i = 0; i <= segments; i += 1) {
          points.push(at(start + (sweep * i) / segments));
        }
        geometry = { type: 'LineString', coordinates: points };
      }
      break;
    }

    case 'LWPolyline': {
      const g = entity.geom;
      const vertices = g.vertices.map((v) => [v[0] / 1e6, v[1] / 1e6] as const);
      const bulges = g.vertices.map((v) => v[2] / 1e9);
      const points = polylinePoints(vertices, bulges, g.closed === true);
      geometry =
        g.closed === true
          ? asRingOrLine(points)
          : { type: 'LineString', coordinates: points };
      closed = g.closed === true;
      break;
    }

    case 'Polyline2d': {
      const g = entity.geom;
      const vertices = g.vertices.map((v) => [v[0] / 1e6, v[1] / 1e6] as const);
      const bulges = g.vertices.map((v) => v[2] / 1e9);
      const points = polylinePoints(vertices, bulges, g.closed === true);
      geometry =
        g.closed === true
          ? asRingOrLine(points)
          : { type: 'LineString', coordinates: points };
      closed = g.closed === true;
      break;
    }

    case 'Polyline3d': {
      const g = entity.geom;
      const vertices = g.vertices.map((v) => [v[0] / 1e6, v[1] / 1e6] as const);
      const points = polylinePoints(vertices, [], g.closed === true);
      geometry =
        g.closed === true
          ? asRingOrLine(points)
          : { type: 'LineString', coordinates: points };
      closed = g.closed === true;
      break;
    }

    case 'Text': {
      const g = entity.geom;
      geometry = { type: 'Point', coordinates: position(g.position[0] / 1e6, g.position[1] / 1e6) };
      text = g.contents;
      break;
    }

    case 'MText': {
      const g = entity.geom;
      geometry = { type: 'Point', coordinates: position(g.location[0] / 1e6, g.location[1] / 1e6) };
      text = g.contents;
      break;
    }
  }

  if (geometry === null) return null;

  const properties: FeatureProperties = {
    oid,
    layer,
    type: entity.type,
    blob: hashObject('blob', blobBody),
    ...(approx ? { approx: true } : {}),
    ...(closed ? { closed: true } : {}),
    ...(text !== undefined ? { text } : {}),
  };

  return { type: 'Feature', geometry, properties };
}

/**
 * Chuyển Feature sang WKT (`POINT`, `LINESTRING`, `POLYGON`).
 */
export function featureToWkt(feature: Feature): string {
  const geometry = feature.geometry;
  switch (geometry.type) {
    case 'Point': {
      return `POINT(${formatNumber(geometry.coordinates[0])} ${formatNumber(geometry.coordinates[1])})`;
    }
    case 'LineString': {
      const parts = geometry.coordinates.map(
        (point) => `${formatNumber(point[0])} ${formatNumber(point[1])}`,
      );
      return `LINESTRING(${parts.join(', ')})`;
    }
    case 'Polygon': {
      const rings = geometry.coordinates.map((ring) => {
        const parts = ring.map((point) => `${formatNumber(point[0])} ${formatNumber(point[1])}`);
        return `(${parts.join(', ')})`;
      });
      return `POLYGON(${rings.join(', ')})`;
    }
  }
}

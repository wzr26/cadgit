/**
 * Chuyển đổi giữa entity của working tree và blob — `spec/format.md` §6 và §10.
 *
 * Chiều `entityToBlob`: lượng tử hóa số thực thành số nguyên, gấp chữ, bỏ mọi
 * trường đang mang giá trị mặc định, rồi ghi thân canonical.
 * Chiều `blobToEntity`: đọc thân canonical, kiểm tra schema, rồi chia lại cho 1e6/1e9.
 */

import { canonicalize, parseCanonical } from './canonical.js';
import { badSchema, CoreError } from './errors.js';
import {
  assertBodySize,
  assertEntityLimits,
  blobEntitySchema,
  wtEntitySchema,
  type BlobEntity,
  type WtEntity,
  type WtEntityInput,
  type WtProps,
} from './entities.js';
import { hashObject } from './hash.js';
import { angle, normalVector, q6, q9, Q6_SCALE, Q9_SCALE } from './numbers.js';
import { lowerAscii } from './names.js';

/** Kết quả chuyển đổi entity → blob. */
export interface BlobResult {
  /** Thân blob: chuỗi JSON chuẩn hóa. */
  readonly body: string;
  /** Mã băm của thân blob, loại `blob`. */
  readonly hash: string;
}

function schemaError(
  message: string,
  issues: ReadonlyArray<{ path: string; message: string }>,
): CoreError {
  return new CoreError('bad_object', message, { reason: 'bad_schema', issues: [...issues] });
}

function zodIssues(error: {
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>;
}): Array<{ path: string; message: string }> {
  return error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message }));
}

function q6Point(point: readonly [number, number, number]): [number, number, number] {
  return [q6(point[0]), q6(point[1]), q6(point[2])];
}

function d6Point(point: readonly [number, number, number]): [number, number, number] {
  return [point[0] / Q6_SCALE, point[1] / Q6_SCALE, point[2] / Q6_SCALE];
}

function d9Point(point: readonly [number, number, number]): [number, number, number] {
  return [point[0] / Q9_SCALE, point[1] / Q9_SCALE, point[2] / Q9_SCALE];
}

function d6(value: number): number {
  return value / Q6_SCALE;
}

function d9(value: number): number {
  return value / Q9_SCALE;
}

/**
 * Trường `normal` của blob.
 *
 * Vectơ pháp tuyến mặc định `[0, 0, 1]` lượng tử thành `[0, 0, 1000000000]` thì
 * phải bỏ hẳn (`spec/format.md` §3.4).
 */
function blobNormalField(normal: readonly number[] | undefined): [number, number, number] | undefined {
  if (normal === undefined) return undefined;
  const q = normalVector(normal);
  if (q[0] === 0 && q[1] === 0 && q[2] === Q9_SCALE) return undefined;
  return q;
}

function foldedName(name: string): string {
  return lowerAscii(name.normalize('NFC'));
}

function blobProps(props: WtProps): { color: string; linetype: string; lineweight: string } {
  return {
    color: props.color,
    linetype: foldedName(props.linetype),
    lineweight: props.lineweight,
  };
}

function toBlobGeom(entity: WtEntity): Record<string, unknown> {
  switch (entity.type) {
    case 'Line': {
      const g = entity.geom;
      return { start: q6Point(g.start), end: q6Point(g.end) };
    }

    case 'Point': {
      const g = entity.geom;
      return { position: q6Point(g.position) };
    }

    case 'Circle': {
      const g = entity.geom;
      const out: Record<string, unknown> = { center: q6Point(g.center), radius: q6(g.radius) };
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }

    case 'Arc': {
      const g = entity.geom;
      const out: Record<string, unknown> = {
        center: q6Point(g.center),
        radius: q6(g.radius),
        startAngle: angle(g.startAngle),
        endAngle: angle(g.endAngle),
      };
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }

    case 'Ellipse': {
      const g = entity.geom;
      const out: Record<string, unknown> = {
        center: q6Point(g.center),
        majorAxis: q6Point(g.majorAxis),
        radiusRatio: q9(g.radiusRatio),
      };
      if (g.closed === true) {
        out.closed = true;
      } else {
        // Ellipse day du neu end - start nam trong 1e-9 cua 2PI (spec/format.md §6):
        // ghi closed:true, bo hai tham so. So tren so thuc TRUOC khi chuan hoa goc,
        // vi angle(2PI) = 0 (giong CadGit.Core).
        const start = g.startParam ?? 0;
        const end = g.endParam ?? 0;
        if (Math.abs(end - start - 2 * Math.PI) <= 1e-9) {
          out.closed = true;
        } else {
          out.startParam = angle(start);
          out.endParam = angle(end);
        }
      }
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }

    case 'LWPolyline': {
      const g = entity.geom;
      const out: Record<string, unknown> = {
        vertices: g.vertices.map((v) => [q6(v[0]), q6(v[1]), q9(v[2]), q6(v[3]), q6(v[4])]),
      };
      if (g.closed === true) out.closed = true;
      if (g.elevation !== undefined) {
        const elevation = q6(g.elevation);
        if (elevation !== 0) out.elevation = elevation;
      }
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }

    case 'Polyline2d': {
      const g = entity.geom;
      const out: Record<string, unknown> = {
        vertices: g.vertices.map((v) => [q6(v[0]), q6(v[1]), q9(v[2])]),
      };
      if (g.closed === true) out.closed = true;
      if (g.elevation !== undefined) {
        const elevation = q6(g.elevation);
        if (elevation !== 0) out.elevation = elevation;
      }
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }

    case 'Polyline3d': {
      const g = entity.geom;
      const out: Record<string, unknown> = { vertices: g.vertices.map((v) => q6Point(v)) };
      if (g.closed === true) out.closed = true;
      return out;
    }

    case 'Text': {
      const g = entity.geom;
      const out: Record<string, unknown> = {
        position: q6Point(g.position),
        height: q6(g.height),
        rotation: angle(g.rotation),
        contents: g.contents,
        style: foldedName(g.style),
      };

      // "Can le khac trai" = hAlign hoac vAlign khac 0 (dung dau "hoac").
      const aligned =
        (g.hAlign !== undefined && g.hAlign !== 0) ||
        (g.vAlign !== undefined && g.vAlign !== 0);

      if (g.widthFactor !== undefined) {
        const widthFactor = q9(g.widthFactor);
        if (widthFactor !== Q9_SCALE) out.widthFactor = widthFactor;
      }
      if (g.oblique !== undefined) {
        const oblique = q9(g.oblique);
        if (oblique !== 0) out.oblique = oblique;
      }
      if (g.hAlign !== undefined && g.hAlign !== 0) out.hAlign = g.hAlign;
      if (g.vAlign !== undefined && g.vAlign !== 0) out.vAlign = g.vAlign;
      if (aligned) {
        // Schema working tree da bao dam co alignPoint khi can le khac trai.
        const alignPoint = g.alignPoint;
        if (alignPoint === undefined) {
          throw badSchema('alignPoint bat buoc khi hAlign hoac vAlign khac 0');
        }
        out.alignPoint = q6Point(alignPoint);
      }
      // Can trai thi alignPoint thua duoc bo han (quy tac 3 cua PM, 22/10/2026).
      if (g.mirrorX === true) out.mirrorX = true;
      if (g.mirrorY === true) out.mirrorY = true;
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }

    case 'MText': {
      const g = entity.geom;
      const out: Record<string, unknown> = {
        location: q6Point(g.location),
        height: q6(g.height),
        rotation: angle(g.rotation),
        contents: g.contents,
        style: foldedName(g.style),
      };
      if (g.width !== undefined) {
        const width = q6(g.width);
        if (width !== 0) out.width = width;
      }
      if (g.attachment !== undefined && g.attachment !== 1) out.attachment = g.attachment;
      const normal = blobNormalField(g.normal);
      if (normal !== undefined) out.normal = normal;
      return out;
    }
  }
}

/**
 * Chuyển một entity của working tree thành blob.
 *
 * Bỏ mọi trường đang mang giá trị mặc định, kể cả khi working tree ghi rõ
 * giá trị đó (`spec/format.md` §2.6, §6).
 */
export function entityToBlob(entity: WtEntityInput): BlobResult {
  const parsed = wtEntitySchema.safeParse(entity);
  if (!parsed.success) {
    throw schemaError('entity khong khop schema', zodIssues(parsed.error));
  }
  const value: WtEntity = parsed.data;

  assertEntityLimits(value);

  const blob = {
    geom: toBlobGeom(value),
    props: blobProps(value.props),
    type: value.type,
    v: 1,
  } as const;

  // Kiểm tra luôn blob trước khi ghi: một entity hợp lệ ở working tree vẫn có
  // thể vi phạm miền giá trị của blob (bán kính 0, tỉ lệ ellipse quá 1e9…).
  const checked = blobEntitySchema.safeParse(blob);
  if (!checked.success) {
    throw schemaError('entity khong tao duoc blob hop le', zodIssues(checked.error));
  }

  const body = canonicalize(blob);

  assertBodySize(body);

  return { body, hash: hashObject('blob', body) };
}

/**
 * Đọc một thân blob và trả về entity của working tree.
 *
 * Thân phải là JSON chuẩn hóa (`not_canonical` nếu không) và phải khớp schema
 * blob (`bad_object`/`bad_schema` nếu không).
 */
export function blobToEntity(body: string): WtEntity {
  assertBodySize(body);

  const value = parseCanonical(body);

  const parsed = blobEntitySchema.safeParse(value);
  if (!parsed.success) {
    throw schemaError('blob khong khop schema', zodIssues(parsed.error));
  }

  const entity: BlobEntity = parsed.data;
  const props: WtProps = {
    color: entity.props.color,
    linetype: entity.props.linetype,
    lineweight: entity.props.lineweight,
  };

  switch (entity.type) {
    case 'Line': {
      const g = entity.geom;
      return { type: 'Line', geom: { start: d6Point(g.start), end: d6Point(g.end) }, props };
    }

    case 'Point': {
      const g = entity.geom;
      return { type: 'Point', geom: { position: d6Point(g.position) }, props };
    }

    case 'Circle': {
      const g = entity.geom;
      return {
        type: 'Circle',
        geom: {
          center: d6Point(g.center),
          radius: d6(g.radius),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }

    case 'Arc': {
      const g = entity.geom;
      return {
        type: 'Arc',
        geom: {
          center: d6Point(g.center),
          radius: d6(g.radius),
          startAngle: d9(g.startAngle),
          endAngle: d9(g.endAngle),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }

    case 'Ellipse': {
      const g = entity.geom;
      return {
        type: 'Ellipse',
        geom: {
          center: d6Point(g.center),
          majorAxis: d6Point(g.majorAxis),
          radiusRatio: d9(g.radiusRatio),
          ...(g.closed === true
            ? { closed: true as const }
            : { startParam: d9(g.startParam ?? 0), endParam: d9(g.endParam ?? 0) }),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }

    case 'LWPolyline': {
      const g = entity.geom;
      return {
        type: 'LWPolyline',
        geom: {
          vertices: g.vertices.map(
            (v): [number, number, number, number, number] => [
              d6(v[0]),
              d6(v[1]),
              d9(v[2]),
              d6(v[3]),
              d6(v[4]),
            ],
          ),
          ...(g.closed === true ? { closed: true as const } : {}),
          ...(g.elevation !== undefined ? { elevation: d6(g.elevation) } : {}),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }

    case 'Polyline2d': {
      const g = entity.geom;
      return {
        type: 'Polyline2d',
        geom: {
          vertices: g.vertices.map((v): [number, number, number] => [d6(v[0]), d6(v[1]), d9(v[2])]),
          ...(g.closed === true ? { closed: true as const } : {}),
          ...(g.elevation !== undefined ? { elevation: d6(g.elevation) } : {}),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }

    case 'Polyline3d': {
      const g = entity.geom;
      return {
        type: 'Polyline3d',
        geom: {
          vertices: g.vertices.map((v) => d6Point(v)),
          ...(g.closed === true ? { closed: true as const } : {}),
        },
        props,
      };
    }

    case 'Text': {
      const g = entity.geom;
      return {
        type: 'Text',
        geom: {
          position: d6Point(g.position),
          height: d6(g.height),
          rotation: d9(g.rotation),
          contents: g.contents,
          style: g.style,
          ...(g.widthFactor !== undefined ? { widthFactor: d9(g.widthFactor) } : {}),
          ...(g.oblique !== undefined ? { oblique: d9(g.oblique) } : {}),
          ...(g.hAlign !== undefined ? { hAlign: g.hAlign } : {}),
          ...(g.vAlign !== undefined ? { vAlign: g.vAlign } : {}),
          ...(g.alignPoint !== undefined ? { alignPoint: d6Point(g.alignPoint) } : {}),
          ...(g.mirrorX !== undefined ? { mirrorX: g.mirrorX } : {}),
          ...(g.mirrorY !== undefined ? { mirrorY: g.mirrorY } : {}),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }

    case 'MText': {
      const g = entity.geom;
      return {
        type: 'MText',
        geom: {
          location: d6Point(g.location),
          height: d6(g.height),
          rotation: d9(g.rotation),
          contents: g.contents,
          style: g.style,
          ...(g.width !== undefined ? { width: d6(g.width) } : {}),
          ...(g.attachment !== undefined ? { attachment: g.attachment } : {}),
          ...(g.normal !== undefined ? { normal: d9Point(g.normal) } : {}),
        },
        props,
      };
    }
  }
}

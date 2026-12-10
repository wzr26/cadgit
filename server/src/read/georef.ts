/**
 * Georeference của repo (P3-14, D45).
 *
 * `thế giới = gốc + tỉ lệ × xoay(góc) × tọa độ bản vẽ`, rồi gán EPSG phẳng và
 * `ST_Transform` sang WGS 84. Georef chỉ là siêu dữ liệu của repo, không vào
 * blob/tree/commit nên không đổi mã băm.
 */

import type { Pool } from 'pg';
import { z } from 'zod';

import { ApiError } from '../http/errors.js';

/** Vị trí địa lý của bản vẽ (đã kiểm hợp lệ). */
export interface Georef {
  readonly epsg: number;
  readonly originX: number;
  readonly originY: number;
  readonly rotationDeg: number;
  readonly scale: number;
}

/** Hệ tọa độ của response: không gian mô hình hoặc WGS 84. */
export type Crs = 'model' | 'EPSG:4326';

/** Schema PATCH — đúng năm trường, không nhận trường lạ. */
export const georefSchema = z
  .object({
    epsg: z
      .number()
      .int('EPSG phải là số nguyên.')
      .positive('EPSG phải dương.')
      .max(1000000, 'Mã EPSG không hợp lệ.'),
    originX: z.number().finite('Gốc X phải là số hữu hạn.'),
    originY: z.number().finite('Gốc Y phải là số hữu hạn.'),
    rotationDeg: z
      .number()
      .finite('Góc xoay phải là số hữu hạn.')
      .min(-360, 'Góc xoay phải trong [-360; 360].')
      .max(360, 'Góc xoay phải trong [-360; 360].'),
    scale: z.number().finite('Tỉ lệ phải là số hữu hạn.').positive('Tỉ lệ phải > 0.'),
  })
  .strict();

/** Chuẩn hóa `crs` từ query; chỉ nhận `model` (mặc định) hoặc `EPSG:4326`. */
export function parseCrs(value: string | undefined): Crs {
  if (value === undefined || value.trim() === '') return 'model';
  const normalized = value.trim().toLowerCase();
  if (normalized === 'model') return 'model';
  if (normalized === 'epsg:4326') return 'EPSG:4326';
  throw new ApiError(422, 'validation_failed', '`crs` chỉ nhận `model` hoặc `EPSG:4326`.', {
    fields: [{ path: 'crs', message: 'Chỉ nhận `model` hoặc `EPSG:4326`.' }],
  });
}

/** Khóa cache cho phép đổi: đổi georeference là đổi khóa. */
export function georefCacheKey(georef: Georef | null): string {
  if (georef === null) return 'none';
  return [
    georef.epsg,
    georef.originX,
    georef.originY,
    georef.rotationDeg,
    georef.scale,
  ].join(':');
}

/** `crs=EPSG:4326` mà repo chưa có georeference → 409 `georef_missing`. */
export function requireGeoref(georef: Georef | null, crs: Crs): Georef | null {
  if (crs === 'EPSG:4326' && georef === null) {
    throw new ApiError(
      409,
      'georef_missing',
      'Kho bản vẽ chưa khai báo georeference; không thể trả GeoJSON WGS 84.',
    );
  }
  return georef;
}

/**
 * Kiểm mã EPSG có trong `spatial_ref_sys`, là hệ phẳng và dùng mét.
 * 4326 (GEOGCS) bị từ chối đúng thông báo của task.
 */
export async function validateGeoref(pool: Pool, georef: Georef): Promise<void> {
  const result = await pool.query<{ projected: boolean; metric: boolean }>(
    `SELECT (srtext LIKE 'PROJCS%') AS projected,
            (proj4text LIKE '%+units=m%' OR srtext LIKE '%UNIT["metre"%') AS metric
       FROM spatial_ref_sys
      WHERE srid = $1`,
    [georef.epsg],
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new ApiError(422, 'validation_failed', 'Mã EPSG không tồn tại.', {
      fields: [{ path: 'georef.epsg', message: 'Mã EPSG không có trong spatial_ref_sys.' }],
    });
  }
  if (!row.projected) {
    throw new ApiError(
      422,
      'validation_failed',
      'Cần hệ tọa độ phẳng (mét), ví dụ VN-2000 hoặc UTM.',
      {
        fields: [
          {
            path: 'georef.epsg',
            message: 'Cần hệ tọa độ phẳng (mét), ví dụ VN-2000 hoặc UTM.',
          },
        ],
      },
    );
  }
  if (!row.metric) {
    throw new ApiError(
      422,
      'validation_failed',
      'Cần hệ tọa độ phẳng (mét), ví dụ VN-2000 hoặc UTM.',
      {
        fields: [
          {
            path: 'georef.epsg',
            message: 'Cần hệ tọa độ phẳng dùng mét, ví dụ VN-2000 hoặc UTM.',
          },
        ],
      },
    );
  }
}

function sqlNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error('georef number khong huu han');
  return String(value);
}

/**
 * Biểu thức `ST_AsGeoJSON` cho cột hình học.
 *
 * `model`: giữ tọa độ bản vẽ như cũ. `EPSG:4326`: affine (xoay → tỉ lệ →
 * dịch gốc), `ST_SetSRID(epsg)`, `ST_Transform(4326)`, `ST_ForcePolygonCCW`
 * (RFC 7946 §3.1.6: vòng ngoài ngược chiều kim đồng hồ), 7 chữ số thập phân.
 */
export function geometryGeoJsonSql(
  column: string,
  georef: Georef | null,
  crs: Crs,
): string {
  if (crs === 'model' || georef === null) return `ST_AsGeoJSON(${column})`;
  const radians = (georef.rotationDeg * Math.PI) / 180;
  const scale = sqlNumber(georef.scale);
  return (
    `ST_AsGeoJSON(ST_ForcePolygonCCW(` +
    `ST_Transform(ST_SetSRID(ST_Translate(` +
    `ST_Scale(ST_Rotate(${column}, ${sqlNumber(radians)}), ${scale}, ${scale}), ` +
    `${sqlNumber(georef.originX)}, ${sqlNumber(georef.originY)}), ${georef.epsg}), 4326)), 7)`
  );
}

/**
 * Envelope lọc `bbox` trong không gian bản vẽ.
 *
 * `model`: `bbox` đã là tọa độ bản vẽ. `EPSG:4326`: envelope kinh/vĩ độ được
 * `ST_Transform` về EPSG nguồn rồi affine ngược (dịch gốc, xoay ngược, chia
 * tỉ lệ), để vẫn dùng chỉ mục GIST trên `blob_geom.bbox` (không quét bảng).
 */
export function bboxEnvelopeSql(georef: Georef | null, crs: Crs): string {
  const local = 'ST_MakeEnvelope($4::float8, $5::float8, $6::float8, $7::float8, 0)';
  if (crs === 'model' || georef === null) return local;
  const radians = (georef.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const scale = georef.scale;
  const a = cos / scale;
  const b = sin / scale;
  const d = -sin / scale;
  const e = cos / scale;
  const xoff = -((cos * georef.originX + sin * georef.originY) / scale);
  const yoff = (sin * georef.originX - cos * georef.originY) / scale;
  return (
    `ST_SetSRID(ST_Envelope(ST_Affine(` +
    `ST_Transform(ST_MakeEnvelope($4::float8, $5::float8, $6::float8, $7::float8, 4326), ${georef.epsg}), ` +
    `${sqlNumber(a)}, ${sqlNumber(b)}, ${sqlNumber(d)}, ${sqlNumber(e)}, ` +
    `${sqlNumber(xoff)}, ${sqlNumber(yoff)})), 0)`
  );
}

/** `bbox` khi crs=4326 là kinh độ, vĩ độ; kiểm miền để báo lỗi sớm. */
export function validateWgs84BBox(bbox: readonly number[] | undefined): void {
  if (bbox === undefined) return;
  const [minX, minY, maxX, maxY] = bbox as [number, number, number, number];
  if (minX < -180 || minX > 180 || maxX < -180 || maxX > 180) {
    throw new ApiError(422, 'validation_failed', '`bbox` kinh độ phải trong [-180; 180].', {
      fields: [{ path: 'bbox', message: 'Kinh độ phải trong [-180; 180].' }],
    });
  }
  if (minY < -90 || minY > 90 || maxY < -90 || maxY > 90) {
    throw new ApiError(422, 'validation_failed', '`bbox` vĩ độ phải trong [-90; 90].', {
      fields: [{ path: 'bbox', message: 'Vĩ độ phải trong [-90; 90].' }],
    });
  }
}

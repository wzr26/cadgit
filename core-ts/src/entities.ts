/**
 * Schema của entity — `spec/format.md` §6 và §10.
 *
 * Có hai bộ schema:
 *  - **blob**: thân object đã lượng tử (số nguyên), là dạng được băm và lưu trong kho.
 *  - **wt**: dạng working tree của `spec/format.md` §10, cùng TÊN trường nhưng
 *    giá trị là số thực của bản vẽ.
 *
 * Quy tắc "trường có giá trị mặc định thì bỏ hẳn" (`spec/format.md` §2.6) được
 * kiểm tra ngay trong schema blob: đọc một blob mà vẫn còn trường mặc định là
 * `bad_object`/`bad_schema`, vì nếu một bên ghi mặc định còn bên kia bỏ thì mã băm
 * sẽ lệch nhau.
 */

import { z } from 'zod';

import { CoreError } from './errors.js';
import { DEFAULT_NORMAL_Q9, MAX_SAFE_INTEGER } from './numbers.js';
import {
  isEntityColor,
  isEntityLineweight,
  isEntityLinetype,
  isFoldedName,
  isLinetypeName,
} from './names.js';

/** Thân blob tối đa 1 MiB (`spec/format.md` §6). */
export const MAX_BODY_BYTES = 1024 * 1024;

/** `contents` tối đa 100.000 ký tự (`spec/format.md` §6). */
export const MAX_CONTENTS_LENGTH = 100000;

/** Số đỉnh tối đa 100.000 (`spec/format.md` §6). */
export const MAX_VERTICES = 100000;

/** Giá trị mặc định của `widthFactor` sau khi lượng tử. */
export const DEFAULT_WIDTH_FACTOR_Q9 = 1000000000;

/** Giá trị mặc định của `attachment` của MText. */
export const DEFAULT_ATTACHMENT = 1;

// ---------------------------------------------------------------- số
/** Số nguyên an toàn, dùng cho mọi giá trị đã lượng tử. */
const safeInt = z.number().int().min(-MAX_SAFE_INTEGER).max(MAX_SAFE_INTEGER);

/**
 * Số thực của bản vẽ. Cho phép `NaN` và `±Infinity` để lớp lượng tử quyết định
 * mã lỗi (`number_out_of_range`) thay vì báo lỗi schema.
 */
const realNumber = z.custom<number>((value) => typeof value === 'number', {
  message: 'phai la so thuc',
});

const blobPoint = z.tuple([safeInt, safeInt, safeInt]);
const wtPoint = z.tuple([realNumber, realNumber, realNumber]);

// ---------------------------------------------------------------- props
/** Thuộc tính của entity trong blob (`spec/format.md` §4.3). */
export const blobPropsSchema = z.strictObject({
  color: z.string().refine(isEntityColor, { message: 'mau khong hop le' }),
  linetype: z.string().refine(isEntityLinetype, { message: 'linetype khong hop le' }),
  lineweight: z.string().refine(isEntityLineweight, { message: 'lineweight khong hop le' }),
});

/**
 * Thuộc tính của entity trong working tree.
 *
 * Thiếu thì lấy mặc định `bylayer`/`bylayer`/`bylayer`; trong blob ba trường này
 * LUÔN được ghi vì chúng không có giá trị mặc định (`spec/format.md` §4.3).
 */
export const wtPropsSchema = z.object({
  color: z.string().refine(isEntityColor, { message: 'mau khong hop le' }).default('bylayer'),
  linetype: z.string().refine(isLinetypeName, { message: 'linetype khong hop le' }).default('bylayer'),
  lineweight: z.string().refine(isEntityLineweight, { message: 'lineweight khong hop le' }).default('bylayer'),
});

// ---------------------------------------------------------------- helpers
function isDefaultNormal(value: readonly number[] | undefined): boolean {
  if (value === undefined) return false;
  if (value.length !== DEFAULT_NORMAL_Q9.length) return false;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] !== DEFAULT_NORMAL_Q9[i]) return false;
  }
  return true;
}

/** Trường `normal` của blob: mặc định thì phải bỏ hẳn. */
const blobNormal = blobPoint
  .optional()
  .refine((value) => !isDefaultNormal(value), {
    message: 'normal mac dinh [0,0,1000000000] phai duoc bo khoi blob',
  });

/** Trường `normal` của working tree: có thể có hoặc không. */
const wtNormal = wtPoint.optional();

/** Trường `elevation` của blob: mặc định 0 thì phải bỏ hẳn. */
const blobElevation = safeInt
  .optional()
  .refine((value) => value !== 0, { message: 'elevation mac dinh 0 phai duoc bo khoi blob' });

/** Trường `closed` của blob: chỉ ghi khi giá trị là `true`. */
const blobClosed = z.literal(true).optional();

/** Trường `closed` của working tree. */
const wtClosed = z.boolean().optional();

/** `style` trong blob: đã gấp chữ ASCII. */
const blobStyle = z.string().refine(isFoldedName, { message: 'style phai da gap chu ASCII' });

/** `style` trong working tree: gấp chữ khi ghi vào blob. */
const wtStyle = z.string().refine(isLinetypeName, { message: 'style khong hop le' });

// ---------------------------------------------------------------- geom blob
const blobLineGeom = z.strictObject({
  start: blobPoint,
  end: blobPoint,
});

const blobPointGeom = z.strictObject({
  position: blobPoint,
});

const blobCircleGeom = z.strictObject({
  center: blobPoint,
  radius: safeInt.positive(),
  normal: blobNormal,
});

const blobArcGeom = z.strictObject({
  center: blobPoint,
  radius: safeInt.positive(),
  startAngle: safeInt,
  endAngle: safeInt,
  normal: blobNormal,
});

const blobEllipseGeom = z
  .strictObject({
    center: blobPoint,
    majorAxis: blobPoint,
    radiusRatio: safeInt.positive().max(1000000000),
    closed: blobClosed,
    startParam: safeInt.optional(),
    endParam: safeInt.optional(),
    normal: blobNormal,
  })
  .refine(
    (value) =>
      value.closed === undefined
        ? value.startParam !== undefined && value.endParam !== undefined
        : value.startParam === undefined && value.endParam === undefined,
    { message: 'startParam va endParam chi ghi khi ellipse khong closed' },
  );

const blobLwPolylineGeom = z.strictObject({
  vertices: z.array(z.tuple([safeInt, safeInt, safeInt, safeInt, safeInt])),
  closed: blobClosed,
  elevation: blobElevation,
  normal: blobNormal,
});

const blobPolyline2dGeom = z.strictObject({
  vertices: z.array(z.tuple([safeInt, safeInt, safeInt])),
  closed: blobClosed,
  elevation: blobElevation,
  normal: blobNormal,
});

const blobPolyline3dGeom = z.strictObject({
  vertices: z.array(blobPoint),
  closed: blobClosed,
});

const blobTextGeom = z
  .strictObject({
    position: blobPoint,
    height: safeInt,
    rotation: safeInt,
    contents: z.string(),
    style: blobStyle,
    widthFactor: safeInt
      .optional()
      .refine((value) => value !== DEFAULT_WIDTH_FACTOR_Q9, {
        message: 'widthFactor mac dinh 1000000000 phai duoc bo khoi blob',
      }),
    oblique: safeInt
      .optional()
      .refine((value) => value !== 0, { message: 'oblique mac dinh 0 phai duoc bo khoi blob' }),
    hAlign: safeInt
      .optional()
      .refine((value) => value !== 0, { message: 'hAlign mac dinh 0 phai duoc bo khoi blob' }),
    vAlign: safeInt
      .optional()
      .refine((value) => value !== 0, { message: 'vAlign mac dinh 0 phai duoc bo khoi blob' }),
    alignPoint: blobPoint.optional(),
    mirrorX: z.literal(true).optional(),
    mirrorY: z.literal(true).optional(),
    normal: blobNormal,
  })
  .refine(
    (value) => {
      // Trong blob, gia tri 0 da bi bo nen "co hAlign" = "hAlign khac 0".
      const aligned = value.hAlign !== undefined || value.vAlign !== undefined;
      return aligned ? value.alignPoint !== undefined : value.alignPoint === undefined;
    },
    {
      message:
        'alignPoint bat buoc khi hAlign hoac vAlign khac 0, va khong duoc co khi ca hai bang 0',
    },
  );

const blobMTextGeom = z.strictObject({
  location: blobPoint,
  width: safeInt
    .optional()
    .refine((value) => value !== 0, { message: 'width mac dinh 0 phai duoc bo khoi blob' }),
  height: safeInt,
  rotation: safeInt,
  contents: z.string(),
  style: blobStyle,
  attachment: safeInt
    .min(1)
    .max(9)
    .optional()
    .refine((value) => value !== DEFAULT_ATTACHMENT, {
      message: 'attachment mac dinh 1 phai duoc bo khoi blob',
    }),
  normal: blobNormal,
});

// ---------------------------------------------------------------- geom wt
const wtLineGeom = z.object({
  start: wtPoint,
  end: wtPoint,
});

const wtPointGeom = z.object({
  position: wtPoint,
});

const wtCircleGeom = z.object({
  center: wtPoint,
  radius: realNumber,
  normal: wtNormal,
});

const wtArcGeom = z.object({
  center: wtPoint,
  radius: realNumber,
  startAngle: realNumber,
  endAngle: realNumber,
  normal: wtNormal,
});

const wtEllipseGeom = z.object({
  center: wtPoint,
  majorAxis: wtPoint,
  radiusRatio: realNumber,
  closed: wtClosed,
  startParam: realNumber.optional(),
  endParam: realNumber.optional(),
  normal: wtNormal,
});

const wtLwPolylineGeom = z.object({
  vertices: z.array(z.tuple([realNumber, realNumber, realNumber, realNumber, realNumber])),
  closed: wtClosed,
  elevation: realNumber.optional(),
  normal: wtNormal,
});

const wtPolyline2dGeom = z.object({
  vertices: z.array(z.tuple([realNumber, realNumber, realNumber])),
  closed: wtClosed,
  elevation: realNumber.optional(),
  normal: wtNormal,
});

const wtPolyline3dGeom = z.object({
  vertices: z.array(wtPoint),
  closed: wtClosed,
});

const wtTextGeom = z.object({
  position: wtPoint,
  height: realNumber,
  rotation: realNumber,
  contents: z.string(),
  style: wtStyle,
  widthFactor: realNumber.optional(),
  oblique: realNumber.optional(),
  hAlign: realNumber.optional(),
  vAlign: realNumber.optional(),
  alignPoint: wtPoint.optional(),
  mirrorX: z.boolean().optional(),
  mirrorY: z.boolean().optional(),
  normal: wtNormal,
}).refine(
  (value) => {
    // Working tree: can le khac trai thi phai co alignPoint. Can trai thi
    // alignPoint thua van duoc bo khi ghi blob (quy tac 3 cua PM, 22/10/2026).
    const aligned =
      (value.hAlign !== undefined && value.hAlign !== 0) ||
      (value.vAlign !== undefined && value.vAlign !== 0);
    return !aligned || value.alignPoint !== undefined;
  },
  { message: 'alignPoint bat buoc khi hAlign hoac vAlign khac 0' },
);

const wtMTextGeom = z.object({
  location: wtPoint,
  width: realNumber.optional(),
  height: realNumber,
  rotation: realNumber,
  contents: z.string(),
  style: wtStyle,
  attachment: realNumber.optional(),
  normal: wtNormal,
});

// ---------------------------------------------------------------- entity
/** Mười kiểu entity được hỗ trợ ở phiên bản 1 (`spec/format.md` §6). */
export const ENTITY_TYPES = [
  'Line',
  'Point',
  'Circle',
  'Arc',
  'Ellipse',
  'LWPolyline',
  'Polyline2d',
  'Polyline3d',
  'Text',
  'MText',
] as const;

/** Tên kiểu entity. */
export type EntityType = (typeof ENTITY_TYPES)[number];

/** Thân blob của một entity: `{"geom":…,"props":…,"type":…,"v":1}`. */
export const blobEntitySchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('Line'), geom: blobLineGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Point'), geom: blobPointGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Circle'), geom: blobCircleGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Arc'), geom: blobArcGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Ellipse'), geom: blobEllipseGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('LWPolyline'), geom: blobLwPolylineGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Polyline2d'), geom: blobPolyline2dGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Polyline3d'), geom: blobPolyline3dGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('Text'), geom: blobTextGeom, props: blobPropsSchema, v: z.literal(1) }),
  z.strictObject({ type: z.literal('MText'), geom: blobMTextGeom, props: blobPropsSchema, v: z.literal(1) }),
]);

/** Entity trong working tree (`spec/format.md` §10, không có `handle`). */
export const wtEntitySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Line'), geom: wtLineGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Point'), geom: wtPointGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Circle'), geom: wtCircleGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Arc'), geom: wtArcGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Ellipse'), geom: wtEllipseGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('LWPolyline'), geom: wtLwPolylineGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Polyline2d'), geom: wtPolyline2dGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Polyline3d'), geom: wtPolyline3dGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('Text'), geom: wtTextGeom, props: wtPropsSchema }),
  z.object({ type: z.literal('MText'), geom: wtMTextGeom, props: wtPropsSchema }),
]);

/** Thân blob đã lượng tử. */
export type BlobEntity = z.output<typeof blobEntitySchema>;

/** Entity dạng working tree, sau khi đã áp mặc định. */
export type WtEntity = z.output<typeof wtEntitySchema>;

/** Entity dạng working tree, trước khi áp mặc định. */
export type WtEntityInput = z.input<typeof wtEntitySchema>;

/** Thuộc tính của entity trong working tree. */
export type WtProps = z.output<typeof wtPropsSchema>;

/** Thuộc tính của entity trong blob. */
export type BlobProps = z.output<typeof blobPropsSchema>;

// ---------------------------------------------------------------- giới hạn
function tooLarge(message: string, details: Readonly<Record<string, unknown>> = {}): CoreError {
  return new CoreError('entity_too_large', message, details);
}

/**
 * Kiểm tra giới hạn kích thước của `spec/format.md` §6.
 *
 * Vượt giới hạn thì từ chối entity với lỗi `entity_too_large`.
 */
export function assertEntityLimits(entity: WtEntity): void {
  const geom = entity.geom as { contents?: unknown; vertices?: unknown };

  if (typeof geom.contents === 'string' && geom.contents.length > MAX_CONTENTS_LENGTH) {
    throw tooLarge('contents qua gioi han', {
      limit: MAX_CONTENTS_LENGTH,
      actual: geom.contents.length,
    });
  }

  if (Array.isArray(geom.vertices) && geom.vertices.length > MAX_VERTICES) {
    throw tooLarge('so dinh qua gioi han', {
      limit: MAX_VERTICES,
      actual: geom.vertices.length,
    });
  }
}

/** Kiểm tra giới hạn kích thước của thân blob đã ghi (1 MiB). */
export function assertBodySize(body: string): void {
  const bytes = Buffer.byteLength(body, 'utf8');
  if (bytes > MAX_BODY_BYTES) {
    throw tooLarge('than blob qua 1 MiB', { limit: MAX_BODY_BYTES, actual: bytes });
  }
}

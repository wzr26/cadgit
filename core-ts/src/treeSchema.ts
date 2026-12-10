/**
 * Đọc NGHIÊM NGẶT thân object của cây và commit — `spec/format.md` §7 và §8.
 *
 * Một nơi duy nhất định nghĩa "thân này có đúng là của cây/commit không". Mọi
 * object đọc từ nguồn ngoài (server, kho `.cadgit` của client) đều phải qua đây.
 *
 * Mỗi hàm `parse*Body` nhận **chuỗi thân** và:
 *  1. kiểm tra thân là JSON chuẩn hóa (đọc → ghi lại → so từng byte);
 *  2. kiểm schema (đúng kiểu, đúng khoá, không khoá lạ);
 *  3. kiểm các quy tắc còn lại của §7.1–§7.3 và §8.
 *
 * Lỗi luôn là `bad_object` kèm `details.reason`:
 *  - `not_canonical` — thân không phải JSON chuẩn hóa;
 *  - `bad_schema` — sai kiểu, thiếu trường, thừa khoá, giá trị ngoài miền;
 *  - `tree_invariant` — vi phạm bất biến §7.4 (danh sách không sắp xếp, trùng,
 *    bucket rỗng, sai tiền tố bucket, `KEY` lệch tên).
 */

import { z } from 'zod';

import { canonicalize, compareCodePoints, parseCanonical } from './canonical.js';
import { badObject, badSchema, treeInvariant } from './errors.js';
import {
  HASH_PATTERN,
  OID_PATTERN,
  isLayerColor,
  isLayerLinetype,
  isLayerLineweight,
  isLayerName,
} from './names.js';

/** Thân của một bucket (`spec/format.md` §7.1). */
export interface BucketBody {
  readonly objects: ReadonlyArray<readonly [string, string]>;
  readonly t: 'bucket';
  readonly v: 1;
}

/** Thân của một layer tree (`spec/format.md` §7.2). */
export interface LayerBody {
  readonly buckets: ReadonlyArray<readonly [string, string]>;
  readonly name: string;
  readonly props: {
    readonly color: string;
    readonly linetype: string;
    readonly lineweight: string;
    readonly description?: string;
  };
  readonly t: 'layer';
  readonly v: 1;
}

/** Thân của một root (`spec/format.md` §7.3). */
export interface RootBody {
  readonly layers: ReadonlyArray<readonly [string, string]>;
  readonly t: 'root';
  readonly v: 1;
}

/** Thân của một commit (`spec/format.md` §8). */
export interface CommitBody {
  readonly author: { readonly id: number; readonly name: string };
  readonly message: string;
  readonly parents: ReadonlyArray<string>;
  readonly time: string;
  readonly tree: string;
  readonly v: 1;
}

const oidSchema = z.string().regex(OID_PATTERN, 'oid phai la UUID v4 viet thuong');
const hashSchema = z.string().regex(HASH_PATTERN, 'ma bam phai la 64 ky tu hex thuong');
const bucketKeySchema = z.string().regex(/^[0-9a-f]{2}$/, 'khoa bucket phai la 2 ky tu hex thuong');

const bucketSchema = z.strictObject({
  objects: z.array(z.tuple([oidSchema, hashSchema])),
  t: z.literal('bucket'),
  v: z.literal(1),
});

const layerSchema = z.strictObject({
  buckets: z.array(z.tuple([bucketKeySchema, hashSchema])),
  name: z.string().min(1, 'ten layer khong duoc rong').max(255, 'ten layer qua 255 ky tu'),
  props: z.strictObject({
    color: z.string().refine(isLayerColor, 'mau cua layer phai la aci: hoac rgb:'),
    linetype: z.string().refine(isLayerLinetype, 'linetype cua layer khong duoc la bylayer hay byblock'),
    lineweight: z
      .string()
      .refine(isLayerLineweight, 'lineweight cua layer khong duoc la bylayer hay byblock'),
    description: z.string().max(255, 'description qua 255 ky tu').optional(),
  }),
  t: z.literal('layer'),
  v: z.literal(1),
});

const rootSchema = z.strictObject({
  layers: z.array(z.tuple([z.string().min(1), hashSchema])),
  t: z.literal('root'),
  v: z.literal(1),
});

const commitSchema = z.strictObject({
  author: z.strictObject({
    id: z.number().int().positive('id cua tac gia phai la so nguyen duong'),
    name: z.string().min(1, 'ten tac gia khong duoc rong').max(200, 'ten tac gia qua 200 ky tu'),
  }),
  message: z.string().min(1, 'message khong duoc rong').max(5000, 'message qua 5000 ky tu'),
  parents: z.array(hashSchema).max(2, 'commit co toi da 2 cha'),
  time: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, 'time phai co dang YYYY-MM-DDTHH:MM:SSZ'),
  tree: hashSchema,
  v: z.literal(1),
});

/** Kiểm tra thân là JSON chuẩn hóa và trả về giá trị đã parse. */
function parseChecked(body: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw badObject('not_canonical', 'Thân object không phải JSON hợp lệ.');
  }
  let rewritten: string;
  try {
    rewritten = canonicalize(parsed);
  } catch {
    throw badObject('not_canonical', 'Thân object không phải JSON chuẩn hóa.');
  }
  if (rewritten !== body) {
    throw badObject('not_canonical', 'Thân object không phải JSON chuẩn hóa.');
  }
  return parsed;
}

/** Chuyển lỗi zod thành `bad_object` / `bad_schema`. */
function schemaError(error: z.ZodError, what: string): never {
  const issue = error.issues[0];
  throw badSchema(`${what} không khớp schema.`, {
    path: issue?.path.map(String).join('.') ?? '',
    issues: error.issues.map((item) => ({
      path: item.path.map(String).join('.'),
      message: item.message,
    })),
  });
}

/** Kiểm tra danh sách sắp tăng theo byte và không trùng. */
function checkSortedUnique(values: readonly string[], what: string): void {
  for (let i = 1; i < values.length; i += 1) {
    const previous = values[i - 1];
    const current = values[i];
    if (previous === undefined || current === undefined) continue;
    if (previous === current) {
      throw treeInvariant(`${what} có phần tử trùng.`, { value: current });
    }
    if (compareCodePoints(previous, current) > 0) {
      throw treeInvariant(`${what} không sắp xếp theo byte.`, { previous, current });
    }
  }
}

/**
 * Đọc thân một bucket (`spec/format.md` §7.1).
 *
 * Ngoài schema: bucket không rỗng, `oid` sắp tăng không trùng, và mọi `oid`
 * trong bucket có cùng hai ký tự hex đầu.
 */
export function parseBucketBody(body: string): BucketBody {
  const parsed = bucketSchema.safeParse(parseChecked(body));
  if (!parsed.success) schemaError(parsed.error, 'Bucket');
  const value = parsed.data;

  if (value.objects.length === 0) {
    throw treeInvariant('Bucket không được rỗng.');
  }

  const oids = value.objects.map((entry) => entry[0]);
  checkSortedUnique(oids, 'bucket.objects');

  const prefix = oids[0]?.slice(0, 2);
  for (const oid of oids) {
    if (oid.slice(0, 2) !== prefix) {
      throw treeInvariant('Mọi oid trong một bucket phải có cùng tiền tố.', { oid });
    }
  }

  return value;
}

/**
 * Đọc thân một layer tree (`spec/format.md` §7.2).
 *
 * Ngoài schema: tên hợp lệ (1–255 ký tự, NFC, không ký tự cấm), `buckets` sắp
 * tăng không trùng.
 */
export function parseLayerBody(body: string): LayerBody {
  const parsed = layerSchema.safeParse(parseChecked(body));
  if (!parsed.success) schemaError(parsed.error, 'Layer tree');
  const value = parsed.data;

  if (!isLayerName(value.name)) {
    throw badSchema('Tên layer không hợp lệ.', { path: 'name' });
  }
  if (value.name.normalize('NFC') !== value.name) {
    throw badSchema('Tên layer phải ở dạng NFC.', { path: 'name' });
  }

  checkSortedUnique(
    value.buckets.map((entry) => entry[0]),
    'layer.buckets',
  );

  return value;
}

/**
 * Đọc thân một root (`spec/format.md` §7.3).
 *
 * Ngoài schema: `layers` sắp tăng không trùng.
 */
export function parseRootBody(body: string): RootBody {
  const parsed = rootSchema.safeParse(parseChecked(body));
  if (!parsed.success) schemaError(parsed.error, 'Root');
  const value = parsed.data;

  checkSortedUnique(
    value.layers.map((entry) => entry[0]),
    'root.layers',
  );

  return value;
}

/** Kiểm tra `time` là ngày giờ có thật, không chỉ đúng hình dạng. */
function isRealTimestamp(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/.exec(value);
  if (match === null) return false;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)),
  );
  if (Number.isNaN(date.getTime())) return false;
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day) &&
    date.getUTCHours() === Number(hour) &&
    date.getUTCMinutes() === Number(minute) &&
    date.getUTCSeconds() === Number(second)
  );
}

/**
 * Đọc thân một commit (`spec/format.md` §8).
 *
 * Ngoài schema: `message` sau NFC không được chỉ gồm khoảng trắng, `parents`
 * không trùng nhau, `time` là ngày giờ có thật.
 */
export function parseCommitBody(body: string): CommitBody {
  const parsed = commitSchema.safeParse(parseChecked(body));
  if (!parsed.success) schemaError(parsed.error, 'Commit');
  const value = parsed.data;

  const message = value.message.normalize('NFC');
  if (message.trim().length === 0) {
    throw badSchema('Message không được chỉ gồm khoảng trắng.', { path: 'message' });
  }
  if (value.parents.length > 2) {
    throw badSchema('Commit không được có quá 2 cha.', { path: 'parents' });
  }
  // Cha trùng nhau là lỗi *schema* của commit, không phải bất biến của cây.
  for (let i = 1; i < value.parents.length; i += 1) {
    const previous = value.parents[i - 1];
    const current = value.parents[i];
    if (previous !== undefined && current !== undefined && previous === current) {
      throw badSchema('Commit không được có hai cha giống nhau.', { path: 'parents' });
    }
  }
  if (!isRealTimestamp(value.time)) {
    throw badSchema('Time không phải ngày giờ có thật.', { path: 'time' });
  }

  return { ...value, message };
}

/** Đọc thân đã biết là canonical (dùng khi nơi gọi đã tự kiểm). */
export function parseCanonicalBody(body: string): unknown {
  return parseCanonical(body);
}

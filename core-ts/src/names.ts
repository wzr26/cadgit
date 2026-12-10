/**
 * Tên, chuỗi và thuộc tính chung — `spec/format.md` §4.
 *
 * Chỉ gấp chữ ASCII: `toUpperCase()`/`toLowerCase()` của JavaScript đổi `ß` thành
 * `SS` và đổi `İ`, nên C# và JavaScript sẽ khác nhau. Vì vậy hai hàm gấp chữ tự viết.
 */

import { badSchema, CoreError } from './errors.js';

/** Độ dài tối đa của tên layer, tên linetype và tên style. */
export const MAX_NAME_LENGTH = 255;

/** `lowerAscii(s)`: đổi `A–Z` thành `a–z`, không đụng ký tự nào khác. */
export function lowerAscii(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    out += code >= 0x41 && code <= 0x5a ? String.fromCharCode(code + 0x20) : s.charAt(i);
  }
  return out;
}

/** `upperAscii(s)`: đổi `a–z` thành `A–Z`, không đụng ký tự nào khác. */
export function upperAscii(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    out += code >= 0x61 && code <= 0x7a ? String.fromCharCode(code - 0x20) : s.charAt(i);
  }
  return out;
}

/**
 * `layerKey(name) = upperAscii(NFC(name))` (`spec/format.md` §4.2).
 *
 * Layer `Nha` và `NHA` là cùng một layer. Tên hiển thị gốc giữ trong layer tree.
 */
export function layerKey(name: string): string {
  return upperAscii(name.normalize('NFC'));
}

/** Mẫu của `oid`: UUID phiên bản 4 viết thường (`spec/format.md` §4.4). */
export const OID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Mẫu của mã băm: 64 ký tự hex thường. */
export const HASH_PATTERN = /^[0-9a-f]{64}$/;

/** Kiểm tra `oid` có đúng dạng không. */
export function isOid(value: string): boolean {
  return OID_PATTERN.test(value);
}

/** Kiểm tra `oid`, ném lỗi nếu sai. */
export function assertOid(value: string): string {
  if (!isOid(value)) {
    throw badSchema('oid khong hop le', { value });
  }
  return value;
}

/** Bucket của một `oid` là hai ký tự hex đầu (`spec/format.md` §4.4). */
export function bucketOf(oid: string): string {
  return assertOid(oid).slice(0, 2);
}

const ACI_PATTERN = /^aci:([1-9][0-9]{0,2})$/;
const RGB_PATTERN = /^rgb:(0|[1-9][0-9]{0,2}),(0|[1-9][0-9]{0,2}),(0|[1-9][0-9]{0,2})$/;

/** Màu dạng `aci:N`, N từ 1 đến 255. */
export function isAciColor(value: string): boolean {
  const match = ACI_PATTERN.exec(value);
  if (match === null) return false;
  const n = Number(match[1]);
  return n >= 1 && n <= 255;
}

/** Màu dạng `rgb:R,G,B`, mỗi số 0–255, không có khoảng trắng. */
export function isRgbColor(value: string): boolean {
  const match = RGB_PATTERN.exec(value);
  if (match === null) return false;
  return Number(match[1]) <= 255 && Number(match[2]) <= 255 && Number(match[3]) <= 255;
}

/** Màu hợp lệ của entity: `bylayer`, `byblock`, `aci:N`, `rgb:R,G,B`. */
export function isEntityColor(value: string): boolean {
  return value === 'bylayer' || value === 'byblock' || isAciColor(value) || isRgbColor(value);
}

/** Màu hợp lệ của layer: chỉ `aci:N` hoặc `rgb:R,G,B`. */
export function isLayerColor(value: string): boolean {
  return isAciColor(value) || isRgbColor(value);
}

/** Tên linetype: không rỗng, không quá dài, không có ký tự điều khiển. */
export function isLinetypeName(value: string): boolean {
  if (value.length === 0 || value.length > MAX_NAME_LENGTH) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}

/**
 * Tên đã gấp chữ ASCII và chuẩn hóa NFC — dạng lưu trong blob
 * (`spec/format.md` §4.3).
 *
 * Không dùng phép so sánh bằng `lowerAscii(value.normalize('NFC')) === value`: NFC
 * có thể tạo ra chữ hoa ASCII từ một ký tự không phải ASCII, lúc đó tên đã gấp
 * vẫn hợp lệ. Vì vậy kiểm tra "không còn chữ hoa ASCII nào".
 */
export function isFoldedName(value: string): boolean {
  if (!isLinetypeName(value)) return false;
  if (value.normalize('NFC') !== value) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0x41 && code <= 0x5a) return false;
  }
  return true;
}

/** Linetype hợp lệ của entity: `bylayer`, `byblock`, hoặc tên đã gấp. */
export function isEntityLinetype(value: string): boolean {
  return value === 'bylayer' || value === 'byblock' || isFoldedName(value);
}

/** Linetype hợp lệ của layer: chỉ tên đã gấp, không dùng `bylayer`/`byblock`. */
export function isLayerLinetype(value: string): boolean {
  return value !== 'bylayer' && value !== 'byblock' && isFoldedName(value);
}

const LINEWEIGHT_PATTERN = /^lw:(0|[1-9][0-9]{0,2})$/;

/** Lineweight dạng `lw:N`, N là số nguyên 0–211 (đơn vị 1/100 mm). */
export function isLineweightValue(value: string): boolean {
  const match = LINEWEIGHT_PATTERN.exec(value);
  if (match === null) return false;
  return Number(match[1]) <= 211;
}

/** Lineweight hợp lệ của entity: `bylayer`, `byblock`, `default`, `lw:N`. */
export function isEntityLineweight(value: string): boolean {
  return value === 'bylayer' || value === 'byblock' || value === 'default' || isLineweightValue(value);
}

/** Lineweight hợp lệ của layer: `default` hoặc `lw:N`. */
export function isLayerLineweight(value: string): boolean {
  return value === 'default' || isLineweightValue(value);
}

/** Tên layer hợp lệ (`spec/format.md` §7.2). */
export function isLayerName(value: string): boolean {
  if (value.length === 0 || value.length > MAX_NAME_LENGTH) return false;
  const forbidden = '<>/\\":;?*|,=`';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
    if (forbidden.includes(value.charAt(i))) return false;
  }
  return true;
}

/** Kiểm tra `oid` và ném lỗi nếu sai, dùng khi đọc dữ liệu bên ngoài. */
export function requireOid(value: string): string {
  if (!isOid(value)) {
    throw new CoreError('bad_object', 'oid khong hop le', { reason: 'bad_schema', value });
  }
  return value;
}

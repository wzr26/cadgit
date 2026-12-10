/**
 * JSON chuẩn hóa — `spec/format.md` §2.
 *
 * Bộ ghi viết TỰ viết, không dùng hàm ghi chuỗi sẵn có của JSON: các thư viện
 * khác nhau ở chỗ escape chuỗi, mà thân object phải khớp từng byte giữa
 * TypeScript và C#.
 *
 * Khi đọc một object, thân nhận được phải bằng ĐÚNG chuỗi chuẩn hóa của chính nó
 * (đọc → ghi lại → so sánh từng byte). Lệch một byte là `not_canonical`.
 */

import { CoreError } from './errors.js';
import { MAX_SAFE_INTEGER } from './numbers.js';

/** Giá trị JSON (không kể `null`, vì `null` không được xuất hiện trong object). */
export type CanonicalValue = string | number | boolean | CanonicalValue[] | CanonicalObject;

/** Object JSON chuẩn hóa. */
export interface CanonicalObject {
  readonly [key: string]: CanonicalValue;
}

/** Độ sâu tối đa khi ghi, để chặn object tự tham chiếu. */
const MAX_DEPTH = 64;

/** Chuẩn hóa chuỗi về NFC (`spec/format.md` §2.3). */
export function normalizeNfc(value: string): string {
  return value.normalize('NFC');
}

/**
 * So sánh hai chuỗi theo thứ tự **điểm mã**, tương đương thứ tự byte UTF-8.
 *
 * Phải dùng điểm mã chứ không dùng `a < b` của JavaScript: so sánh chuỗi trong
 * JavaScript theo đơn vị UTF-16, nên một cặp surrogate (U+10000 trở lên) lại đứng
 * TRƯỚC vùng U+E000–U+FFFF, trong khi byte UTF-8 thì ngược lại.
 */
export function compareCodePoints(a: string, b: string): number {
  const ai = a[Symbol.iterator]();
  const bi = b[Symbol.iterator]();

  for (;;) {
    const x = ai.next();
    const y = bi.next();

    if (x.done === true && y.done === true) return 0;
    if (x.done === true) return -1;
    if (y.done === true) return 1;

    const cx = x.value.codePointAt(0) ?? 0;
    const cy = y.value.codePointAt(0) ?? 0;
    if (cx !== cy) return cx < cy ? -1 : 1;
  }
}

function notCanonical(message: string, details: Readonly<Record<string, unknown>> = {}): CoreError {
  return new CoreError('not_canonical', message, details);
}

/**
 * Ghi một chuỗi JSON theo `spec/format.md` §2.3, **kèm cặp dấu nháy ngoài**.
 *
 * - Chuẩn hóa NFC trước khi ghi.
 * - `"` → `\"`, `\` → `\\`.
 * - 0x08 → `\b`, 0x09 → `\t`, 0x0A → `\n`, 0x0C → `\f`, 0x0D → `\r`.
 * - Mã điều khiển còn lại dưới 0x20 → `\u00xx`, `xx` là hai chữ số hex THƯỜNG.
 * - Mọi ký tự khác ghi nguyên văn, kể cả ký tự không phải ASCII, `/`, 0x7F,
 *   U+2028 và U+2029. KHÔNG escape chúng.
 * - Chuỗi chứa surrogate lẻ là không hợp lệ.
 */
export function writeJsonString(value: string): string {
  const text = normalizeNfc(value);
  let out = '"';

  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : Number.NaN;
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw notCanonical('chuoi chua surrogate le', { index: i });
      }
      out += String.fromCharCode(code, next);
      i += 1;
      continue;
    }

    if (code >= 0xdc00 && code <= 0xdfff) {
      throw notCanonical('chuoi chua surrogate le', { index: i });
    }

    switch (code) {
      case 0x22:
        out += '\\"';
        break;
      case 0x5c:
        out += '\\\\';
        break;
      case 0x08:
        out += '\\b';
        break;
      case 0x09:
        out += '\\t';
        break;
      case 0x0a:
        out += '\\n';
        break;
      case 0x0c:
        out += '\\f';
        break;
      case 0x0d:
        out += '\\r';
        break;
      default:
        if (code < 0x20) {
          out += `\\u${code.toString(16).padStart(4, '0')}`;
        } else {
          out += String.fromCharCode(code);
        }
    }
  }

  return `${out}"`;
}

function writeNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new CoreError('number_out_of_range', 'so phai la so huu han', { value: String(value) });
  }
  if (!Number.isInteger(value)) {
    throw notCanonical('chi duoc ghi so nguyen', { value: String(value) });
  }
  if (Math.abs(value) > MAX_SAFE_INTEGER) {
    throw new CoreError('number_out_of_range', 'so vuot 2^53 - 1', { value: String(value) });
  }
  // Số 0 ghi "0", không bao giờ "-0".
  if (value === 0) return '0';
  return String(value);
}

function writeValue(value: unknown, out: string[], depth: number): void {
  if (depth > MAX_DEPTH) {
    throw notCanonical('do sau qua gioi han');
  }

  if (value === null) {
    throw notCanonical('null khong duoc xuat hien trong object chuan hoa');
  }

  switch (typeof value) {
    case 'string':
      out.push(writeJsonString(value));
      return;
    case 'number':
      out.push(writeNumber(value));
      return;
    case 'boolean':
      out.push(value ? 'true' : 'false');
      return;
    case 'object':
      break;
    default:
      throw notCanonical(`khong ho tro kieu du lieu ${typeof value}`);
  }

  if (Array.isArray(value)) {
    out.push('[');
    for (let i = 0; i < value.length; i += 1) {
      if (i > 0) out.push(',');
      writeValue(value[i], out, depth + 1);
    }
    out.push(']');
    return;
  }

  const source = value as Record<string, unknown>;
  const entries: Array<[string, unknown]> = [];

  for (const key of Object.keys(source)) {
    const item = source[key];
    // Trường không có giá trị thì bỏ hẳn (`spec/format.md` §2.5).
    if (item === undefined) continue;
    entries.push([normalizeNfc(key), item]);
  }

  entries.sort((a, b) => compareCodePoints(a[0], b[0]));

  for (let i = 1; i < entries.length; i += 1) {
    const previous = entries[i - 1];
    const current = entries[i];
    if (previous !== undefined && current !== undefined && previous[0] === current[0]) {
      throw notCanonical('hai khoa chung nhau sau khi chuan hoa NFC', { key: current[0] });
    }
  }

  out.push('{');
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (entry === undefined) continue;
    if (i > 0) out.push(',');
    out.push(writeJsonString(entry[0]));
    out.push(':');
    writeValue(entry[1], out, depth + 1);
  }
  out.push('}');
}

/**
 * Ghi một giá trị thành chuỗi JSON chuẩn hóa theo `spec/format.md` §2.
 *
 * Không khoảng trắng, không xuống dòng. Khóa sắp theo byte UTF-8 tăng dần.
 * Chỉ số nguyên. Không `null`. Trường không có giá trị thì bỏ hẳn.
 */
export function canonicalize(value: unknown): string {
  const out: string[] = [];
  writeValue(value, out, 0);
  return out.join('');
}

/**
 * Đọc một thân object và kiểm tra nó ĐÚNG là chuỗi chuẩn hóa của chính nó.
 *
 * Đọc → ghi lại → so sánh từng byte. Lệch một byte là `not_canonical`
 * (`spec/format.md` §2).
 */
export function parseCanonical(body: string): CanonicalValue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw notCanonical('than khong phai JSON hop le');
  }

  let rewritten: string;
  try {
    rewritten = canonicalize(parsed);
  } catch (error) {
    if (error instanceof CoreError && error.code === 'not_canonical') throw error;
    if (error instanceof CoreError && error.code === 'number_out_of_range') throw error;
    throw notCanonical('than khong phai JSON chuan hoa');
  }

  if (rewritten !== body) {
    throw notCanonical('than khong bang chuoi chuan hoa cua chinh no');
  }

  return parsed as CanonicalValue;
}

/** Kiểm tra một chuỗi có phải JSON chuẩn hóa hay không, không ném lỗi. */
export function isCanonical(body: string): boolean {
  try {
    parseCanonical(body);
    return true;
  } catch {
    return false;
  }
}

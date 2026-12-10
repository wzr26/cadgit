/**
 * Lượng tử hóa số thực sang số nguyên — `spec/format.md` §3.
 *
 * Mọi phép tính dùng đúng binary64 của IEEE 754 để TypeScript và C# cho cùng kết quả.
 * Số thực KHÔNG BAO GIỜ đi vào object; chỉ số nguyên mới được ghi.
 */

import { CoreError } from './errors.js';

/** 2^53 − 1: giá trị tuyệt đối lớn nhất được phép ghi (`spec/format.md` §2.4). */
export const MAX_SAFE_INTEGER = 9007199254740991;

/** Hệ số của `q6`. */
export const Q6_SCALE = 1000000;

/** Hệ số của `q9`. */
export const Q9_SCALE = 1000000000;

/** 2π trong binary64. */
export const TWO_PI = 6.283185307179586;

/** `q9(TWO_PI)`: ngưỡng mà `angle()` gộp về 0. */
export const Q9_TWO_PI = 6283185307;

/**
 * 2^52. Trên ngưỡng này `v - Math.floor(v)` không còn chính xác trong binary64,
 * nên `roundHalfEven` không thể bảo đảm làm tròn nửa chẵn.
 */
const EXACT_LIMIT = 4503599627370496;

function outOfRange(message: string, details: Readonly<Record<string, unknown>> = {}): CoreError {
  return new CoreError('number_out_of_range', message, details);
}

/**
 * Làm tròn nửa chẵn (`spec/format.md` §3.1).
 *
 * Không dùng `Math.round` (làm tròn nửa lên) và không dùng `toFixed` (làm tròn
 * nửa lên theo số thập phân).
 */
export function roundHalfEven(v: number): number {
  if (!Number.isFinite(v)) {
    throw outOfRange('gia tri phai la so huu han', { value: String(v) });
  }
  if (Math.abs(v) >= EXACT_LIMIT) {
    throw outOfRange('gia tri vuot 2^52, khong lam tron chinh xac duoc', { value: String(v) });
  }

  const f = Math.floor(v);
  const d = v - f;

  let r: number;
  if (d < 0.5) {
    r = f;
  } else if (d > 0.5) {
    r = f + 1;
  } else {
    // d === 0.5: chọn số chẵn. `f % 2` âm vẫn cho 0 khi f chẵn.
    r = f % 2 === 0 ? f : f + 1;
  }

  // Không bao giờ trả về -0.
  return r === 0 ? 0 : r;
}

function checkResultInRange(r: number, fn: string): number {
  if (Math.abs(r) > MAX_SAFE_INTEGER) {
    throw outOfRange(`ket qua ${fn} vuot 2^53 - 1`, { value: String(r) });
  }
  return r;
}

/**
 * `q6(x) = roundHalfEven(x * 1000000)` — tọa độ, độ dài, chiều cao, bán kính.
 *
 * Phép nhân là MỘT phép duy nhất, không thay bằng chia hay nhân hai bước.
 */
export function q6(x: number): number {
  return checkResultInRange(roundHalfEven(x * Q6_SCALE), 'q6');
}

/**
 * `q9(x) = roundHalfEven(x * 1000000000)` — góc, tỉ lệ, bulge, thành phần vectơ
 * pháp tuyến, hệ số.
 *
 * Phép nhân là MỘT phép duy nhất, không thay bằng chia hay nhân hai bước.
 */
export function q9(x: number): number {
  return checkResultInRange(roundHalfEven(x * Q9_SCALE), 'q9');
}

/**
 * Chuẩn hóa góc radian về [0, 2π) rồi lượng tử (`spec/format.md` §3.3).
 *
 * Góc xiên (`oblique`) của Text KHÔNG dùng hàm này.
 */
export function angle(a: number): number {
  if (!Number.isFinite(a)) {
    throw outOfRange('gia tri phai la so huu han', { value: String(a) });
  }

  const a1 = a - TWO_PI * Math.floor(a / TWO_PI);
  const n = q9(a1);
  return n >= Q9_TWO_PI ? 0 : n;
}

/** Vectơ pháp tuyến đã lượng tử: `[q9(nx), q9(ny), q9(nz)]` (`spec/format.md` §3.4). */
export type NormalVector = readonly [number, number, number];

/** Vectơ pháp tuyến mặc định: `[0, 0, 1]` (số thực). */
export const DEFAULT_NORMAL: NormalVector = [0, 0, 1];

/** Vectơ pháp tuyến mặc định sau khi lượng tử: `[0, 0, 1000000000]`. */
export const DEFAULT_NORMAL_Q9: NormalVector = [0, 0, Q9_SCALE];

/**
 * Lượng tử vectơ pháp tuyến.
 *
 * Hàm này không tự bỏ giá trị mặc định: việc bỏ trường `normal` là việc của
 * `convert.ts` (`spec/format.md` §3.4, §6).
 */
export function normalVector(normal: readonly number[]): [number, number, number] {
  if (normal.length !== 3) {
    throw new CoreError('bad_object', 'vecto phap tuyen phai co dung 3 thanh phan', {
      reason: 'bad_schema',
      length: normal.length,
    });
  }
  return [q9(valueAt(normal, 0)), q9(valueAt(normal, 1)), q9(valueAt(normal, 2))];
}

function valueAt(values: readonly number[], index: number): number {
  const v = values[index];
  if (v === undefined) {
    throw new CoreError('bad_object', 'vecto phap tuyen phai co dung 3 thanh phan', {
      reason: 'bad_schema',
      index,
    });
  }
  return v;
}

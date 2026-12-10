/**
 * Băm mật khẩu bằng `node:crypto` scrypt.
 *
 * Chuỗi băm: `scrypt$N$r$p$salt$hash` (salt và hash base64). So sánh bằng
 * `timingSafeEqual` để không lộ thời gian.
 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** Tham số scrypt. */
export const SCRYPT_N = 16384;
export const SCRYPT_R = 8;
export const SCRYPT_P = 1;
export const SALT_BYTES = 16;
export const KEY_BYTES = 64;

/** Bộ nhớ tối đa cho scrypt (128 * N * r = 16 MiB, cho dư một chút). */
const MAX_MEM = 64 * 1024 * 1024;

/** Băm mật khẩu, trả về chuỗi `scrypt$N$r$p$salt$hash`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const derived = scryptSync(password, salt, KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

/**
 * Kiểm tra mật khẩu với chuỗi băm đã lưu.
 *
 * Chuỗi băm hỏng (sai định dạng, tham số lạ) bị **từ chối** (trả `false`).
 */
export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 6) return false;
  if (parts[0] !== 'scrypt') return false;

  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (N <= 1 || r <= 0 || p <= 0) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[4] ?? '', 'base64');
    expected = Buffer.from(parts[5] ?? '', 'base64');
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;

  let actual: Buffer;
  try {
    actual = scryptSync(password, salt, expected.length, { N, r, p, maxmem: MAX_MEM });
  } catch {
    return false;
  }

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Băm "mật khẩu giả" để thời gian trả lời khi tài khoản không tồn tại
 * không khác hẳn khi sai mật khẩu.
 */
export function dummyVerify(): void {
  scryptSync('cadgit-dummy-password', randomBytes(SALT_BYTES), KEY_BYTES, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });
}

/**
 * Mẫu layer của quy tắc ảnh hưởng (P7-07).
 *
 * Chỉ có một ký tự đại diện: `*` (khớp mọi chuỗi, kể cả rỗng). Không phân biệt
 * hoa thường (khóa layer của cadgit là chữ hoa). Mọi ký tự khác khớp nguyên văn,
 * nên `_` trong `HIEN_TRANG_*` không phải ký tự đại diện như trong LIKE.
 */

import { upperAscii } from '@cadgit/core';

/** Biên dịch mẫu thành RegExp neo hai đầu. */
export function patternToRegExp(pattern: string): RegExp {
  const body = upperAscii(pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\/-]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}$`, 's');
}

/** Hàm khớp layer (đã biên dịch một lần). */
export function layerMatcher(pattern: string): (layer: string | null) => boolean {
  const regexp = patternToRegExp(pattern);
  return (layer) => layer !== null && regexp.test(upperAscii(layer));
}

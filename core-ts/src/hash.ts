/**
 * Mã băm object — `spec/format.md` §5.
 *
 * `hash(kind, body) = hex_thường(SHA-256(UTF8("cadgit/" + kind + "/v1\n") ++ UTF8(body)))`
 */

import { createHash } from 'node:crypto';

/** Loại object trong kho. */
export type ObjectKind = 'blob' | 'tree' | 'commit';

/** Tiền tố của mã băm theo loại object. */
export function hashPrefix(kind: ObjectKind): string {
  return `cadgit/${kind}/v1\n`;
}

/**
 * Tính mã băm của một object.
 *
 * `kind` nằm trong tiền tố để một blob không bao giờ trùng mã băm với một cây
 * có cùng nội dung. Kết quả là 64 ký tự hex thường.
 */
export function hashObject(kind: ObjectKind, body: string): string {
  return createHash('sha256')
    .update(hashPrefix(kind), 'utf8')
    .update(body, 'utf8')
    .digest('hex');
}

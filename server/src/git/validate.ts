/**
 * Kiểm tra object theo `spec/protocol.md` §3 (7 bước).
 *
 * Server dùng lại `core-ts` cho chuẩn hóa, hash và **schema nghiêm ngặt** (P1-02a) —
 * không tự kiểm lần hai. Lỗi của `core-ts` được dịch sang lỗi HTTP 422
 * `bad_object` kèm `details.reason` (`spec/protocol.md` §10).
 */

import { createHash } from 'node:crypto';

import {
  CoreError,
  blobEntitySchema,
  canonicalize,
  hashObject,
  parseBucketBody,
  parseCommitBody,
  parseLayerBody,
  parseRootBody,
  type ObjectKind,
} from '@cadgit/core';

import { ApiError } from '../http/errors.js';

/** Mã lỗi 422 kèm lý do (xem `spec/protocol.md` §10). */
export type BadObjectReason =
  | 'bad_hash_format'
  | 'hash_mismatch'
  | 'not_canonical'
  | 'bad_schema'
  | 'missing_reference'
  | 'bad_reference_kind'
  | 'author_mismatch'
  | 'tree_invariant';

/** Lỗi object: luôn là 422 `bad_object` kèm `details.reason`. */
export function badObject(
  reason: BadObjectReason,
  message: string,
  details: Record<string, unknown> = {},
): ApiError {
  return new ApiError(422, 'bad_object', message, { reason, ...details });
}

/**
 * Dịch lỗi của `core-ts` sang lỗi HTTP.
 *
 * `core-ts` ném `CoreError` với `code = 'bad_object'` và `details.reason`; server
 * trả về đúng 422 kèm lý do đó. Mọi lỗi khác của `core-ts` cũng phải thành
 * 422 `bad_object` — **không** được để lọt ra `500`.
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof CoreError) {
    const reason = (error.details as { reason?: unknown } | undefined)?.reason;
    const known: readonly string[] = [
      'bad_hash_format',
      'hash_mismatch',
      'not_canonical',
      'bad_schema',
      'missing_reference',
      'bad_reference_kind',
      'author_mismatch',
      'tree_invariant',
    ];
    const detail = (error.details as { path?: unknown } | undefined)?.path;
    return badObject(
      typeof reason === 'string' && known.includes(reason) ? (reason as BadObjectReason) : 'bad_schema',
      error.message,
      typeof detail === 'string' ? { path: detail } : {},
    );
  }
  return new ApiError(500, 'internal', 'Lỗi máy chủ.');
}

/** Một object trong lô gửi lên. */
export interface WireObject {
  readonly hash: string;
  readonly kind: ObjectKind;
  readonly body: string;
}

const HASH_PATTERN = /^[0-9a-f]{64}$/;

/** Kiểm tra định dạng mã băm (bước 1). */
export function checkHashFormat(hash: string): void {
  if (!HASH_PATTERN.test(hash)) {
    throw badObject('bad_hash_format', 'Mã băm không đúng định dạng.', { hash });
  }
}

/** Kiểm tra hash khớp thân (bước 2). */
export function checkHashMatches(hash: string, kind: ObjectKind, body: string): void {
  const actual = hashObject(kind, body);
  if (actual !== hash) {
    throw badObject('hash_mismatch', 'Mã băm không khớp với nội dung.', { hash, expected: actual });
  }
}

/** Kiểm tra thân là JSON chuẩn hóa (bước 3). */
export function checkCanonical(body: string): void {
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
}

/** Kết quả đọc thân của một object. */
export interface ParsedObject {
  readonly kind: ObjectKind;
  readonly value: unknown;
}

/**
 * Đọc và kiểm tra thân object (bước 3 + 4).
 *
 * Cây và commit dùng **hàm nghiêm ngặt của `core-ts`** (P1-02a): sai schema thì
 * `bad_schema`, vi phạm bất biến thì `tree_invariant`.
 */
export function parseAndCheck(object: WireObject): ParsedObject {
  checkHashFormat(object.hash);
  checkHashMatches(object.hash, object.kind, object.body);
  checkCanonical(object.body);

  try {
    if (object.kind === 'blob') {
      const result = blobEntitySchema.safeParse(JSON.parse(object.body));
      if (!result.success) {
        throw badObject('bad_schema', 'Blob không khớp schema.', {
          path: result.error.issues[0]?.path.join('.'),
          issues: result.error.issues.map((issue) => ({
            path: issue.path.map(String).join('.'),
            message: issue.message,
          })),
        });
      }
      return { kind: 'blob', value: result.data };
    }

    if (object.kind === 'tree') {
      const t = (JSON.parse(object.body) as { t?: unknown }).t;
      if (t === 'bucket') parseBucketBody(object.body);
      else if (t === 'layer') parseLayerBody(object.body);
      else if (t === 'root') parseRootBody(object.body);
      else {
        throw badObject('bad_schema', 'Cây không có trường `t` hợp lệ.', { path: 't' });
      }
      return { kind: 'tree', value: JSON.parse(object.body) };
    }

    parseCommitBody(object.body);
    return { kind: 'commit', value: JSON.parse(object.body) };
  } catch (error) {
    throw toApiError(error);
  }
}

/** Tính kích thước (byte) của thân. */
export function bodySize(body: string): number {
  return Buffer.byteLength(body, 'utf8');
}

/** Mã băm SHA-256 của một chuỗi (dùng khi cần so trong DB). */
export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

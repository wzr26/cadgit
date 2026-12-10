/**
 * Lỗi của `core-ts`.
 *
 * Mã lỗi lấy theo `spec/protocol.md` §10. Phần "phía client" của bảng đó liệt kê
 * `dirty_conflict`, `sync_mismatch`, `not_canonical`, `number_out_of_range`,
 * `entity_too_large`, `invalid_snapshot`, `units_mismatch` — đây là các mã dùng
 * được trong thư viện. `bad_object` là mã HTTP 422 của server nhưng `spec/format.md`
 * §6 và §7.4 cũng dùng nó (kèm `details.reason = bad_schema`) cho "object sai
 * schema", nên core-ts dùng luôn mã đó thay vì tự chế mã mới.
 */

/** Mã lỗi ổn định của `core-ts`. */
export type CoreErrorCode =
  | 'dirty_conflict'
  | 'sync_mismatch'
  | 'not_canonical'
  | 'number_out_of_range'
  | 'entity_too_large'
  | 'invalid_snapshot'
  | 'units_mismatch'
  | 'bad_object';

/** Chi tiết kèm theo lỗi, tương đương `details` trong `spec/protocol.md` §10. */
export type CoreErrorDetails = Readonly<Record<string, unknown>>;

/** Lỗi có mã ổn định để client bắt theo mã, không bắt theo thông báo. */
export class CoreError extends Error {
  readonly code: CoreErrorCode;
  readonly details: CoreErrorDetails;

  constructor(code: CoreErrorCode, message: string, details: CoreErrorDetails = {}) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
    this.details = details;
    // `Error` kế thừa cần trỏ lại prototype để `instanceof` chắc chắn đúng
    // khi biên dịch xuống ES5.
    Object.setPrototypeOf(this, CoreError.prototype);
  }
}

/** Lý do trong `details.reason` khi mã là `bad_object` (xem `spec/protocol.md` §10). */
export type BadObjectReason =
  | 'bad_hash_format'
  | 'hash_mismatch'
  | 'not_canonical'
  | 'bad_schema'
  | 'missing_reference'
  | 'bad_reference_kind'
  | 'author_mismatch'
  | 'tree_invariant';

/** Lỗi schema: dữ liệu không khớp đặc tả. Mã `bad_object`, lý do `bad_schema`. */
export function badSchema(message: string, details: CoreErrorDetails = {}): CoreError {
  return new CoreError('bad_object', message, { reason: 'bad_schema', ...details });
}

/** Lỗi `bad_object` với lý do bất kỳ trong `details.reason`. */
export function badObject(
  reason: BadObjectReason,
  message: string,
  details: CoreErrorDetails = {},
): CoreError {
  return new CoreError('bad_object', message, { reason, ...details });
}

/** Vi phạm bất biến của cây (`spec/format.md` §7.4). */
export function treeInvariant(message: string, details: CoreErrorDetails = {}): CoreError {
  return badObject('tree_invariant', message, details);
}

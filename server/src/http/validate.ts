/**
 * Kiểm tra dữ liệu đầu vào bằng zod → `422 validation_failed` kèm
 * `details.fields` (`spec/protocol.md` §10).
 */

import type { z } from 'zod';

import { ApiError } from './errors.js';

/** Chuyển lỗi zod thành `ApiError` 422. */
export function toValidationError(error: z.ZodError): ApiError {
  const fields = error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
  }));
  return new ApiError(422, 'validation_failed', 'Dữ liệu gửi lên không hợp lệ.', { fields });
}

/** Parse và ném `ApiError` nếu dữ liệu không khớp schema. */
export function parseOrThrow<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw toValidationError(result.error);
  }
  return result.data;
}

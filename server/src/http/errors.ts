/**
 * Định dạng lỗi thống nhất — `spec/protocol.md` §10.
 *
 * Mọi lỗi API trả về `{"error":{"code","message","details"}}`. Lỗi không lường
 * trước trả `500 internal` kèm `requestId`; chi tiết (stack, SQL) **chỉ** ở log.
 */

import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';

/** Lỗi API có mã ổn định. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;
  /** Header bổ sung (ví dụ `Retry-After` cho 429). */
  readonly headers: Record<string, string> | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

/** Kiểu request có `id` (xem `http/requestId.ts`). */
export interface RequestWithId extends Request {
  id?: string;
}

/** Gửi lỗi theo định dạng thống nhất. */
export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
  headers?: Record<string, string>,
): void {
  if (headers !== undefined) {
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  }
  res.status(status).json({
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  });
}

/**
 * Middleware lỗi cuối cùng.
 *
 * - `ApiError` → trả đúng mã lỗi đã định.
 * - JSON sai cú pháp → `400 bad_request`.
 * - Thân quá lớn → `413 payload_too_large`.
 * - Còn lại → `500 internal` kèm `requestId`; chi tiết chỉ ghi log.
 */
export function errorHandler(): ErrorRequestHandler {
  return (error: unknown, req: RequestWithId, res: Response, next: NextFunction): void => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error instanceof ApiError) {
      sendError(res, error.status, error.code, error.message, error.details, error.headers);
      return;
    }

    const type = (error as { type?: string } | null)?.type;
    if (type === 'entity.parse.failed') {
      sendError(res, 400, 'bad_request', 'Thân yêu cầu không phải JSON hợp lệ.');
      return;
    }
    if (type === 'entity.too.large') {
      sendError(res, 413, 'payload_too_large', 'Thân yêu cầu quá lớn.');
      return;
    }

    const requestId = req.id ?? 'khong-ro';
    // Chi tiết chi o log, khong lo ra phan hoi.
    console.error(`[${requestId}] loi khong luong truoc`, error);
    sendError(res, 500, 'internal', 'Lỗi máy chủ.', { requestId });
  };
}

/** Middleware bắt lỗi của route bất đồng bộ (Express 5 tự bắt, nhưng giữ để chắc). */
export function notFoundHandler(): RequestHandler {
  return (req: Request, res: Response): void => {
    sendError(res, 404, 'not_found', `Không có route ${req.method} ${req.path}.`);
  };
}

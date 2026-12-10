/**
 * Middleware xác thực: cookie phiên hoặc `Authorization: Bearer <token>`.
 */

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Pool } from 'pg';

import { findUserById } from '../accounts/repository.js';
import { ApiError } from '../http/errors.js';

import { findAccessToken, touchAccessToken } from './tokens.js';
import { findSession, SESSION_COOKIE, touchSession } from './sessions.js';

/** Người dùng đã xác thực. */
export interface AuthUser {
  readonly accountId: number;
  readonly login: string;
  readonly kind: 'user' | 'org';
  readonly isSiteAdmin: boolean;
}

/** Request có `user`. */
export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

/** Lấy địa chỉ IP của người gọi. */
export function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'khong-ro';
}

/**
 * Đọc một cookie từ header `Cookie`.
 *
 * Tự đọc để không thêm thư viện `cookie-parser` chỉ để lấy một giá trị.
 */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.header('cookie');
  if (header === undefined) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

/**
 * Middleware xác thực.
 *
 * Không đăng nhập → `401 unauthenticated`. Tài khoản bị khoá → `401`.
 */
export function authenticate(pool: Pool): RequestHandler {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const bearer = readBearer(req);
      const cookie = readCookie(req, SESSION_COOKIE);

      let accountId: number | undefined;

      if (bearer !== undefined) {
        const found = await findAccessToken(pool, bearer);
        if (found !== undefined) {
          accountId = found.accountId;
          await touchAccessToken(pool, found.id);
        }
      } else if (cookie !== undefined && cookie.length > 0) {
        const session = await touchSession(pool, cookie);
        if (session !== undefined) accountId = session.accountId;
      }

      if (accountId === undefined) {
        throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
      }

      const user = await findUserById(pool, accountId);
      if (user === undefined) {
        throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
      }
      if (user.disabled) {
        throw new ApiError(401, 'unauthenticated', 'Tài khoản đã bị khoá.');
      }

      req.user = {
        accountId: user.id,
        login: user.login,
        kind: user.kind,
        isSiteAdmin: user.isSiteAdmin,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Xác thực tùy chọn cho route công khai (D31, P3-13): có thông tin đăng nhập
 * hợp lệ thì gắn `req.user` như `authenticate`; không có thì đi tiếp ẩn danh.
 * Thông tin sai (token hỏng, phiên hết hạn) vẫn 401, không lặng lẽ hạ cấp.
 */
export function authenticateOptional(pool: Pool): RequestHandler {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const bearer = readBearer(req);
      const cookie = readCookie(req, SESSION_COOKIE);
      if (bearer === undefined && (cookie === undefined || cookie.length === 0)) {
        next();
        return;
      }
      let accountId: number | undefined;
      if (bearer !== undefined) {
        const found = await findAccessToken(pool, bearer);
        if (found !== undefined) {
          accountId = found.accountId;
          await touchAccessToken(pool, found.id);
        }
      } else if (cookie !== undefined && cookie.length > 0) {
        const session = await touchSession(pool, cookie);
        if (session !== undefined) accountId = session.accountId;
      }
      if (accountId === undefined) {
        throw new ApiError(401, 'unauthenticated', 'Thông tin đăng nhập không đúng.');
      }
      const user = await findUserById(pool, accountId);
      if (user === undefined) {
        throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
      }
      if (user.disabled) {
        throw new ApiError(401, 'unauthenticated', 'Tài khoản đã bị khoá.');
      }
      req.user = {
        accountId: user.id,
        login: user.login,
        kind: user.kind,
        isSiteAdmin: user.isSiteAdmin,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

function readBearer(req: Request): string | undefined {
  const header = req.header('authorization');
  if (header === undefined) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim();
}

/** Tùy chọn chung cho router (giới hạn ẩn danh, hạn mức repo). */
export interface RouteOptions {
  /** Yêu cầu/phút/IP cho ẩn danh. */
  readonly anonRateLimitPerMinute: number;
  /** Hạn mức repo cho tài khoản mới (site admin miễn). */
  readonly newAccountRepoLimit: number;
}

/** Middleware bắt buộc đã đăng nhập. */
export function requireAuth(): RequestHandler {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (req.user === undefined) {
      next(new ApiError(401, 'unauthenticated', 'Cần đăng nhập.'));
      return;
    }
    next();
  };
}

/** Middleware bắt buộc là site admin. */
export function requireSiteAdmin(): RequestHandler {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (req.user === undefined) {
      next(new ApiError(401, 'unauthenticated', 'Cần đăng nhập.'));
      return;
    }
    if (!req.user.isSiteAdmin) {
      next(new ApiError(403, 'forbidden', 'Cần quyền site admin.'));
      return;
    }
    next();
  };
}

/** Tìm phiên mà không cần cập nhật (dùng khi đăng xuất). */
export async function currentSessionAccount(
  pool: Pool,
  req: Request,
): Promise<number | undefined> {
  const cookie = readCookie(req, SESSION_COOKIE);
  if (cookie === undefined) return undefined;
  const session = await findSession(pool, cookie);
  return session?.accountId;
}

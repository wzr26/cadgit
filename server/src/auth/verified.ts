/**
 * Yêu cầu email đã xác thực (D31, P3-11).
 *
 * Áp cho: tạo repo, tạo tổ chức, push (`git/refs/update`), tải object lên.
 * Đọc và cài đặt tài khoản không cần. Tài khoản do site admin tạo và tài khoản
 * cũ được coi là đã xác thực (migration đặt `email_verified_at`).
 */

import type { NextFunction, Response } from 'express';
import type { Pool } from 'pg';

import { ApiError } from '../http/errors.js';
import type { AuthenticatedRequest } from './middleware.js';

/** Email đã xác thực chưa (site admin tạo/cũ đã được đánh dấu ở DB). */
export async function isEmailVerified(pool: Pool, accountId: number): Promise<boolean> {
  const result = await pool.query<{ email_verified_at: Date | null }>(
    'SELECT email_verified_at FROM users WHERE account_id = $1',
    [accountId],
  );
  const row = result.rows[0];
  if (row === undefined) return false;
  return row.email_verified_at !== null;
}

/** Middleware: chưa xác thực email thì `403 email_not_verified`. */
export function requireVerifiedEmail(pool: Pool): (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> {
  return async (req, _res, next): Promise<void> => {
    try {
      const accountId = req.user?.accountId;
      if (accountId === undefined) {
        next(new ApiError(401, 'unauthenticated', 'Cần đăng nhập.'));
        return;
      }
      if (!(await isEmailVerified(pool, accountId))) {
        next(new ApiError(403, 'email_not_verified', 'Cần xác thực email trước khi thực hiện thao tác này.'));
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

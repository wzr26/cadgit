/**
 * Route xác thực: đăng nhập, đăng xuất, `/me`, access token.
 *
 * **Không có đăng ký công khai** (D19): site admin tạo tài khoản.
 */

import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { findUserById, findUserByLogin, type AccountRow } from '../accounts/repository.js';
import { deleteAccountCompletely } from '../accounts/deletion.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';

import { authenticate, clientIp, readCookie, type AuthenticatedRequest } from './middleware.js';
import { dummyVerify, verifyPassword } from './password.js';
import { clearFailures, recordFailure } from './rateLimit.js';
import { createSession, deleteSession, SESSION_COOKIE } from './sessions.js';
import { createAccessToken, listAccessTokens, revokeAccessToken } from './tokens.js';

const loginBodySchema = z.object({
  username: z.string().min(1, 'Thiếu tên đăng nhập.'),
  password: z.string().min(1, 'Thiếu mật khẩu.'),
});

const tokenBodySchema = z.object({
  name: z.string().min(1, 'Thiếu tên token.').max(100, 'Tên token quá dài.'),
});

const deleteMeSchema = z.object({
  password: z.string().min(1, 'Thiếu mật khẩu.'),
});

const deleteMeConfirmSchema = z.object({
  confirmLogin: z.string().min(1, 'Thiếu tên đăng nhập xác nhận.'),
});

/** Hình dạng `Me` (xem `spec/openapi.yaml`). */
export interface Me {
  readonly id: number;
  readonly login: string;
  readonly kind: 'user' | 'org';
  readonly displayName?: string;
  readonly disabled?: boolean;
  readonly isSiteAdmin?: boolean;
  readonly email?: string | null;
  readonly emailVerified?: boolean;
}

/** Đổi một hàng tài khoản thành hình dạng trả về. */
export function toAccount(row: AccountRow, includeSiteAdmin = false, includeEmail = false): Me {
  return {
    id: row.id,
    login: row.login,
    kind: row.kind,
    ...(row.displayName !== null ? { displayName: row.displayName } : {}),
    ...(row.disabled ? { disabled: true } : {}),
    ...(includeSiteAdmin ? { isSiteAdmin: row.isSiteAdmin } : {}),
    ...(includeEmail ? { email: row.email, emailVerified: row.emailVerified } : {}),
  };
}

/**
 * Cookie phiên.
 *
 * `Secure` chỉ bật khi `NODE_ENV=production` — bật trên `http://localhost` sẽ
 * khiến trình duyệt không lưu cookie.
 */
export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** Cookie xoá phiên. */
export function clearSessionCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

/** Tạo router xác thực. */
export function authRoutes(pool: Pool, secureCookie: boolean): Router {
  const router = Router();

  router.post('/auth/login', async (req: Request, res: Response) => {
    const body = parseOrThrow(loginBodySchema, req.body);
    const ip = clientIp(req);

    const user = await findUserByLogin(pool, body.username);
    if (user === undefined) {
      // Vẫn băm để thời gian trả lời không khác hẳn khi sai mật khẩu.
      dummyVerify();
      recordFailure(body.username, ip);
      throw new ApiError(401, 'unauthenticated', 'Tên đăng nhập hoặc mật khẩu không đúng.');
    }
    if (!user.passwordHash || !verifyPassword(body.password, user.passwordHash)) {
      recordFailure(body.username, ip);
      throw new ApiError(401, 'unauthenticated', 'Tên đăng nhập hoặc mật khẩu không đúng.');
    }
    if (user.disabled) {
      throw new ApiError(401, 'unauthenticated', 'Tài khoản đã bị khoá.');
    }

    clearFailures(body.username, ip);
    const session = await createSession(pool, user.id);
    res
      .status(200)
      .setHeader('Set-Cookie', sessionCookie(session.token, 7 * 24 * 60 * 60, secureCookie))
      .json(toAccount(user, true));
  });

  router.post('/auth/logout', async (req: Request, res: Response) => {
    const cookie = readCookie(req, SESSION_COOKIE);
    if (cookie !== undefined) {
      await deleteSession(pool, cookie);
    }
    res.status(204).setHeader('Set-Cookie', clearSessionCookie(secureCookie)).end();
  });

  router.get('/me', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) {
      throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    }
    const full = await findUserById(pool, user.accountId);
    if (full === undefined) {
      throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    }
    res.json({
      id: full.id,
      login: full.login,
      kind: full.kind,
      isSiteAdmin: full.isSiteAdmin,
      email: full.email,
      emailVerified: full.emailVerified,
    } satisfies Me);
  });

  router.delete('/me', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const account = await findUserById(pool, user.accountId);
    if (account === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    if (account.passwordHash !== null && account.passwordHash.length > 0) {
      const body = parseOrThrow(deleteMeSchema, req.body);
      if (!verifyPassword(body.password, account.passwordHash)) {
        throw new ApiError(401, 'unauthenticated', 'Mật khẩu không đúng.');
      }
    } else {
      const body = parseOrThrow(deleteMeConfirmSchema, req.body);
      if (body.confirmLogin !== account.login) {
        throw new ApiError(422, 'validation_failed', 'Tên đăng nhập xác nhận không đúng.', {
          fields: [{ path: 'confirmLogin', message: 'Phải trùng tên đăng nhập của bạn.' }],
        });
      }
    }
    const deleted = await deleteAccountCompletely(pool, user.accountId);
    res.status(202).json({ message: 'Tài khoản đã được xóa.', deletedRepos: deleted.deletedRepos });
  });

  router.get('/me/tokens', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const tokens = await listAccessTokens(pool, user.accountId);
    res.json(
      tokens.map((token) => ({
        id: token.id,
        name: token.name,
        prefix: token.prefix,
        createdAt: token.createdAt.toISOString(),
        lastUsedAt: token.lastUsedAt === null ? null : token.lastUsedAt.toISOString(),
      })),
    );
  });

  router.post('/me/tokens', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const body = parseOrThrow(tokenBodySchema, req.body);
    const created = await createAccessToken(pool, user.accountId, body.name);
    res.status(201).json({
      id: created.id,
      name: created.name,
      prefix: created.prefix,
      createdAt: created.createdAt.toISOString(),
      lastUsedAt: null,
      token: created.token,
    });
  });

  router.delete('/me/tokens/:id', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy token.');
    }
    const revoked = await revokeAccessToken(pool, user.accountId, id);
    if (!revoked) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy token.');
    }
    res.status(204).end();
  });

  return router;
}

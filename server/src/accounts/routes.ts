/**
 * Route tài khoản: tìm kiếm người dùng, xem hồ sơ, và quản trị (site admin).
 */

import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';

import {
  countSiteAdmins,
  createUser,
  findUserByLogin,
  markEmailVerified,
  revokeAllCredentials,
  searchAccounts,
  updateUser,
  type AccountRow,
} from './repository.js';
import { isValidLogin } from './reserved.js';
import { findOrg } from '../orgs/repository.js';
import { hashPassword } from '../auth/password.js';
import { authenticate, authenticateOptional, requireSiteAdmin, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { toAccount } from '../auth/routes.js';

const MIN_PASSWORD_LENGTH = 10;

const createUserSchema = z.object({
  login: z.string().min(1, 'Thiếu tên đăng nhập.'),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`),
  displayName: z.string().max(100, 'Tên hiển thị quá dài.').optional(),
  isSiteAdmin: z.boolean().default(false),
});

const patchUserSchema = z.object({
  displayName: z.string().max(100, 'Tên hiển thị quá dài.').optional(),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`)
    .optional(),
  disabled: z.boolean().optional(),
  isSiteAdmin: z.boolean().optional(),
  repoLimit: z.number().int().min(0).nullable().optional(),
});

const searchQuerySchema = z.object({
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Tạo router tài khoản. */
export function accountRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.get('/users', authenticate(pool), async (req: Request, res: Response) => {
    const query = parseOrThrow(searchQuerySchema, req.query);
    const accounts = await searchAccounts(pool, query.q, query.limit);
    // Không lộ isSiteAdmin của người khác cho người thường.
    res.json(accounts.map((account) => toAccount(account)));
  });

  router.get(
    '/users/:login',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: Request, res: Response) => {
    // Hồ sơ công khai: người dùng trước, tổ chức sau (spec: "người dùng
    // hoặc tổ chức", cho trang hồ sơ `/:owner` ở P6-11).
    const user = await findUserByLogin(pool, String(req.params.login ?? ''));
    if (user !== undefined) {
      res.json(toAccount(user));
      return;
    }
    const org = await findOrg(pool, String(req.params.login ?? ''));
    if (org === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản.');
    }
    res.json(
      toAccount({
        id: org.id,
        kind: 'org',
        login: org.login,
        displayName: org.displayName,
        disabled: false,
        isSiteAdmin: false,
        email: null,
        emailVerified: false,
        repoLimit: null,
      }),
    );
  });

  router.post('/admin/users', authenticate(pool), requireSiteAdmin(), async (req: Request, res: Response) => {
    const body = parseOrThrow(createUserSchema, req.body);
    if (!isValidLogin(body.login)) {
      throw new ApiError(422, 'validation_failed', 'Tên đăng nhập không hợp lệ hoặc dành riêng.', {
        fields: [{ path: 'login', message: 'Tên đăng nhập không hợp lệ hoặc dành riêng.' }],
      });
    }

    const passwordHash = hashPassword(body.password);
    const created = await createUser(pool, {
      login: body.login,
      displayName: body.displayName,
      passwordHash,
      isSiteAdmin: body.isSiteAdmin,
    });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Tên đăng nhập đã tồn tại.');
    }
    // Tài khoản do site admin tạo được coi là đã xác thực (D31).
    await markEmailVerified(pool, created.id);
    res.status(201).json(toAccount(created));
  });

  router.patch('/admin/users/:login', authenticate(pool), requireSiteAdmin(), async (req: Request, res: Response) => {
    const body = parseOrThrow(patchUserSchema, req.body);
    const account = await findUserByLogin(pool, String(req.params.login ?? ''));
    if (account === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản.');
    }

    // Không cho tự thu quyền site admin của chính mình nếu là site admin cuối cùng.
    if (body.isSiteAdmin === false && account.isSiteAdmin) {
      const admins = await countSiteAdmins(pool);
      if (admins <= 1) {
        throw new ApiError(
          422,
          'validation_failed',
          'Không thể bỏ quyền site admin của site admin cuối cùng.',
          { fields: [{ path: 'isSiteAdmin', message: 'Phải còn ít nhất một site admin.' }] },
        );
      }
    }

    const updated = await updateUser(pool, account.id, {
      displayName: body.displayName,
      passwordHash: body.password === undefined ? undefined : hashPassword(body.password),
      disabled: body.disabled,
      isSiteAdmin: body.isSiteAdmin,
      repoLimit: body.repoLimit,
    });
    if (updated === undefined) {
      throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản.');
    }

    // Khoá tài khoản: mọi phiên và token của người đó mất hiệu lực ngay.
    if (body.disabled === true) {
      await revokeAllCredentials(pool, account.id);
    }

    res.json(toAccount(updated));
  });

  return router;
}

export type { AccountRow };

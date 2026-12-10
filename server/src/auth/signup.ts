/**
 * Đăng ký công khai, xác thực email, quên/đặt lại mật khẩu (D31, P3-11).
 *
 * Luồng: `POST /auth/signup` (kiểm tra điều khoản + mật khẩu, tạo tài khoản
 * chưa xác thực, gửi mail) → `POST /auth/email/verify` (kích hoạt) →
 * dùng bình thường. Quên mật khẩu: `forgot` (luôn 202) → `reset`.
 */

import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import {
  acceptTerms,
  createUser,
  findUserByEmail,
  findUserById,
  findUserByLogin,
  revokeAllCredentials,
  setUserEmail,
  setUserPassword,
  verifyUserEmail,
} from '../accounts/repository.js';
import { isValidLogin } from '../accounts/reserved.js';
import { hashPassword, verifyPassword } from './password.js';
import { checkPassword } from './passwordRules.js';
import { enforceRateLimit } from './rateLimit.js';
import { createEmailToken, findValidEmailToken, useEmailToken } from './emailTokens.js';
import { configuredProviders } from './oauth.js';
import { mailSettingsOf, sendMail } from '../mail/mailer.js';
import { resetPasswordMail, verifyEmailMail, resetLink, verifyLink } from '../mail/templates.js';
import type { Config } from '../config.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';

import { authenticate, clientIp, type AuthenticatedRequest } from './middleware.js';
import { createSession } from './sessions.js';
import { sessionCookie, toAccount } from './routes.js';

const signupBodySchema = z.object({
  login: z.string().min(1, 'Thiếu tên đăng nhập.'),
  email: z.email('Địa chỉ email không hợp lệ.'),
  password: z.string().min(1, 'Thiếu mật khẩu.'),
  acceptTerms: z.boolean(),
  termsVersion: z.string().min(1, 'Thiếu phiên bản điều khoản.'),
});

const verifyBodySchema = z.object({
  token: z.string().min(1, 'Thiếu mã xác thực.'),
});

const forgotBodySchema = z.object({
  email: z.string().min(1, 'Thiếu email.'),
});

const resetBodySchema = z.object({
  token: z.string().min(1, 'Thiếu mã đặt lại.'),
  password: z.string().min(1, 'Thiếu mật khẩu.'),
});

const changeEmailBodySchema = z.object({
  email: z.email('Địa chỉ email không hợp lệ.'),
  password: z.string().min(1, 'Thiếu mật khẩu.'),
});

/** Tạo router đăng ký công khai và khôi phục tài khoản. */
export function signupRoutes(pool: Pool, config: Config, secureCookie: boolean): Router {
  const router = Router();

  router.get('/auth/config', (_req: Request, res: Response) => {
    res.json({
      signupMode: config.signupMode,
      emailVerificationRequired: true,
      termsVersion: config.termsVersion,
      oauthProviders: configuredProviders(),
    });
  });

  router.post('/auth/signup', async (req: Request, res: Response) => {
    if (config.signupMode === 'closed') {
      throw new ApiError(403, 'signup_closed', 'Máy chủ này không mở đăng ký công khai.');
    }
    enforceRateLimit(`signup:${clientIp(req)}`, 5, 60 * 60 * 1000, 'Đăng ký quá nhiều lần. Hãy thử lại sau.');
    const body = parseOrThrow(signupBodySchema, req.body);

    const login = body.login.trim();
    if (!isValidLogin(login)) {
      throw new ApiError(422, 'validation_failed', 'Tên đăng nhập không hợp lệ hoặc dành riêng.', {
        fields: [{ path: 'login', message: 'Tên đăng nhập không hợp lệ hoặc dành riêng.' }],
      });
    }
    const email = body.email.trim();
    const passwordIssues = checkPassword(body.password, login, email);
    const fields = [...passwordIssues];
    if (body.acceptTerms !== true) {
      fields.push({ path: 'acceptTerms', message: 'Phải đồng ý điều khoản sử dụng.' });
    }
    if (body.termsVersion !== config.termsVersion) {
      fields.push({ path: 'termsVersion', message: 'Phiên bản điều khoản đã cũ, hãy tải lại trang.' });
    }
    if (fields.length > 0) {
      throw new ApiError(422, 'validation_failed', 'Dữ liệu đăng ký không hợp lệ.', { fields });
    }
    const existingLogin = await findUserByLogin(pool, login);
    if (existingLogin !== undefined) {
      throw new ApiError(409, 'conflict', 'Tên đăng nhập đã tồn tại.', { field: 'login' });
    }
    const existingEmail = await findUserByEmail(pool, email);
    if (existingEmail !== undefined) {
      throw new ApiError(409, 'conflict', 'Email đã được dùng.', { field: 'email' });
    }

    const created = await createUser(pool, {
      login,
      passwordHash: hashPassword(body.password),
      isSiteAdmin: false,
    });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Tên đăng nhập đã tồn tại.', { field: 'login' });
    }
    await setUserEmail(pool, created.id, email);
    await acceptTerms(pool, created.id, config.termsVersion);
    const { token } = await createEmailToken(pool, created.id, 'verify', email);
    // Mail là hạ tầng best-effort: gửi hỏng thì ghi log to và vẫn trả 201
    // (tài khoản + token đã tạo xong, người dùng dùng nút gửi lại sau).
    // Không bao giờ để lỗi mail làm mất tài khoản vừa tạo.
    try {
      await sendMail(mailSettingsOf(config), verifyEmailMail(email, verifyLink(config.publicUrl, token)));
    } catch (error) {
      console.error('[signup] khong gui duoc mail xac thuc', error);
    }

    const account = await findUserById(pool, created.id);
    const session = await createSession(pool, created.id);
    res
      .status(201)
      .setHeader('Set-Cookie', sessionCookie(session.token, 7 * 24 * 60 * 60, secureCookie))
      .json(toAccount(account ?? created, false, true));
  });

  router.post('/auth/email/verify', async (req: Request, res: Response) => {
    const body = parseOrThrow(verifyBodySchema, req.body);
    const found = await findValidEmailToken(pool, 'verify', body.token);
    if (found === undefined) {
      throw new ApiError(400, 'invalid_token', 'Mã xác thực không đúng, đã dùng hoặc đã hết hạn.');
    }
    await useEmailToken(pool, found.id);
    await verifyUserEmail(pool, found.accountId, found.email);
    res.status(204).end();
  });

  router.post('/auth/email/resend', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    enforceRateLimit(`resend:${user.accountId}`, 3, 60 * 60 * 1000, 'Gửi lại mail quá nhiều lần. Hãy thử lại sau.');
    const account = await findUserById(pool, user.accountId);
    if (account === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    if (account.emailVerified && account.email !== null) {
      res.status(204).end();
      return;
    }
    if (account.email === null) {
      throw new ApiError(422, 'validation_failed', 'Tài khoản chưa có email.', {
        fields: [{ path: 'email', message: 'Tài khoản chưa có email.' }],
      });
    }
    const { token } = await createEmailToken(pool, account.id, 'verify', account.email);
    try {
      await sendMail(mailSettingsOf(config), verifyEmailMail(account.email, verifyLink(config.publicUrl, token)));
    } catch (error) {
      console.error('[resend] khong gui duoc mail xac thuc', error);
    }
    res.status(204).end();
  });

  router.post('/auth/password/forgot', async (req: Request, res: Response) => {
    const body = parseOrThrow(forgotBodySchema, req.body);
    enforceRateLimit(`forgot-ip:${clientIp(req)}`, 5, 60 * 60 * 1000, 'Yêu cầu quá nhiều lần. Hãy thử lại sau.');
    enforceRateLimit(`forgot-email:${body.email.trim().toLowerCase()}`, 3, 60 * 60 * 1000, 'Yêu cầu quá nhiều lần. Hãy thử lại sau.');
    // Luôn 202 để không lộ email nào có tài khoản (spec/protocol.md §10).
    const account = await findUserByEmail(pool, body.email.trim());
    if (account !== undefined && !account.disabled) {
      const address = account.email ?? body.email.trim();
      const { token } = await createEmailToken(pool, account.id, 'reset', address);
      try {
        await sendMail(mailSettingsOf(config), resetPasswordMail(address, resetLink(config.publicUrl, token)));
      } catch (error) {
        console.error('[forgot] khong gui duoc mail dat lai', error);
      }
    }
    res.status(202).json({ message: 'Nếu email tồn tại, mail đặt lại mật khẩu đã được gửi.' });
  });

  router.post('/auth/password/reset', async (req: Request, res: Response) => {
    const body = parseOrThrow(resetBodySchema, req.body);
    const found = await findValidEmailToken(pool, 'reset', body.token);
    if (found === undefined) {
      throw new ApiError(400, 'invalid_token', 'Mã đặt lại không đúng, đã dùng hoặc đã hết hạn.');
    }
    const account = await findUserById(pool, found.accountId);
    if (account === undefined) {
      throw new ApiError(400, 'invalid_token', 'Mã đặt lại không đúng, đã dùng hoặc đã hết hạn.');
    }
    const problems = checkPassword(body.password, account.login, account.email ?? '');
    if (problems.length > 0) {
      throw new ApiError(422, 'validation_failed', 'Mật khẩu mới không hợp lệ.', { fields: problems });
    }
    await setUserPassword(pool, account.id, hashPassword(body.password));
    await useEmailToken(pool, found.id);
    await revokeAllCredentials(pool, account.id);
    res.status(204).end();
  });

  router.patch('/me/email', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const body = parseOrThrow(changeEmailBodySchema, req.body);
    const account = await findUserById(pool, user.accountId);
    if (account === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    if (account.passwordHash === null || !verifyPassword(body.password, account.passwordHash)) {
      throw new ApiError(401, 'unauthenticated', 'Mật khẩu không đúng.');
    }
    const email = body.email.trim();
    if (account.email !== null && account.email.toLowerCase() === email.toLowerCase()) {
      res.status(204).end();
      return;
    }
    const taken = await findUserByEmail(pool, email);
    if (taken !== undefined && taken.id !== account.id) {
      throw new ApiError(409, 'conflict', 'Email đã được dùng.', { field: 'email' });
    }
    const { token } = await createEmailToken(pool, account.id, 'verify', email);
    await sendMail(mailSettingsOf(config), verifyEmailMail(email, verifyLink(config.publicUrl, token)));
    res.status(202).json({ message: 'Mail xác thực đã được gửi tới địa chỉ mới. Email cũ vẫn dùng tới khi xác thực xong.' });
  });

  return router;
}

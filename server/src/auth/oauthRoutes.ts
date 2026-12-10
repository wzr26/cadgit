/**
 * Đăng nhập bằng Google/GitHub (D31, P3-12).
 *
 * Luồng trình duyệt: `GET /auth/oauth/:provider/start` (302 tới nhà cung cấp
 * kèm PKCE) → `GET .../callback` (đổi code, liên kết hoặc tạo phiếu) →
 * người mới: `POST /auth/oauth/complete` (201 + cookie).
 */

import { Router, type Request, type Response } from 'express';
import { z } from 'zod';

import {
  acceptTerms,
  createUser,
  findUserByEmail,
  findUserById,
  findUserByLogin,
  verifyUserEmail,
} from '../accounts/repository.js';
import type { Config } from '../config.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { isValidLogin } from '../accounts/reserved.js';
import { createIdentity, findIdentity, listIdentities, parseProvider, removeIdentity } from './identities.js';
import {
  authorizeUrl,
  consumeOAuthState,
  consumeSignupTicket,
  createOAuthState,
  createSignupTicket,
  exchangeCode,
  fetchProviderProfile,
  providerCredentials,
  sanitizeRedirect,
} from './oauth.js';

import { authenticate, type AuthenticatedRequest } from './middleware.js';
import { createSession } from './sessions.js';
import { sessionCookie, toAccount } from './routes.js';

const completeBodySchema = z.object({
  ticket: z.string().min(1, 'Thiếu phiếu đăng ký.'),
  login: z.string().min(1, 'Thiếu tên đăng nhập.'),
  acceptTerms: z.boolean(),
  termsVersion: z.string().min(1, 'Thiếu phiên bản điều khoản.'),
});

/** Tạo router OAuth. */
export function oauthRoutes(pool: Parameters<typeof createSession>[0], config: Config, secureCookie: boolean): Router {
  const router = Router();

  router.get('/auth/oauth/:provider/start', (req: Request, res: Response) => {
    const provider = parseProvider(req.params.provider);
    if (provider === undefined) {
      throw new ApiError(404, 'not_found', 'Không hỗ trợ nhà cung cấp này.');
    }
    const credentials = providerCredentials(provider);
    if (credentials === undefined) {
      throw new ApiError(404, 'not_found', 'Nhà cung cấp chưa được cấu hình.');
    }
    const redirect = sanitizeRedirect(req.query.redirect);
    const { state, challenge } = createOAuthState(provider, redirect);
    const redirectUri = `${config.publicUrl.replace(/\/$/, '')}/api/v1/auth/oauth/${provider}/callback`;
    const scope = provider === 'google' ? 'openid email profile' : 'read:user user:email';
    res.redirect(302, authorizeUrl(provider, credentials, redirectUri, scope, state, challenge));
  });

  router.get('/auth/oauth/:provider/callback', async (req: Request, res: Response) => {
    const provider = parseProvider(req.params.provider);
    if (provider === undefined) {
      throw new ApiError(404, 'not_found', 'Không hỗ trợ nhà cung cấp này.');
    }
    const credentials = providerCredentials(provider);
    if (credentials === undefined) {
      throw new ApiError(404, 'not_found', 'Nhà cung cấp chưa được cấu hình.');
    }
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const stored = consumeOAuthState(state);
    if (stored === undefined || stored.provider !== provider) {
      throw new ApiError(400, 'invalid_token', 'Phiên đăng nhập không đúng, đã dùng hoặc hết hạn.');
    }
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (code.length === 0) {
      throw new ApiError(400, 'invalid_token', 'Thiếu mã xác thực.');
    }
    const redirectUri = `${config.publicUrl.replace(/\/$/, '')}/api/v1/auth/oauth/${provider}/callback`;
    const accessToken = await exchangeCode(provider, credentials, redirectUri, code, stored.codeVerifier);
    const profile = await fetchProviderProfile(provider, accessToken);

    const linked = await findIdentity(pool, provider, profile.subject);
    if (linked !== undefined) {
      const session = await createSession(pool, linked.accountId);
      res
        .status(302)
        .setHeader('Set-Cookie', sessionCookie(session.token, 7 * 24 * 60 * 60, secureCookie))
        .setHeader('Location', stored.redirect)
        .end();
      return;
    }

    const existing = await findUserByEmail(pool, profile.email);
    if (existing !== undefined && existing.emailVerified) {
      await createIdentity(pool, { accountId: existing.id, provider, subject: profile.subject, email: profile.email });
      const session = await createSession(pool, existing.id);
      res
        .status(302)
        .setHeader('Set-Cookie', sessionCookie(session.token, 7 * 24 * 60 * 60, secureCookie))
        .setHeader('Location', stored.redirect)
        .end();
      return;
    }

    if (config.signupMode === 'closed') {
      throw new ApiError(403, 'signup_closed', 'Máy chủ không mở đăng ký công khai.');
    }
    const ticket = createSignupTicket({ provider, subject: profile.subject, email: profile.email, name: profile.name });
    res.redirect(302, `${config.publicUrl.replace(/\/$/, '')}/signup/oauth?ticket=${encodeURIComponent(ticket)}`);
  });

  router.post('/auth/oauth/complete', async (req: Request, res: Response) => {
    const body = parseOrThrow(completeBodySchema, req.body);
    const ticket = consumeSignupTicket(body.ticket);
    if (ticket === undefined) {
      throw new ApiError(400, 'invalid_token', 'Phiếu đăng ký không đúng, đã dùng hoặc hết hạn.');
    }
    if (config.signupMode === 'closed') {
      throw new ApiError(403, 'signup_closed', 'Máy chủ không mở đăng ký công khai.');
    }
    const login = body.login.trim();
    if (!isValidLogin(login)) {
      throw new ApiError(422, 'validation_failed', 'Tên đăng nhập không hợp lệ hoặc dành riêng.', {
        fields: [{ path: 'login', message: 'Tên đăng nhập không hợp lệ hoặc dành riêng.' }],
      });
    }
    if (body.acceptTerms !== true) {
      throw new ApiError(422, 'validation_failed', 'Phải đồng ý điều khoản sử dụng.', {
        fields: [{ path: 'acceptTerms', message: 'Phải đồng ý điều khoản sử dụng.' }],
      });
    }
    if (body.termsVersion !== config.termsVersion) {
      throw new ApiError(422, 'validation_failed', 'Phiên bản điều khoản đã cũ, hãy tải lại.', {
        fields: [{ path: 'termsVersion', message: 'Phiên bản điều khoản đã cũ.' }],
      });
    }
    if ((await findUserByLogin(pool, login)) !== undefined) {
      throw new ApiError(409, 'conflict', 'Tên đăng nhập đã tồn tại.', { field: 'login' });
    }
    const created = await createUser(pool, { login, passwordHash: null, isSiteAdmin: false });
    if (created === undefined) {
      throw new ApiError(409, 'conflict', 'Tên đăng nhập đã tồn tại.', { field: 'login' });
    }
    try {
      await acceptTerms(pool, created.id, config.termsVersion);
      await verifyUserEmail(pool, created.id, ticket.email);
      const linked = await createIdentity(pool, {
        accountId: created.id,
        provider: ticket.provider,
        subject: ticket.subject,
        email: ticket.email,
      });
      if (!linked) {
        throw new ApiError(409, 'conflict', 'Tài khoản ngoài đã được liên kết.', { field: 'ticket' });
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if ((error as { code?: string }).code === '23505') {
        throw new ApiError(409, 'conflict', 'Email đã được dùng.', { field: 'email' });
      }
      throw error;
    }
    const session = await createSession(pool, created.id);
    const account = await findUserById(pool, created.id);
    res
      .status(201)
      .setHeader('Set-Cookie', sessionCookie(session.token, 7 * 24 * 60 * 60, secureCookie))
      .json(toAccount(account ?? created, false, true));
  });

  router.get('/me/identities', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const identities = await listIdentities(pool, user.accountId);
    res.json(
      identities.map((identity) => ({
        provider: identity.provider,
        email: identity.email,
        createdAt: identity.createdAt.toISOString(),
      })),
    );
  });

  router.delete('/me/identities/:provider', authenticate(pool), async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const provider = parseProvider(req.params.provider);
    if (provider === undefined) throw new ApiError(404, 'not_found', 'Không hỗ trợ nhà cung cấp này.');
    const account = await findUserById(pool, user.accountId);
    if (account === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
    const identities = await listIdentities(pool, user.accountId);
    const hasPassword = account.passwordHash !== null && account.passwordHash.length > 0;
    if (identities.length <= 1 && !hasPassword && identities.some((identity) => identity.provider === provider)) {
      throw new ApiError(422, 'validation_failed', 'Không thể gỡ cách đăng nhập duy nhất khi tài khoản chưa có mật khẩu.', {
        fields: [{ path: 'provider', message: 'Hãy đặt mật khẩu trước khi gỡ liên kết này.' }],
      });
    }
    const removed = await removeIdentity(pool, user.accountId, provider);
    if (!removed) throw new ApiError(404, 'not_found', 'Chưa liên kết nhà cung cấp này.');
    res.status(204).end();
  });

  return router;
}

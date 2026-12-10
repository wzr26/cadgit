/**
 * Đăng nhập OAuth: Google (OpenID Connect) và GitHub (OAuth + API email).
 *
 * `state` và PKCE chống giả mạo/CSRF; mã dùng một lần, hết hạn 10 phút.
 * `redirect` chỉ nhận đường dẫn nội bộ. Không ghi `code` hay access token
 * của nhà cung cấp vào log.
 */

import { createHash, randomBytes } from 'node:crypto';

import { ApiError } from '../http/errors.js';
import type { OAuthProvider } from './identities.js';

/** Thông tin người dùng lấy từ nhà cung cấp (email đã xác thực). */
export interface ProviderProfile {
  readonly subject: string;
  readonly email: string;
  readonly name: string | null;
}

function envOr(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.length === 0 ? fallback : value;
}

export interface ProviderEndpoints {
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly userinfoUrl: string | null;
  readonly userUrl: string | null;
  readonly emailsUrl: string | null;
}

/** Địa chỉ nhà cung cấp: mặc định trong code, ghi đè bằng biến môi trường (chỉ dùng trong test). */
export function providerEndpoints(provider: OAuthProvider): ProviderEndpoints {
  if (provider === 'google') {
    return {
      authorizeUrl: envOr('OAUTH_GOOGLE_AUTHORIZE_URL', 'https://accounts.google.com/o/oauth2/v2/auth'),
      tokenUrl: envOr('OAUTH_GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token'),
      userinfoUrl: envOr('OAUTH_GOOGLE_USERINFO_URL', 'https://openidconnect.googleapis.com/v1/userinfo'),
      userUrl: null,
      emailsUrl: null,
    };
  }
  return {
    authorizeUrl: envOr('OAUTH_GITHUB_AUTHORIZE_URL', 'https://github.com/login/oauth/authorize'),
    tokenUrl: envOr('OAUTH_GITHUB_TOKEN_URL', 'https://github.com/login/oauth/access_token'),
    userinfoUrl: null,
    userUrl: envOr('OAUTH_GITHUB_USER_URL', 'https://api.github.com/user'),
    emailsUrl: envOr('OAUTH_GITHUB_EMAILS_URL', 'https://api.github.com/emails'),
  };
}

/** Cấu hình client của một nhà cung cấp (thiếu là tắt). */
export interface ProviderCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** Đọc cấu hình OAuth từ biến môi trường. */
export function providerCredentials(provider: OAuthProvider): ProviderCredentials | undefined {
  const prefix = provider === 'google' ? 'OAUTH_GOOGLE' : 'OAUTH_GITHUB';
  const clientId = process.env[`${prefix}_CLIENT_ID`] ?? '';
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`] ?? '';
  if (clientId.length === 0 || clientSecret.length === 0) return undefined;
  return { clientId, clientSecret };
}

/** Tên các nhà cung cấp đã cấu hình đủ client id/secret (cho `/auth/config`). */
export function configuredProviders(): OAuthProvider[] {
  const out: OAuthProvider[] = [];
  for (const provider of ['google', 'github'] as const) {
    if (providerCredentials(provider) !== undefined) out.push(provider);
  }
  return out;
}

/** Mã dùng một lần cho luồng OAuth (state và ticket đăng ký). */
interface PendingEntry {
  readonly provider: OAuthProvider;
  readonly codeVerifier: string | null;
  readonly redirect: string;
  readonly expiresAt: number;
}

const states = new Map<string, PendingEntry>();

/** Hạn dùng state/ticket (10 phút). */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Tạo `state` + PKCE, lưu phía server. Trả về bộ để gắn vào URL. */
export function createOAuthState(provider: OAuthProvider, redirect: string, now: number = Date.now()): { state: string; challenge: string } {
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'utf8').digest('base64url');
  states.set(state, { provider, codeVerifier: verifier, redirect, expiresAt: now + OAUTH_STATE_TTL_MS });
  return { state, challenge };
}

/** Lấy và xoá `state` (sai/hết hạn/dùng lại đều trả undefined). */
export function consumeOAuthState(state: string, now: number = Date.now()): PendingEntry | undefined {
  const entry = states.get(state);
  if (entry === undefined) return undefined;
  states.delete(state);
  if (entry.expiresAt <= now) return undefined;
  return entry;
}

/** Phiếu đăng ký cho người mới (dùng một lần, 10 phút). */
export interface SignupTicket {
  readonly provider: OAuthProvider;
  readonly subject: string;
  readonly email: string;
  readonly name: string | null;
}

const tickets = new Map<string, { ticket: SignupTicket; expiresAt: number }>();

export function createSignupTicket(ticket: SignupTicket, now: number = Date.now()): string {
  const id = randomBytes(24).toString('base64url');
  tickets.set(id, { ticket, expiresAt: now + OAUTH_STATE_TTL_MS });
  return id;
}

export function consumeSignupTicket(id: string, now: number = Date.now()): SignupTicket | undefined {
  const entry = tickets.get(id);
  if (entry === undefined) return undefined;
  tickets.delete(id);
  if (entry.expiresAt <= now) return undefined;
  return entry.ticket;
}

/** `redirect` nội bộ hợp lệ (chống chuyển hướng mở). Không hợp lệ thì `/`. */
export function sanitizeRedirect(redirect: unknown): string {
  if (typeof redirect !== 'string' || redirect.length === 0 || redirect.length > 500) return '/';
  if (!redirect.startsWith('/')) return '/';
  if (redirect.startsWith('//') || redirect.startsWith('/\\')) return '/';
  if (/[\\]/.test(redirect)) return '/';
  return redirect;
}

/** Đổi `code` lấy access token (lỗi nhà cung cấp → `invalid_token`). */
export async function exchangeCode(
  provider: OAuthProvider,
  credentials: ProviderCredentials,
  redirectUri: string,
  code: string,
  codeVerifier: string | null,
): Promise<string> {
  const endpoints = providerEndpoints(provider);
  const form = new URLSearchParams();
  form.set('grant_type', 'authorization_code');
  form.set('code', code);
  form.set('redirect_uri', redirectUri);
  form.set('client_id', credentials.clientId);
  form.set('client_secret', credentials.clientSecret);
  if (codeVerifier !== null) form.set('code_verifier', codeVerifier);
  let response: Response;
  try {
    response = await fetch(endpoints.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form.toString(),
    });
  } catch {
    throw new ApiError(400, 'invalid_token', 'Không đổi được mã xác thực.');
  }
  if (!response.ok) {
    throw new ApiError(400, 'invalid_token', 'Mã xác thực không đúng hoặc đã hết hạn.');
  }
  const body = (await response.json()) as { access_token?: unknown; error?: unknown };
  if (typeof body.access_token !== 'string' || body.access_token.length === 0) {
    throw new ApiError(400, 'invalid_token', 'Mã xác thực không đúng hoặc đã hết hạn.');
  }
  return body.access_token;
}

/** Lấy hồ sơ đã xác thực email từ nhà cung cấp. Thiếu email xác thực thì ném 422. */
export async function fetchProviderProfile(provider: OAuthProvider, accessToken: string): Promise<ProviderProfile> {
  const endpoints = providerEndpoints(provider);
  if (provider === 'google') {
    const response = await fetch(endpoints.userinfoUrl as string, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) throw new ApiError(400, 'invalid_token', 'Không đọc được thông tin người dùng.');
    const body = (await response.json()) as { sub?: unknown; email?: unknown; email_verified?: unknown; name?: unknown };
    if (typeof body.sub !== 'string' || body.sub.length === 0) {
      throw new ApiError(400, 'invalid_token', 'Không đọc được thông tin người dùng.');
    }
    if (typeof body.email !== 'string' || body.email.length === 0 || body.email_verified !== true) {
      throw new ApiError(422, 'validation_failed', 'Tài khoản Google chưa có email đã xác thực. Hãy đặt email đã xác thực ở Google rồi thử lại.', {
        fields: [{ path: 'email', message: 'Cần email đã xác thực.' }],
      });
    }
    return { subject: body.sub, email: body.email, name: typeof body.name === 'string' ? body.name : null };
  }
  const userResponse = await fetch(endpoints.userUrl as string, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' },
  });
  if (!userResponse.ok) throw new ApiError(400, 'invalid_token', 'Không đọc được thông tin người dùng.');
  const userBody = (await userResponse.json()) as { id?: unknown; name?: unknown; login?: unknown };
  if (typeof userBody.id !== 'number' && typeof userBody.id !== 'string') {
    throw new ApiError(400, 'invalid_token', 'Không đọc được thông tin người dùng.');
  }
  const emailsResponse = await fetch(endpoints.emailsUrl as string, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json' },
  });
  if (!emailsResponse.ok) throw new ApiError(400, 'invalid_token', 'Không đọc được email GitHub.');
  const emails = (await emailsResponse.json()) as Array<{ email?: unknown; primary?: unknown; verified?: unknown }>;
  const primary = Array.isArray(emails) ? emails.find((item) => item.primary === true && item.verified === true) : undefined;
  if (primary === undefined || typeof primary.email !== 'string' || primary.email.length === 0) {
    throw new ApiError(422, 'validation_failed', 'Tài khoản GitHub chưa có email chính đã xác thực. Hãy đặt email ở GitHub rồi thử lại.', {
      fields: [{ path: 'email', message: 'Cần email chính đã xác thực.' }],
    });
  }
  const name = typeof userBody.name === 'string' && userBody.name.length > 0 ? userBody.name : null;
  return { subject: String(userBody.id), email: primary.email, name };
}

/** URL trang đồng ý của nhà cung cấp (PKCE S256). */
export function authorizeUrl(
  provider: OAuthProvider,
  credentials: ProviderCredentials,
  redirectUri: string,
  scope: string,
  state: string,
  challenge: string,
): string {
  const params = new URLSearchParams({
    client_id: credentials.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${providerEndpoints(provider).authorizeUrl}?${params.toString()}`;
}

/** Xoá state/ticket hết hạn (gọi định kỳ trong test; production dựa vào TTL khi đọc). */
export function pruneOAuthStores(now: number = Date.now()): void {
  for (const [key, entry] of states) {
    if (entry.expiresAt <= now) states.delete(key);
  }
  for (const [key, entry] of tickets) {
    if (entry.expiresAt <= now) tickets.delete(key);
  }
}

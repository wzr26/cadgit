/**
 * Đăng nhập OAuth (Google/GitHub) với nhà cung cấp giả chạy cục bộ.
 *
 * Không gọi Google/GitHub thật. Fake provider có trang đồng ý tự động,
 * token endpoint và userinfo/email endpoint.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { createApp } from '../src/app.js';

import { createTestApp, createTestUser, resetDb, testConfig, testPool } from './helpers.js';
import { FakeOAuthServer } from './fakeOAuth.js';

let pool: Pool;
let app: ReturnType<typeof createTestApp>;
let google: FakeOAuthServer;
let github: FakeOAuthServer;
let googleBase = '';
let githubBase = '';

const OAUTH_ENV = [
  'OAUTH_GOOGLE_CLIENT_ID',
  'OAUTH_GOOGLE_CLIENT_SECRET',
  'OAUTH_GITHUB_CLIENT_ID',
  'OAUTH_GITHUB_CLIENT_SECRET',
  'OAUTH_GOOGLE_AUTHORIZE_URL',
  'OAUTH_GOOGLE_TOKEN_URL',
  'OAUTH_GOOGLE_USERINFO_URL',
  'OAUTH_GITHUB_AUTHORIZE_URL',
  'OAUTH_GITHUB_TOKEN_URL',
  'OAUTH_GITHUB_USER_URL',
  'OAUTH_GITHUB_EMAILS_URL',
];
const savedEnv: Record<string, string | undefined> = {};

function setOAuthEnv(): void {
  process.env.OAUTH_GOOGLE_CLIENT_ID = 'test-google-id';
  process.env.OAUTH_GOOGLE_CLIENT_SECRET = 'test-google-secret';
  process.env.OAUTH_GITHUB_CLIENT_ID = 'test-github-id';
  process.env.OAUTH_GITHUB_CLIENT_SECRET = 'test-github-secret';
  process.env.OAUTH_GOOGLE_AUTHORIZE_URL = `${googleBase}/authorize`;
  process.env.OAUTH_GOOGLE_TOKEN_URL = `${googleBase}/token`;
  process.env.OAUTH_GOOGLE_USERINFO_URL = `${googleBase}/userinfo`;
  process.env.OAUTH_GITHUB_AUTHORIZE_URL = `${githubBase}/authorize`;
  process.env.OAUTH_GITHUB_TOKEN_URL = `${githubBase}/token`;
  process.env.OAUTH_GITHUB_USER_URL = `${githubBase}/user`;
  process.env.OAUTH_GITHUB_EMAILS_URL = `${githubBase}/user/emails`;
}

beforeAll(async () => {
  pool = testPool();
  app = createTestApp(pool);
  for (const name of OAUTH_ENV) savedEnv[name] = process.env[name];
  google = new FakeOAuthServer('google');
  github = new FakeOAuthServer('github');
  googleBase = await google.start();
  githubBase = await github.start();
  setOAuthEnv();
});

afterAll(async () => {
  await google.stop();
  await github.stop();
  for (const name of OAUTH_ENV) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  await pool.end();
});

beforeEach(async () => {
  await resetDb(pool);
  setOAuthEnv();
});

/** Chạy trọn vòng start → authorize (fake) → callback, trả về response cuối. */
async function runCallbackFlow(provider: 'google' | 'github', redirect: string, cookieJar?: string): Promise<{ response: request.Response; state: string }> {
  const start = await request(app).get(`/api/v1/auth/oauth/${provider}/start?redirect=${encodeURIComponent(redirect)}`).redirects(0);
  expect(start.status).toBe(302);
  const authorizeUrl = new URL(start.headers.location as string);
  const state = authorizeUrl.searchParams.get('state') ?? '';
  expect(state.length).toBeGreaterThan(0);
  const consent = await fetch(authorizeUrl, { redirect: 'manual' });
  const callbackLocation = consent.headers.get('location');
  if (callbackLocation === null) throw new Error('fake oauth khong redirect');
  const callbackUrl = new URL(callbackLocation);
  const callbackPath = callbackUrl.pathname + callbackUrl.search;
  const agent = request(app).get(callbackPath).redirects(0);
  const response = cookieJar === undefined ? await agent : await agent.set('Cookie', cookieJar);
  return { response, state };
}

describe('oauth google: nguoi moi', () => {
  it('start 302 + PKCE, callback tao phieu, complete tao tai khoan', async () => {
    google.setNextProfile({ subject: 'gg-100', email: 'moi-oauth-1@example.test', emailVerified: true, name: 'Moi Oauth' });
    const start = await request(app).get('/api/v1/auth/oauth/google/start?redirect=/bang').redirects(0);
    expect(start.status).toBe(302);
    const authorizeUrl = new URL(start.headers.location as string);
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authorizeUrl.searchParams.get('code_challenge')).toBeTruthy();

    const { response } = await runCallbackFlow('google', '/bang');
    expect(response.status).toBe(302);
    const location = String(response.headers.location);
    expect(location).toContain('/signup/oauth?ticket=');
    const ticket = new URL(location, 'http://localhost').searchParams.get('ticket')!;
    expect(ticket.length).toBeGreaterThan(0);

    const done = await request(app).post('/api/v1/auth/oauth/complete').send({
      ticket,
      login: 'moioauth1',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(done.status).toBe(201);
    expect(done.body.login).toBe('moioauth1');
    expect(done.body.email).toBe('moi-oauth-1@example.test');
    expect(done.body.emailVerified).toBe(true);
    const cookie = String(done.headers['set-cookie']);
    const me = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(me.status).toBe(200);

    const identities = await request(app).get('/api/v1/me/identities').set('Cookie', cookie);
    expect(identities.status).toBe(200);
    expect(identities.body).toHaveLength(1);
    expect(identities.body[0].provider).toBe('google');

    const rows = await pool.query<{ password_hash: string | null }>(
      `SELECT password_hash FROM users WHERE account_id = $1`,
      [me.body.id],
    );
    expect(rows.rows[0]!.password_hash).toBeNull();
  });

  it('ticket dung hai lan thi 400', async () => {
    google.setNextProfile({ subject: 'gg-101', email: 'moi-oauth-2@example.test', emailVerified: true, name: 'Moi Hai' });
    const { response } = await runCallbackFlow('google', '/');
    const ticket = new URL(String(response.headers.location), 'http://localhost').searchParams.get('ticket')!;
    const first = await request(app).post('/api/v1/auth/oauth/complete').send({
      ticket,
      login: 'moioauth2',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/v1/auth/oauth/complete').send({
      ticket,
      login: 'moioauth2b',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(second.status).toBe(400);
    expect(second.body.error.code).toBe('invalid_token');
  });
});

describe('oauth: dang nhap lai va lien ket', () => {
  it('da lien ket thi dang nhap thang, khong can phieu', async () => {
    google.setNextProfile({ subject: 'gg-200', email: 'lien-ket-1@example.test', emailVerified: true, name: 'Lien Ket' });
    const first = await runCallbackFlow('google', '/bang');
    const ticket = new URL(String(first.response.headers.location), 'http://localhost').searchParams.get('ticket')!;
    await request(app).post('/api/v1/auth/oauth/complete').send({
      ticket,
      login: 'lienket1',
      acceptTerms: true,
      termsVersion: '1',
    });

    const second = await runCallbackFlow('google', '/bang');
    expect(second.response.status).toBe(302);
    expect(String(second.response.headers.location)).toBe('/bang');
    const cookie = String(second.response.headers['set-cookie']);
    expect(cookie.length).toBeGreaterThan(0);
    const me = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(me.body.login).toBe('lienket1');
  });

  it('email da xac thuc trung tai khoan cu thi tu dong lien ket', async () => {
    await createTestUser(pool, { login: 'cu1', password: 'Mat-khau-1234', email: 'trung-1@example.test', verified: true });
    google.setNextProfile({ subject: 'gg-201', email: 'trung-1@example.test', emailVerified: true, name: 'Cu Mot' });
    const { response } = await runCallbackFlow('google', '/');
    expect(response.status).toBe(302);
    expect(String(response.headers.location)).toBe('/');
    const me = await request(app).get('/api/v1/me').set('Cookie', String(response.headers['set-cookie']));
    expect(me.body.login).toBe('cu1');
    const identities = await request(app).get('/api/v1/me/identities').set('Cookie', String(response.headers['set-cookie']));
    expect(identities.body).toHaveLength(1);
  });

  it('email chua xac thuc o ca hai ben thi khong lien ket', async () => {
    await createTestUser(pool, { login: 'cu2', password: 'Mat-khau-1234', email: 'trung-2@example.test', verified: false });
    google.setNextProfile({ subject: 'gg-202', email: 'trung-2@example.test', emailVerified: false, name: 'Cu Hai' });
    const rejected = await runCallbackFlow('google', '/');
    expect(rejected.response.status).toBe(422);
  });

  it('github can email chinh da xac thuc, khong co thi 422', async () => {
    github.setNextProfile({ subject: 'gh-300', email: 'khong-xac-thuc@example.test', emailVerified: false, name: 'Github User' });
    const rejected = await runCallbackFlow('github', '/');
    expect(rejected.response.status).toBe(422);
    expect(rejected.response.body.error.code).toBe('validation_failed');
  });

  it('github email chinh da xac thuc thi tao duoc tai khoan', async () => {
    github.setNextProfile({ subject: 'gh-301', email: 'github-1@example.test', emailVerified: true, name: 'Github Mot' });
    const { response } = await runCallbackFlow('github', '/');
    expect(response.status).toBe(302);
    const ticket = new URL(String(response.headers.location), 'http://localhost').searchParams.get('ticket');
    expect(ticket).not.toBeNull();
    const done = await request(app)
      .post('/api/v1/auth/oauth/complete')
      .send({ ticket, login: 'githubuser1', acceptTerms: true, termsVersion: '1' });
    expect(done.status).toBe(201);
    expect(done.body.email).toBe('github-1@example.test');
  });
});

describe('oauth: chong gia mao', () => {
  it('state sai thi 400', async () => {
    const response = await request(app).get('/api/v1/auth/oauth/google/callback?code=x&state=sai').redirects(0);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_token');
  });

  it('state dung hai lan thi lan hai 400', async () => {
    google.setNextProfile({ subject: 'gg-400', email: 'hai-lan@example.test', emailVerified: true, name: 'Hai Lan' });
    const start = await request(app).get('/api/v1/auth/oauth/google/start?redirect=/').redirects(0);
    const authorizeUrl = new URL(start.headers.location as string);
    const state = authorizeUrl.searchParams.get('state')!;
    const consent = await fetch(authorizeUrl, { redirect: 'manual' });
    const consentLocation = consent.headers.get('location');
    if (consentLocation === null) throw new Error('fake oauth khong redirect');
    const code = new URL(consentLocation).searchParams.get('code')!;
    const first = await request(app).get(`/api/v1/auth/oauth/google/callback?code=${code}&state=${state}`).redirects(0);
    expect(first.status).toBe(302);
    const second = await request(app).get(`/api/v1/auth/oauth/google/callback?code=${code}&state=${state}`).redirects(0);
    expect(second.status).toBe(400);
  });

  it('redirect ra ngoai bi thay bang /', async () => {
    // Dung tai khoan da lien ket: sau login phai ve '/' thay vi ra ngoai.
    google.setNextProfile({ subject: 'gg-402', email: 'evil-lien-ket@example.test', emailVerified: true, name: 'Evil' });
    const first = await runCallbackFlow('google', '/');
    const ticket = new URL(String(first.response.headers.location), 'http://localhost').searchParams.get('ticket')!;
    await request(app).post('/api/v1/auth/oauth/complete').send({
      ticket,
      login: 'evillk',
      acceptTerms: true,
      termsVersion: '1',
    });
    for (const evil of ['https://evil.example/x', '//evil.example/x']) {
      google.setNextProfile({ subject: 'gg-402', email: 'evil-lien-ket@example.test', emailVerified: true, name: 'Evil' });
      const { response } = await runCallbackFlow('google', evil);
      expect(response.status).toBe(302);
      expect(String(response.headers.location)).toBe('/');
    }
  });

  it('provider chua cau hinh thi 404', async () => {
    delete process.env.OAUTH_GITHUB_CLIENT_ID;
    try {
      const start = await request(app).get('/api/v1/auth/oauth/github/start?redirect=/').redirects(0);
      expect(start.status).toBe(404);
    } finally {
      setOAuthEnv();
    }
  });

  it('provider la thi 404', async () => {
    const start = await request(app).get('/api/v1/auth/oauth/unknown/start?redirect=/').redirects(0);
    expect(start.status).toBe(404);
  });
});

describe('oauth: go lien ket', () => {
  it('go lien ket duy nhat khi khong co mat khau thi 422', async () => {
    google.setNextProfile({ subject: 'gg-500', email: 'go-1@example.test', emailVerified: true, name: 'Go Mot' });
    const { response } = await runCallbackFlow('google', '/');
    const ticket = new URL(String(response.headers.location), 'http://localhost').searchParams.get('ticket')!;
    const done = await request(app).post('/api/v1/auth/oauth/complete').send({
      ticket,
      login: 'goonly1',
      acceptTerms: true,
      termsVersion: '1',
    });
    const cookie = String(done.headers['set-cookie']);
    const removed = await request(app).delete('/api/v1/me/identities/google').set('Cookie', cookie);
    expect(removed.status).toBe(422);
    expect(removed.body.error.code).toBe('validation_failed');
  });

  it('co mat khau thi go duoc', async () => {
    await createTestUser(pool, { login: 'go2', password: 'Mat-khau-1234', email: 'go-2@example.test', verified: true });
    const login = await request(app).post('/api/v1/auth/login').send({ username: 'go2', password: 'Mat-khau-1234' });
    const cookie = String(login.headers['set-cookie']);
    // Lien ket bang cach dung email trung (da xac thuc ca hai ben).
    github.setNextProfile({ subject: 'gh-501', email: 'go-2@example.test', emailVerified: true, name: 'Go Hai' });
    const start = await request(app).get('/api/v1/auth/oauth/github/start?redirect=/').set('Cookie', cookie).redirects(0);
    expect(start.status).toBe(302);
    const authorizeUrl = new URL(start.headers.location as string);
    const consent = await fetch(authorizeUrl, { redirect: 'manual' });
    const consentLocation = consent.headers.get('location');
    if (consentLocation === null) throw new Error('fake oauth khong redirect');
    const callbackUrl = new URL(consentLocation);
    const linked = await request(app)
      .get(callbackUrl.pathname + callbackUrl.search)
      .redirects(0);
    expect(linked.status).toBe(302);
    const listBefore = await request(app).get('/api/v1/me/identities').set('Cookie', cookie);
    expect(listBefore.body).toHaveLength(1);
    const removed = await request(app).delete('/api/v1/me/identities/github').set('Cookie', cookie);
    expect(removed.status).toBe(204);
    const listAfter = await request(app).get('/api/v1/me/identities').set('Cookie', cookie);
    expect(listAfter.body).toHaveLength(0);
  });
});

describe('oauth: /auth/config liet ke nha cung cap da cau hinh', () => {
  it('du client id/secret thi co mat, thieu thi vang', async () => {
    const config = await request(app).get('/api/v1/auth/config');
    expect(config.body.oauthProviders).toEqual(['google', 'github']);

    delete process.env.OAUTH_GITHUB_CLIENT_ID;
    const partial = await request(app).get('/api/v1/auth/config');
    expect(partial.body.oauthProviders).toEqual(['google']);
    process.env.OAUTH_GITHUB_CLIENT_ID = 'test-github-id';
  });
});

describe('oauth: dang ky dong', () => {
  it('SIGNUP_MODE=closed: nguoi moi 403, nguoi cu van dang nhap duoc', async () => {
    const closedApp = createApp({ ...testConfig(), signupMode: 'closed' }, pool);
    const config = await request(closedApp).get('/api/v1/auth/config');
    expect(config.body.signupMode).toBe('closed');

    google.setNextProfile({ subject: 'gg-600', email: 'dong-oauth@example.test', emailVerified: true, name: 'Dong' });
    const start = await request(closedApp).get('/api/v1/auth/oauth/google/start?redirect=/').redirects(0);
    expect(start.status).toBe(302);
    const authorizeUrl = new URL(start.headers.location as string);
    const consent = await fetch(authorizeUrl, { redirect: 'manual' });
    const consentLocation = consent.headers.get('location');
    if (consentLocation === null) throw new Error('fake oauth khong redirect');
    const callbackUrl = new URL(consentLocation);
    const denied = await request(closedApp)
      .get(callbackUrl.pathname + callbackUrl.search)
      .redirects(0);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('signup_closed');

    await createTestUser(pool, { login: 'cu3', password: 'Mat-khau-1234', email: 'cu-3@example.test', verified: true });
    google.setNextProfile({ subject: 'gg-601', email: 'cu-3@example.test', emailVerified: true, name: 'Cu Ba' });
    const start2 = await request(closedApp).get('/api/v1/auth/oauth/google/start?redirect=/').redirects(0);
    const authorizeUrl2 = new URL(start2.headers.location as string);
    const consent2 = await fetch(authorizeUrl2, { redirect: 'manual' });
    const consentLocation2 = consent2.headers.get('location');
    if (consentLocation2 === null) throw new Error('fake oauth khong redirect');
    const callbackUrl2 = new URL(consentLocation2);
    const back = await request(closedApp)
      .get(callbackUrl2.pathname + callbackUrl2.search)
      .redirects(0);
    expect(back.status).toBe(302);
  });
});

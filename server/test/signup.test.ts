/**
 * Đăng ký công khai, xác thực email, quên/đặt lại mật khẩu (D31, P3-11).
 *
 * Mail thật qua Mailpit (127.0.0.1:8025): không mock việc gửi mail.
 * DB thật, không mock.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit, resetRateLimits } from '../src/auth/rateLimit.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

const MAILPIT = 'http://127.0.0.1:8025';

interface MailpitAddress {
  Address: string;
}

interface MailpitSummary {
  ID: string;
  To: MailpitAddress[];
  Subject: string;
}

async function mailpitAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${MAILPIT}/api/v1/messages?limit=1`);
    return response.ok;
  } catch {
    return false;
  }
}

async function clearMailpit(): Promise<void> {
  const response = await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
  if (!response.ok) throw new Error(`khong xoa duoc mailpit (status ${response.status})`);
}

async function mailpitMessages(): Promise<MailpitSummary[]> {
  const response = await fetch(`${MAILPIT}/api/v1/messages?limit=50`);
  if (!response.ok) throw new Error(`khong doc duoc mailpit (status ${response.status})`);
  const body = (await response.json()) as { messages?: MailpitSummary[] };
  return body.messages ?? [];
}

async function mailpitHtml(id: string): Promise<string> {
  const response = await fetch(`${MAILPIT}/api/v1/message/${id}`);
  if (!response.ok) throw new Error(`khong doc duoc mail ${id} (status ${response.status})`);
  const body = (await response.json()) as { HTML?: string };
  return body.HTML ?? '';
}

/** Lấy token mới nhất gửi tới một địa chỉ (từ link trong HTML). */
async function latestTokenFor(email: string): Promise<string> {
  const messages = await mailpitMessages();
  const matches = messages.filter((message) => message.To.some((to) => to.Address.toLowerCase() === email.toLowerCase()));
  if (matches.length === 0) throw new Error(`khong co mail nao toi ${email}`);
  const newest = matches.sort((a, b) => (a.ID < b.ID ? 1 : -1))[0]!;
  const html = await mailpitHtml(newest.ID);
  const found = /[?&]token=([A-Za-z0-9\-_]{20,})/.exec(html);
  if (found === null) throw new Error('mail khong co link token');
  return found[1]!;
}

let pool: Pool;
let app: ReturnType<typeof createTestApp>;

beforeAll(async () => {
  pool = testPool();
  app = createTestApp(pool);
  if (!(await mailpitAvailable())) {
    throw new Error('Mailpit chua chay (docker compose up -d mailpit): khong kiem chung duoc P3-11.');
  }
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await resetDb(pool);
  resetRateLimit();
  resetRateLimits();
  await clearMailpit();
});

describe('dang ky cong khai', () => {
  it('GET /auth/config tra che do mo', async () => {
    const response = await request(app).get('/api/v1/auth/config');
    expect(response.status).toBe(200);
    expect(response.body.signupMode).toBe('open');
    expect(response.body.emailVerificationRequired).toBe(true);
    expect(typeof response.body.termsVersion).toBe('string');
    expect(response.body.oauthProviders).toEqual([]);
  });

  it('dang ky -> nhan mail -> xac thuc -> tao repo duoc', async () => {
    const signup = await request(app).post('/api/v1/auth/signup').send({
      login: 'moi1',
      email: 'nguoi-moi-1@example.test',
      password: 'Mat-khau-manh-01',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(signup.status).toBe(201);
    expect(signup.body.login).toBe('moi1');
    expect(signup.body.email).toBe('nguoi-moi-1@example.test');
    expect(signup.body.emailVerified).toBe(false);
    const cookie = String(signup.headers['set-cookie']);
    expect(cookie.length).toBeGreaterThan(0);

    const token = await latestTokenFor('nguoi-moi-1@example.test');
    expect(token.length).toBeGreaterThanOrEqual(40);

    // DB chỉ lưu bản băm, không lưu mã thô.
    const rows = await pool.query<{ token_hash: Buffer }>('SELECT token_hash FROM email_tokens');
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]!.token_hash.equals(Buffer.from(token, 'utf8'))).toBe(false);

    const verify = await request(app).post('/api/v1/auth/email/verify').send({ token });
    expect(verify.status).toBe(204);

    const me = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(me.body.emailVerified).toBe(true);

    const repo = await request(app)
      .post('/api/v1/repos')
      .set('Cookie', cookie)
      .send({ name: 'sau-khi-xac-thuc', units: 'm' });
    expect(repo.status).toBe(201);
  });

  it('chua xac thuc thi tao repo bi 403 email_not_verified', async () => {
    const signup = await request(app).post('/api/v1/auth/signup').send({
      login: 'moi2',
      email: 'nguoi-moi-2@example.test',
      password: 'Mat-khau-manh-02',
      acceptTerms: true,
      termsVersion: '1',
    });
    const cookie = String(signup.headers['set-cookie']);
    const repo = await request(app).post('/api/v1/repos').set('Cookie', cookie).send({ name: 'chua-duoc', units: 'm' });
    expect(repo.status).toBe(403);
    expect(repo.body.error.code).toBe('email_not_verified');
  });

  it('trung login / trung email thi 409 dung field', async () => {
    await request(app).post('/api/v1/auth/signup').send({
      login: 'trung1',
      email: 'trung-1@example.test',
      password: 'Mat-khau-manh-03',
      acceptTerms: true,
      termsVersion: '1',
    });
    const sameLogin = await request(app).post('/api/v1/auth/signup').send({
      login: 'Trung1',
      email: 'khac@example.test',
      password: 'Mat-khau-manh-04',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(sameLogin.status).toBe(409);
    expect(sameLogin.body.error.code).toBe('conflict');
    expect(sameLogin.body.error.details.field).toBe('login');

    const sameEmail = await request(app).post('/api/v1/auth/signup').send({
      login: 'khac2',
      email: 'TRUNG-1@example.test',
      password: 'Mat-khau-manh-05',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(sameEmail.status).toBe(409);
    expect(sameEmail.body.error.details.field).toBe('email');
  });

  it('mat khau yeu va dieu khoan sai thi 422', async () => {
    const weak = await request(app).post('/api/v1/auth/signup').send({
      login: 'yeu1',
      email: 'yeu-1@example.test',
      password: 'password',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(weak.status).toBe(422);
    expect(weak.body.error.code).toBe('validation_failed');

    const sameAsLogin = await request(app).post('/api/v1/auth/signup').send({
      login: 'trungten1',
      email: 'trungten-1@example.test',
      password: 'trungten1',
      acceptTerms: true,
      termsVersion: '1',
    });
    expect(sameAsLogin.status).toBe(422);

    const noTerms = await request(app).post('/api/v1/auth/signup').send({
      login: 'yeu2',
      email: 'yeu-2@example.test',
      password: 'Mat-khau-manh-06',
      acceptTerms: false,
      termsVersion: '1',
    });
    expect(noTerms.status).toBe(422);

    const oldTerms = await request(app).post('/api/v1/auth/signup').send({
      login: 'yeu3',
      email: 'yeu-3@example.test',
      password: 'Mat-khau-manh-07',
      acceptTerms: true,
      termsVersion: '0',
    });
    expect(oldTerms.status).toBe(422);
  });

  it('dang ky qua 5 lan/gio/IP thi 429 co Retry-After', async () => {
    for (let i = 0; i < 5; i += 1) {
      const response = await request(app)
        .post('/api/v1/auth/signup')
        .send({ login: `gioihan${i}`, email: `gioi-han-${i}@example.test`, password: 'Mat-khau-manh-11', acceptTerms: true, termsVersion: '1' });
      expect(response.status).toBe(201);
    }
    const limited = await request(app)
      .post('/api/v1/auth/signup')
      .send({ login: 'gioihan5', email: 'gioi-han-5@example.test', password: 'Mat-khau-manh-12', acceptTerms: true, termsVersion: '1' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('rate_limited');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('ma xac thuc sai hoac dung lai thi 400', async () => {
    const wrong = await request(app).post('/api/v1/auth/email/verify').send({ token: 'a'.repeat(43) });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('invalid_token');

    await request(app).post('/api/v1/auth/signup').send({
      login: 'dunglai1',
      email: 'dung-lai-1@example.test',
      password: 'Mat-khau-manh-13',
      acceptTerms: true,
      termsVersion: '1',
    });
    const token = await latestTokenFor('dung-lai-1@example.test');
    const first = await request(app).post('/api/v1/auth/email/verify').send({ token });
    expect(first.status).toBe(204);
    const reuse = await request(app).post('/api/v1/auth/email/verify').send({ token });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('invalid_token');
  });

  it('ma xac thuc het han thi 400', async () => {
    await request(app).post('/api/v1/auth/signup').send({
      login: 'hethan1',
      email: 'het-han-1@example.test',
      password: 'Mat-khau-manh-14',
      acceptTerms: true,
      termsVersion: '1',
    });
    const token = await latestTokenFor('het-han-1@example.test');
    await pool.query(`UPDATE email_tokens SET expires_at = now() - interval '1 minute'`);
    const expired = await request(app).post('/api/v1/auth/email/verify').send({ token });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('invalid_token');
  });
});

describe('quen va dat lai mat khau', () => {
  it('email co va khong co deu 202, chi email co nhan mail', async () => {
    await createTestUser(pool, { login: 'quen1', password: 'Mat-khau-cu-01', email: 'quen-1@example.test', verified: true });
    const known = await request(app).post('/api/v1/auth/password/forgot').send({ email: 'quen-1@example.test' });
    expect(known.status).toBe(202);
    const unknown = await request(app).post('/api/v1/auth/password/forgot').send({ email: 'khong-co@example.test' });
    expect(unknown.status).toBe(202);
    expect(unknown.body).toEqual(known.body);

    const messages = await mailpitMessages();
    expect(messages.filter((message) => message.To.some((to) => to.Address === 'quen-1@example.test'))).toHaveLength(1);
    expect(messages.filter((message) => message.To.some((to) => to.Address === 'khong-co@example.test'))).toHaveLength(0);
  });

  it('dat lai xong: dang nhap duoc bang mat khau moi, phien cu chet', async () => {
    await createTestUser(pool, { login: 'quen2', password: 'Mat-khau-cu-02', email: 'quen-2@example.test', verified: true });
    const login = await request(app).post('/api/v1/auth/login').send({ username: 'quen2', password: 'Mat-khau-cu-02' });
    const oldCookie = String(login.headers['set-cookie']);

    await request(app).post('/api/v1/auth/password/forgot').send({ email: 'quen-2@example.test' });
    const token = await latestTokenFor('quen-2@example.test');
    const reset = await request(app).post('/api/v1/auth/password/reset').send({ token, password: 'Mat-khau-moi-02' });
    expect(reset.status).toBe(204);

    const stale = await request(app).get('/api/v1/me').set('Cookie', oldCookie);
    expect(stale.status).toBe(401);

    const ok = await request(app).post('/api/v1/auth/login').send({ username: 'quen2', password: 'Mat-khau-moi-02' });
    expect(ok.status).toBe(200);
    const old = await request(app).post('/api/v1/auth/login').send({ username: 'quen2', password: 'Mat-khau-cu-02' });
    expect(old.status).toBe(401);

    const reuse = await request(app).post('/api/v1/auth/password/reset').send({ token, password: 'Mat-khau-moi-03' });
    expect(reuse.status).toBe(400);
  });

  it('ma dat lai het han thi 400', async () => {
    await createTestUser(pool, { login: 'quen3', password: 'Mat-khau-cu-03', email: 'quen-3@example.test', verified: true });
    await request(app).post('/api/v1/auth/password/forgot').send({ email: 'quen-3@example.test' });
    const token = await latestTokenFor('quen-3@example.test');
    await pool.query(`UPDATE email_tokens SET expires_at = now() - interval '1 minute'`);
    const expired = await request(app).post('/api/v1/auth/password/reset').send({ token, password: 'Mat-khau-moi-04' });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('invalid_token');
  });

  it('quen mat khau qua han thi 429', async () => {
    await createTestUser(pool, { login: 'quen4', password: 'Mat-khau-cu-04', email: 'quen-4@example.test', verified: true });
    for (let i = 0; i < 3; i += 1) {
      const response = await request(app).post('/api/v1/auth/password/forgot').send({ email: 'quen-4@example.test' });
      expect(response.status).toBe(202);
    }
    const limited = await request(app).post('/api/v1/auth/password/forgot').send({ email: 'quen-4@example.test' });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('doi email', () => {
  it('doi email: 202, gui mail toi dia chi moi, xac thuc xong moi doi', async () => {
    await createTestUser(pool, { login: 'doi1', password: 'Mat-khau-doi-01', email: 'doi-cu-1@example.test', verified: true });
    const login = await request(app).post('/api/v1/auth/login').send({ username: 'doi1', password: 'Mat-khau-doi-01' });
    const cookie = String(login.headers['set-cookie']);

    const change = await request(app).patch('/api/v1/me/email').set('Cookie', cookie).send({
      email: 'doi-moi-1@example.test',
      password: 'Mat-khau-doi-01',
    });
    expect(change.status).toBe(202);

    const before = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(before.body.email).toBe('doi-cu-1@example.test');
    expect(before.body.emailVerified).toBe(true);

    const token = await latestTokenFor('doi-moi-1@example.test');
    const verify = await request(app).post('/api/v1/auth/email/verify').send({ token });
    expect(verify.status).toBe(204);

    const after = await request(app).get('/api/v1/me').set('Cookie', cookie);
    expect(after.body.email).toBe('doi-moi-1@example.test');
    expect(after.body.emailVerified).toBe(true);
  });

  it('sai mat khau thi 401, trung email thi 409', async () => {
    await createTestUser(pool, { login: 'doi2', password: 'Mat-khau-doi-02', email: 'doi-cu-2@example.test', verified: true });
    await createTestUser(pool, { login: 'doi3', password: 'Mat-khau-doi-03', email: 'doi-cu-3@example.test', verified: true });
    const login = await request(app).post('/api/v1/auth/login').send({ username: 'doi2', password: 'Mat-khau-doi-02' });
    const cookie = String(login.headers['set-cookie']);

    const wrong = await request(app).patch('/api/v1/me/email').set('Cookie', cookie).send({
      email: 'doi-moi-2@example.test',
      password: 'sai-mat-khau',
    });
    expect(wrong.status).toBe(401);

    const taken = await request(app).patch('/api/v1/me/email').set('Cookie', cookie).send({
      email: 'DOI-CU-3@example.test',
      password: 'Mat-khau-doi-02',
    });
    expect(taken.status).toBe(409);
    expect(taken.body.error.details.field).toBe('email');
  });
});

describe('gui lai mail xac thuc', () => {
  it('qua 3 lan/gio thi 429', async () => {
    const signup = await request(app).post('/api/v1/auth/signup').send({
      login: 'gui1',
      email: 'gui-lai-1@example.test',
      password: 'Mat-khau-manh-20',
      acceptTerms: true,
      termsVersion: '1',
    });
    const cookie = String(signup.headers['set-cookie']);
    for (let i = 0; i < 3; i += 1) {
      const response = await request(app).post('/api/v1/auth/email/resend').set('Cookie', cookie);
      expect(response.status).toBe(204);
    }
    const limited = await request(app).post('/api/v1/auth/email/resend').set('Cookie', cookie);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('da xac thuc roi thi 204 va khong gui them', async () => {
    const signup = await request(app).post('/api/v1/auth/signup').send({
      login: 'gui2',
      email: 'gui-lai-2@example.test',
      password: 'Mat-khau-manh-21',
      acceptTerms: true,
      termsVersion: '1',
    });
    const cookie = String(signup.headers['set-cookie']);
    const token = await latestTokenFor('gui-lai-2@example.test');
    await request(app).post('/api/v1/auth/email/verify').send({ token });
    await clearMailpit();
    const response = await request(app).post('/api/v1/auth/email/resend').set('Cookie', cookie);
    expect(response.status).toBe(204);
    expect(await mailpitMessages()).toHaveLength(0);
  });
});

describe('dang ky dong', () => {
  it('SIGNUP_MODE=closed thi tu chối 403 signup_closed', async () => {
    const closedPool = testPool();
    const closedApp = createTestApp(closedPool, undefined, { signupMode: 'closed' });
    try {
      const config = await request(closedApp).get('/api/v1/auth/config');
      expect(config.body.signupMode).toBe('closed');
      const signup = await request(closedApp).post('/api/v1/auth/signup').send({
        login: 'dong1',
        email: 'dong-1@example.test',
        password: 'Mat-khau-manh-31',
        acceptTerms: true,
        termsVersion: '1',
      });
      expect(signup.status).toBe(403);
      expect(signup.body.error.code).toBe('signup_closed');
    } finally {
      await closedPool.end();
    }
  });
});

describe('tai khoan chua xac thuc bi chan', () => {
  it('tao to chuc va push bi 403 email_not_verified', async () => {
    const signup = await request(app).post('/api/v1/auth/signup').send({
      login: 'chua1',
      email: 'chua-1@example.test',
      password: 'Mat-khau-manh-30',
      acceptTerms: true,
      termsVersion: '1',
    });
    const cookie = String(signup.headers['set-cookie']);
    const org = await request(app).post('/api/v1/orgs').set('Cookie', cookie).send({ login: 'tochua1' });
    expect(org.status).toBe(403);
    expect(org.body.error.code).toBe('email_not_verified');
  });
});

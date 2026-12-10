/**
 * Contract test (P3-10): đảm bảo `spec/openapi.yaml` khớp code.
 *
 * (a) Mọi route Express (trừ phần `x-phase: P7`) có trong `openapi.yaml` và
 *     ngược lại (so cả phương thức và đường dẫn).
 * (b) Với mỗi nhóm endpoint đại diện, phản hồi thật hợp lệ theo schema
 *     (dùng `ajv` + `@apidevtools/swagger-parser`).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const Ajv = require('ajv');

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { buildSampleHistory } from './readFixtures.js';

let pool: Pool;
let app: ReturnType<typeof createTestApp>;
let cookie: string;
let authorId: number;
let sampleCommit: string;

beforeAll(async () => {
  pool = testPool();
  app = createTestApp(pool);
});

afterAll(async () => {
  await pool.end();
});

beforeEach(async () => {
  await resetDb(pool);
  resetRateLimit();
  await createTestUser(pool, { login: 'chu', password: 'mat-khau-123456' });
  const owner = await findUserByLogin(pool, 'chu');
  if (owner === undefined) throw new Error('thieu user');
  authorId = owner.id;
  await createRepo(pool, {
    ownerId: owner.id,
    ownerKind: 'user',
    name: 'repo',
    visibility: 'private',
    units: 'm',
    orgId: null,
  });
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ username: 'chu', password: 'mat-khau-123456' });
  cookie = String(login.headers['set-cookie']);
  const history = await buildSampleHistory(app, cookie, authorId);
  sampleCommit = history.commits[0] as string;
  for (const [name, commit] of [
    ['main', history.main],
    ['feature', history.feature],
  ] as Array<[string, string]>) {
    await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: `refs/heads/${name}`, old: null, new: commit });
  }
});

/** Chuẩn hoá đường dẫn Express -> OpenAPI. */
function normalizeExpressPath(path: string): string {
  const stripped = path.replace(/^\/api\/v1/, '');
  return stripped.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
}

/** Thu thập mọi route Express (method + path). */
function collectExpressRoutes(app: unknown): Set<string> {
  const routes = new Set<string>();
  const router = (app as { router?: { stack?: unknown[] } }).router;
  const stack = router?.stack ?? [];
  const walk = (layer: unknown): void => {
    const record = layer as {
      route?: { path: string; methods: Record<string, boolean> };
      handle?: { stack?: unknown[] };
      name?: string;
    };
    if (record.route !== undefined) {
      const path = record.route.path;
      for (const method of Object.keys(record.route.methods)) {
        routes.add(`${method.toUpperCase()} ${normalizeExpressPath(path)}`);
      }
      return;
    }
    if (Array.isArray(record.handle?.stack)) {
      for (const child of record.handle.stack) walk(child);
    }
  };
  for (const layer of stack) walk(layer);
  return routes;
}

/** Thu thập mọi path OpenAPI (method + path). */
function collectOpenApiRoutes(spec: unknown): Set<string> {
  const routes = new Set<string>();
  const paths = (spec as { paths?: Record<string, Record<string, unknown>> }).paths ?? {};
  for (const [path, methods] of Object.entries(paths)) {
    for (const method of Object.keys(methods)) {
      if (['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method)) {
        routes.add(`${method.toUpperCase()} ${path}`);
      }
    }
  }
  return routes;
}

/**
 * Các path có `x-phase` (P7, hoặc task P6 đã có đặc tả nhưng chưa làm) — loại khỏi so sánh.
 * Task cài route thì xóa dòng `x-phase` của path đó trong openapi.yaml.
 */
function p7Paths(spec: unknown): Set<string> {
  const result = new Set<string>();
  const paths = (spec as { paths?: Record<string, { 'x-phase'?: string } & Record<string, unknown>> }).paths ?? {};
  for (const [path, value] of Object.entries(paths)) {
    if ((value as { 'x-phase'?: string })['x-phase'] !== undefined) result.add(path);
  }
  return result;
}


/** Chuyển `nullable: true` của OpenAPI 3.0 thành union với null cho ajv. */
function normalizeSchema(schema: unknown): unknown {
  if (schema === null || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(normalizeSchema);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema as Record<string, unknown>)) {
    if (key === 'nullable' && value === true) continue;
    out[key] = normalizeSchema(value);
  }
  const original = schema as Record<string, unknown>;
  if (original.nullable === true) {
    const type = original.type;
    if (typeof type === 'string') {
      out.type = [type, 'null'];
    } else if (Array.isArray(type)) {
      out.type = [...type, 'null'];
    } else {
      out.oneOf = [normalizeSchema({ ...original, nullable: false }), { type: 'null' }];
    }
  }
  return out;
}

describe('contract (P3-10)', () => {
  let spec: unknown;
  let expressRoutes: Set<string>;
  let openApiRoutes: Set<string>;

  beforeAll(async () => {
    // Đường dẫn tương đối để chạy được trong worktree song song (không đọc cây chính).
    spec = await SwaggerParser.dereference(
      fileURLToPath(new URL('../../spec/openapi.yaml', import.meta.url)),
    );
    expressRoutes = collectExpressRoutes(app);
    const allOpenApi = collectOpenApiRoutes(spec);
    const p7 = p7Paths(spec);
    openApiRoutes = new Set<string>();
    for (const route of allOpenApi) {
      const path = route.split(' ').slice(1).join(' ');
      if (p7.has(path)) continue;
      openApiRoutes.add(route);
    }
  });

  // ---------------------------------------------------------------- (a)
  it('moi route Express (tru P7) co trong openapi.yaml', () => {
    const missing: string[] = [];
    for (const route of expressRoutes) {
      if (!openApiRoutes.has(route)) missing.push(route);
    }
    expect(missing, `route Express khong co trong openapi: ${missing.join(', ')}`).toEqual([]);
  });

  it('moi route openapi.yaml (tru P7) co trong Express', () => {
    const missing: string[] = [];
    for (const route of openApiRoutes) {
      if (!expressRoutes.has(route)) missing.push(route);
    }
    expect(missing, `route openapi khong co trong Express: ${missing.join(', ')}`).toEqual([]);
  });

  // ---------------------------------------------------------------- (b)
  it('phan hoi hop le theo schema (endpoint dai dien + 4xx + dang ky/oauth/P3-13)', async () => {
    const { OIDS } = await import('./readFixtures.js');

    const responses: Array<{ method: string; path: string; status: number; body: unknown }> = [];
    const record = (method: string, path: string, status: number, body: unknown) => {
      responses.push({ method, path, status, body });
    };

    const health = await request(app).get('/api/v1/health');
    record('GET', '/health', health.status, health.body);

    const branches = await request(app).get('/api/v1/repos/chu/repo/branches').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/branches', branches.status, branches.body);

    const commits = await request(app).get('/api/v1/repos/chu/repo/commits').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/commits', commits.status, commits.body);

    const detail = await request(app).get(`/api/v1/repos/chu/repo/commits/${sampleCommit}`).set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/commits/{hash}', detail.status, detail.body);

    const features = await request(app).get('/api/v1/repos/chu/repo/features').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/features', features.status, features.body);

    const layers = await request(app).get('/api/v1/repos/chu/repo/layers').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/layers', layers.status, layers.body);

    const stats = await request(app).get('/api/v1/repos/chu/repo/stats').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/stats', stats.status, stats.body);

    const feed = await request(app).get('/api/v1/me/events').set('Cookie', cookie);
    record('GET', '/me/events', feed.status, feed.body);

    const byOwner = await request(app).get('/api/v1/repos').query({owner: 'chu'}).set('Cookie', cookie);
    record('GET', '/repos', byOwner.status, byOwner.body);

    const events = await request(app).get('/api/v1/repos/chu/repo/events').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/events', events.status, events.body);

    const refs = await request(app).get('/api/v1/repos/chu/repo/git/refs').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/git/refs', refs.status, refs.body);

    const permission = await request(app).get('/api/v1/repos/chu/repo/permission').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/permission', permission.status, permission.body);

    const collaborators = await request(app).get('/api/v1/repos/chu/repo/collaborators').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/collaborators', collaborators.status, collaborators.body);

    const compare = await request(app).get('/api/v1/repos/chu/repo/compare/main...feature').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/compare/{range}', compare.status, compare.body);

    const history = await request(app)
      .get(`/api/v1/repos/chu/repo/objects/${OIDS.a}/history`)
      .query({ ref: 'main' })
      .set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/objects/{oid}/history', history.status, history.body);

    const diff = await request(app).get(`/api/v1/repos/chu/repo/commits/${sampleCommit}/diff`).set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}/commits/{hash}/diff', diff.status, diff.body);

    const fetchResponse = await request(app)
      .post('/api/v1/repos/chu/repo/git/fetch')
      .set('Cookie', cookie)
      .send({ want: [sampleCommit], have: [] });
    record('POST', '/repos/{owner}/{repo}/git/fetch', fetchResponse.status, fetchResponse.body);

    const refUpdate = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/heads/zz', old: null, new: sampleCommit });
    record('POST', '/repos/{owner}/{repo}/git/refs/update', refUpdate.status, refUpdate.body);

    const me = await request(app).get('/api/v1/me').set('Cookie', cookie);
    record('GET', '/me', me.status, me.body);

    const repo = await request(app).get('/api/v1/repos/chu/repo').set('Cookie', cookie);
    record('GET', '/repos/{owner}/{repo}', repo.status, repo.body);
    // Fixture phai la private: neu la public thi ca 404 cua nguoi ngoai vo nghia.
    expect(repo.status).toBe(200);
    expect((repo.body as { visibility?: string }).visibility).toBe('private');

    // ---- 7 ca loi 4xx (validate body theo schema cua dung ma do) ----
    // Nguoi ngoai (khong co quyen): 404 khi doc repo private.
    await createTestUser(pool, { login: 'ngoai', password: 'mat-khau-123456' });
    const outsiderLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'ngoai', password: 'mat-khau-123456' });
    const outsiderCookie = String(outsiderLogin.headers['set-cookie']);
    const repoHidden = await request(app).get('/api/v1/repos/chu/repo').set('Cookie', outsiderCookie);
    expect(repoHidden.status).toBe(404);
    record('GET', '/repos/{owner}/{repo}', repoHidden.status, repoHidden.body);

    // Nguoi chi co quyen Read: 403 khi cap nhat ref.
    await createTestUser(pool, { login: 'docgia', password: 'mat-khau-123456' });
    await request(app)
      .put('/api/v1/repos/chu/repo/collaborators/docgia')
      .set('Cookie', cookie)
      .send({ permission: 'read' });
    const readerLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'docgia', password: 'mat-khau-123456' });
    const readerCookie = String(readerLogin.headers['set-cookie']);
    const forbiddenUpdate = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', readerCookie)
      .send({ ref: 'refs/heads/zz', old: sampleCommit, new: sampleCommit });
    expect(forbiddenUpdate.status).toBe(403);
    record('POST', '/repos/{owner}/{repo}/git/refs/update', forbiddenUpdate.status, forbiddenUpdate.body);

    // old sai: 409 non_fast_forward.
    const conflictUpdate = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/heads/main', old: 'b'.repeat(64), new: sampleCommit });
    expect(conflictUpdate.status).toBe(409);
    record('POST', '/repos/{owner}/{repo}/git/refs/update', conflictUpdate.status, conflictUpdate.body);

    // Ten ref xau: 422.
    const badRef = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', cookie)
      .send({ ref: 'refs/tags/v1', old: null, new: sampleCommit });
    expect(badRef.status).toBe(422);
    record('POST', '/repos/{owner}/{repo}/git/refs/update', badRef.status, badRef.body);

    // Commit khong ton tai: 404.
    const noCommit = await request(app)
      .get(`/api/v1/repos/chu/repo/commits/${'a'.repeat(64)}`)
      .set('Cookie', cookie);
    expect(noCommit.status).toBe(404);
    record('GET', '/repos/{owner}/{repo}/commits/{hash}', noCommit.status, noCommit.body);

    // Chua dang nhap: 401.
    const noAuth = await request(app).get('/api/v1/me');
    expect(noAuth.status).toBe(401);
    record('GET', '/me', noAuth.status, noAuth.body);

    // Sai mat khau: 401.
    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'sai-mat-khau' });
    expect(badLogin.status).toBe(401);
    record('POST', '/auth/login', badLogin.status, badLogin.body);

    // ---- route dang ky cong khai (P3-11) ----
    const authConfig = await request(app).get('/api/v1/auth/config');
    expect(authConfig.status).toBe(200);
    record('GET', '/auth/config', authConfig.status, authConfig.body);

    const signup = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        login: 'moi-hop-dong',
        email: 'moi-hop-dong@example.test',
        password: 'Mat-khau-hop-dong-01',
        acceptTerms: true,
        termsVersion: '1',
      });
    expect(signup.status).toBe(201);
    expect(signup.body.emailVerified).toBe(false);
    record('POST', '/auth/signup', signup.status, signup.body);

    // Dang ky trung ten: 409.
    const dupSignup = await request(app)
      .post('/api/v1/auth/signup')
      .send({
        login: 'moi-hop-dong',
        email: 'khac-hop-dong@example.test',
        password: 'Mat-khau-hop-dong-02',
        acceptTerms: true,
        termsVersion: '1',
      });
    expect(dupSignup.status).toBe(409);
    record('POST', '/auth/signup', dupSignup.status, dupSignup.body);

    // Quen mat khau: luon 202 ke ca email khong ton tai.
    const forgot = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'khong-co@example.test' });
    expect(forgot.status).toBe(202);
    record('POST', '/auth/password/forgot', forgot.status, forgot.body);

    // Ma xac thuc rac: 400.
    const badVerify = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ token: 'a'.repeat(43) });
    expect(badVerify.status).toBe(400);
    record('POST', '/auth/email/verify', badVerify.status, badVerify.body);

    // ---- doc cong khai khong can dang nhap (P3-13) ----
    await createTestUser(pool, { login: 'chucong', password: 'mat-khau-123456' });
    const congLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chucong', password: 'mat-khau-123456' });
    const congCookie = String(congLogin.headers['set-cookie']);
    const congRepo = await request(app)
      .post('/api/v1/repos')
      .set('Cookie', congCookie)
      .send({ name: 'cong-khai', units: 'm', visibility: 'public' });
    expect(congRepo.status).toBe(201);
    const publicRepo = await request(app).get('/api/v1/repos/chucong/cong-khai');
    expect(publicRepo.status).toBe(200);
    record('GET', '/repos/{owner}/{repo}', publicRepo.status, publicRepo.body);

    const privateRepoAnon = await request(app).get('/api/v1/repos/chu/repo');
    expect(privateRepoAnon.status).toBe(404);
    record('GET', '/repos/{owner}/{repo}', privateRepoAnon.status, privateRepoAnon.body);

    const fetchAnon = await request(app).post('/api/v1/repos/chucong/cong-khai/git/fetch').send({ want: [], have: [] });
    expect(fetchAnon.status).toBe(200);
    record('POST', '/repos/{owner}/{repo}/git/fetch', fetchAnon.status, fetchAnon.body);

    // Xoa tai khoan: 202 (dung tai khoan rieng de khong anh huong fixture).
    await createTestUser(pool, { login: 'xoa-hop-dong', password: 'mat-khau-123456' });
    const deleterLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'xoa-hop-dong', password: 'mat-khau-123456' });
    const deleterCookie = String(deleterLogin.headers['set-cookie']);
    const deleted = await request(app)
      .delete('/api/v1/me')
      .set('Cookie', deleterCookie)
      .send({ password: 'mat-khau-123456' });
    expect(deleted.status).toBe(202);
    expect(deleted.body.deletedRepos).toBe(0);
    record('DELETE', '/me', deleted.status, deleted.body);

    const deleteAnon = await request(app).delete('/api/v1/me').send({ password: 'x' });
    expect(deleteAnon.status).toBe(401);
    record('DELETE', '/me', deleteAnon.status, deleteAnon.body);

    // ---- route OAuth (P3-12): provider la -> 404; phieu rac -> 400. ----
    const unknownProvider = await request(app).get('/api/v1/auth/oauth/unknown/start?redirect=/');
    expect(unknownProvider.status).toBe(404);
    record('GET', '/auth/oauth/{provider}/start', unknownProvider.status, unknownProvider.body);

    const badTicket = await request(app)
      .post('/api/v1/auth/oauth/complete')
      .send({ ticket: 'x'.repeat(32), login: 'khongco', acceptTerms: true, termsVersion: '1' });
    expect(badTicket.status).toBe(400);
    record('POST', '/auth/oauth/complete', badTicket.status, badTicket.body);

    // Kiem tra status code hop le (khong 5xx) va body hop le theo schema.
    const paths = (spec as { paths: Record<string, Record<string, { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> }>> }).paths;
    const errors: string[] = [];
    for (const entry of responses) {
      if (entry.status >= 500) {
        errors.push(`${entry.method} ${entry.path}: status ${entry.status}`);
        continue;
      }
      const pathSpec = paths[entry.path];
      if (pathSpec === undefined) {
        errors.push(`khong tim thay path ${entry.path} trong openapi`);
        continue;
      }
      const methodSpec = pathSpec[entry.method.toLowerCase()] as
        | { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> }
        | undefined;
      if (methodSpec === undefined) {
        errors.push(`khong tim thay method ${entry.method} ${entry.path}`);
        continue;
      }
      const responseSpec = methodSpec.responses?.[String(entry.status)];
      if (responseSpec === undefined) {
        if (entry.status === 204) continue;
        errors.push(`${entry.method} ${entry.path} ${entry.status}: khong co response schema trong openapi`);
        continue;
      }
      const schema = responseSpec.content?.['application/json']?.schema;
      if (schema === undefined) continue;
      const ajv = new Ajv({ allErrors: true, strict: false });
      const normalized = normalizeSchema(schema);
      const validate = ajv.compile(normalized as object);
      const ok = validate(entry.body);
      if (!ok) {
        errors.push(`${entry.method} ${entry.path} ${entry.status}: ${ajv.errorsText(validate.errors)}`);
      }
    }

    expect(errors, errors.join('\n')).toEqual([]);
    expect(responses.length).toBe(39);
  });
});

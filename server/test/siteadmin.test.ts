import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createCommit, eventsOf, refLogOf } from './git.js';

describe('site admin push (P3-06, kich ban S19)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;

  beforeAll(() => {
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
    await createTestUser(pool, {
      login: 'siteadmin',
      password: 'mat-khau-123456',
      isSiteAdmin: true,
    });
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    await createRepo(pool, {
      ownerId: owner.id,
      ownerKind: 'user',
      name: 'repo',
      visibility: 'private',
      units: 'm',
      orgId: null,
    });
  });

  async function cookie(login: string): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: login, password: 'mat-khau-123456' });
    return String(response.headers['set-cookie']);
  }

  it('site admin push vao repo cua nguoi khac: duoc phep, co danh dau asSiteAdmin', async () => {
    const ownerCookie = await cookie('chu');
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    const base = await createCommit(app, ownerCookie, {
      authorId: owner.id,
      parents: [],
      message: 'base',
    });
    await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', ownerCookie)
      .send({ ref: 'refs/heads/main', old: null, new: base });

    // Site admin tao commit va push (khong co quyen Write tu nguon nao khac).
    const adminCookie = await cookie('siteadmin');
    const admin = await findUserByLogin(pool, 'siteadmin');
    if (admin === undefined) throw new Error('thieu user');
    const next = await createCommit(app, adminCookie, {
      authorId: admin.id,
      authorName: 'Site Admin',
      parents: [base],
      message: 'push tu site admin',
    });

    const response = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', adminCookie)
      .send({ ref: 'refs/heads/main', old: base, new: next });
    expect(response.status).toBe(200);

    const log = await refLogOf(pool, 'refs/heads/main');
    const last = log[log.length - 1];
    expect(last?.as_site_admin).toBe(true);

    const events = await eventsOf(pool);
    const pushes = events.filter((event) => event.type === 'push');
    const push = pushes[pushes.length - 1];
    expect((push?.data as { asSiteAdmin?: boolean } | undefined)?.asSiteAdmin).toBe(true);
  });

  it('chu repo push thi khong co danh dau asSiteAdmin', async () => {
    const ownerCookie = await cookie('chu');
    const owner = await findUserByLogin(pool, 'chu');
    if (owner === undefined) throw new Error('thieu user');
    const base = await createCommit(app, ownerCookie, {
      authorId: owner.id,
      parents: [],
      message: 'base',
    });
    await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', ownerCookie)
      .send({ ref: 'refs/heads/main', old: null, new: base });

    const log = await refLogOf(pool, 'refs/heads/main');
    expect(log[0]?.as_site_admin).toBe(false);
  });
});

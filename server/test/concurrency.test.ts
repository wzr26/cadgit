import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { createRepo } from '../src/repos/repository.js';
import { findUserByLogin } from '../src/accounts/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { createCommit, refLogOf } from './git.js';

describe('ref dong thoi (P3-06)', () => {
  let pool: Pool;
  let app: ReturnType<typeof createTestApp>;
  let authorId: number;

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
  });

  async function cookie(): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'chu', password: 'mat-khau-123456' });
    return String(response.headers['set-cookie']);
  }

  it('20/20 lan: hai cap nhat cung `old` -> dung mot thanh cong, con lai 409', async () => {
    for (let round = 1; round <= 20; round += 1) {
      const c = await cookie();
      const refName = `refs/heads/race-${round}`;

      const base = await createCommit(app, c, { authorId, parents: [], message: 'base' });
      await request(app)
        .post('/api/v1/repos/chu/repo/git/refs/update')
        .set('Cookie', c)
        .send({ ref: refName, old: null, new: base });

      const nextA = await createCommit(app, c, { authorId, parents: [base], message: 'A' });
      const nextB = await createCommit(app, c, { authorId, parents: [base], message: 'B' });

      const [responseA, responseB] = await Promise.all([
        request(app)
          .post('/api/v1/repos/chu/repo/git/refs/update')
          .set('Cookie', c)
          .send({ ref: refName, old: base, new: nextA }),
        request(app)
          .post('/api/v1/repos/chu/repo/git/refs/update')
          .set('Cookie', c)
          .send({ ref: refName, old: base, new: nextB }),
      ]);

      const statuses = [responseA.status, responseB.status].sort();
      expect(statuses, `vong ${round}`).toEqual([200, 409]);
      const failed = responseA.status === 409 ? responseA : responseB;
      expect(failed.body.error.code).toBe('non_fast_forward');
      expect(failed.body.error.details.current).toBeDefined();

      // Ref cuoi cung phai nhat quan.
      const refs = await request(app).get('/api/v1/repos/chu/repo/git/refs').set('Cookie', c);
      const current = refs.body.refs.find((ref: { name: string; commit: string }) => ref.name === refName)?.commit as string;
      expect([nextA, nextB]).toContain(current);

      // Ref_log khop voi ref cuoi cung.
      const log = await refLogOf(pool, refName);
      expect(log).toHaveLength(2);
      expect(log[1]?.new).toBe(current);
    }
  }, 120000);

  it('20/20 lan: tao cung mot nhanh -> dung mot thanh cong, con lai 409 ref_exists', async () => {
    for (let round = 1; round <= 20; round += 1) {
      const c = await cookie();
      const refName = `refs/heads/create-${round}`;
      const commit = await createCommit(app, c, { authorId, parents: [], message: 'c' });

      const [responseA, responseB] = await Promise.all([
        request(app)
          .post('/api/v1/repos/chu/repo/git/refs/update')
          .set('Cookie', c)
          .send({ ref: refName, old: null, new: commit }),
        request(app)
          .post('/api/v1/repos/chu/repo/git/refs/update')
          .set('Cookie', c)
          .send({ ref: refName, old: null, new: commit }),
      ]);

      const statuses = [responseA.status, responseB.status].sort();
      expect(statuses, `vong ${round}`).toEqual([200, 409]);
      const failed = responseA.status === 409 ? responseA : responseB;
      expect(failed.body.error.code).toBe('ref_exists');
    }
  }, 120000);

  it('S2: B cap nhat tu commit cha da bi A cap nhat truoc -> 409 kem details.current', async () => {
    const c = await cookie();
    const base = await createCommit(app, c, { authorId, parents: [], message: 'base' });
    await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', c)
      .send({ ref: 'refs/heads/main', old: null, new: base });

    const nextA = await createCommit(app, c, { authorId, parents: [base], message: 'A' });
    const nextB = await createCommit(app, c, { authorId, parents: [base], message: 'B' });

    // A push truoc.
    const pushA = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', c)
      .send({ ref: 'refs/heads/main', old: base, new: nextA });
    expect(pushA.status).toBe(200);

    // B van dung `old` cu -> 409, `details.current` = commit cua A.
    const pushB = await request(app)
      .post('/api/v1/repos/chu/repo/git/refs/update')
      .set('Cookie', c)
      .send({ ref: 'refs/heads/main', old: base, new: nextB });
    expect(pushB.status).toBe(409);
    expect(pushB.body.error.code).toBe('non_fast_forward');
    expect(pushB.body.error.details.current).toBe(nextA);
  });
});

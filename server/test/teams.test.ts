import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Pool } from 'pg';

import { resetRateLimit } from '../src/auth/rateLimit.js';
import { findOrg } from '../src/orgs/repository.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';

describe('team (P3-03)', () => {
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
  });

  async function loginAs(login: string, password = 'mat-khau-123456'): Promise<string> {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: login, password });
    return String(response.headers['set-cookie']);
  }

  async function setupOrg(): Promise<{ owner: string; member: string }> {
    await createTestUser(pool, { login: 'towner', password: 'mat-khau-123456' });
    await createTestUser(pool, { login: 'tmember', password: 'mat-khau-123456' });
    const ownerCookie = await loginAs('towner');
    await request(app).post('/api/v1/orgs').set('Cookie', ownerCookie).send({ login: 'tcty' });
    await request(app)
      .put('/api/v1/orgs/tcty/members/tmember')
      .set('Cookie', ownerCookie)
      .send({ role: 'member' });
    return { owner: ownerCookie, member: await loginAs('tmember') };
  }

  it('tao team: slug sinh tu ten', async () => {
    const { owner } = await setupOrg();
    const response = await request(app)
      .post('/api/v1/orgs/tcty/teams')
      .set('Cookie', owner)
      .send({ name: 'Đội Hình Ảnh' });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ slug: 'doi-hinh-anh', name: 'Đội Hình Ảnh', memberCount: 0 });
    expect(response.body).toHaveProperty('repoCount', 0);
  });

  it('slug trung trong to chuc: 409', async () => {
    const { owner } = await setupOrg();
    await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', owner).send({ name: 'Team A' });
    const again = await request(app)
      .post('/api/v1/orgs/tcty/teams')
      .set('Cookie', owner)
      .send({ name: 'Team A' });
    expect(again.status).toBe(409);
  });

  it('chi Owner duoc tao/sua/xoa team', async () => {
    const { owner, member } = await setupOrg();
    const forbidden = await request(app)
      .post('/api/v1/orgs/tcty/teams')
      .set('Cookie', member)
      .send({ name: 'Team B' });
    expect(forbidden.status).toBe(403);

    const created = await request(app)
      .post('/api/v1/orgs/tcty/teams')
      .set('Cookie', owner)
      .send({ name: 'Team B' });
    expect(created.status).toBe(201);

    const deleted = await request(app)
      .delete('/api/v1/orgs/tcty/teams/team-b')
      .set('Cookie', member);
    expect(deleted.status).toBe(403);
  });

  it('them nguoi vao team: nguoi chua la thanh vien to chuc ra 422', async () => {
    const { owner } = await setupOrg();
    await createTestUser(pool, { login: 'ngoai2', password: 'mat-khau-123456' });
    await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', owner).send({ name: 'Team C' });
    const response = await request(app)
      .put('/api/v1/orgs/tcty/teams/team-c/members/ngoai2')
      .set('Cookie', owner);
    expect(response.status).toBe(422);
  });

  it('them va xoa thanh vien team', async () => {
    const { owner } = await setupOrg();
    await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', owner).send({ name: 'Team D' });
    const added = await request(app)
      .put('/api/v1/orgs/tcty/teams/team-d/members/tmember')
      .set('Cookie', owner);
    expect(added.status).toBe(200);

    const members = await request(app)
      .get('/api/v1/orgs/tcty/teams/team-d/members')
      .set('Cookie', owner);
    expect(members.status).toBe(200);
    expect(members.body).toHaveLength(1);
    expect(members.body[0].login).toBe('tmember');

    const removed = await request(app)
      .delete('/api/v1/orgs/tcty/teams/team-d/members/tmember')
      .set('Cookie', owner);
    expect(removed.status).toBe(204);
  });

  it('bo nguoi khoi to chuc thi ke theo bo khoi team', async () => {
    const { owner } = await setupOrg();
    await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', owner).send({ name: 'Team E' });
    await request(app)
      .put('/api/v1/orgs/tcty/teams/team-e/members/tmember')
      .set('Cookie', owner);

    const removed = await request(app)
      .delete('/api/v1/orgs/tcty/members/tmember')
      .set('Cookie', owner);
    expect(removed.status).toBe(204);

    const members = await request(app)
      .get('/api/v1/orgs/tcty/teams/team-e/members')
      .set('Cookie', owner);
    expect(members.body).toHaveLength(0);
  });

  it('doi ten team giu nguyen slug', async () => {
    const { owner } = await setupOrg();
    await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', owner).send({ name: 'Team F' });
    const patched = await request(app)
      .patch('/api/v1/orgs/tcty/teams/team-f')
      .set('Cookie', owner)
      .send({ name: 'Tên Mới' });
    expect(patched.status).toBe(200);
    expect(patched.body).toMatchObject({ slug: 'team-f', name: 'Tên Mới' });
  });

  it('repoCount dem so repo team duoc cap quyen (danh sach va chi tiet) (P3-03a)', async () => {
    const { owner } = await setupOrg();
    const orgRow = await findOrg(pool, 'tcty');
    if (orgRow === undefined) throw new Error('thieu to chuc');
    await request(app).post('/api/v1/orgs/tcty/teams').set('Cookie', owner).send({ name: 'Team G' });
    for (const name of ['repo-g1', 'repo-g2']) {
      const repo = await createRepo(pool, {
        ownerId: orgRow.id,
        ownerKind: 'org',
        name,
        visibility: 'private',
        units: 'm',
        orgId: orgRow.id,
      });
      if (repo === undefined) throw new Error('khong tao duoc repo');
      const granted = await request(app)
        .put(`/api/v1/orgs/tcty/teams/team-g/repos/tcty/${name}`)
        .set('Cookie', owner)
        .send({ permission: 'read' });
      expect(granted.status).toBe(200);
    }

    const list = await request(app).get('/api/v1/orgs/tcty/teams').set('Cookie', owner);
    expect(list.status).toBe(200);
    expect(list.body.find((t: { slug: string }) => t.slug === 'team-g')).toMatchObject({ repoCount: 2 });

    const detail = await request(app).get('/api/v1/orgs/tcty/teams/team-g').set('Cookie', owner);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ repoCount: 2 });
  });

  it('team khong ton tai: 404; nguoi ngoai to chuc: 404', async () => {
    const { owner } = await setupOrg();
    await createTestUser(pool, { login: 'ngoai3', password: 'mat-khau-123456' });
    const outsiderCookie = await loginAs('ngoai3');

    const missing = await request(app).get('/api/v1/orgs/tcty/teams/khong-co').set('Cookie', owner);
    expect(missing.status).toBe(404);

    const hidden = await request(app).get('/api/v1/orgs/tcty/teams').set('Cookie', outsiderCookie);
    expect(hidden.status).toBe(404);
  });
});

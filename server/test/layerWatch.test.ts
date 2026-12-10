/**
 * P7-06: theo dõi layer và thông báo theo layer. DB thật (cadgit_test), không mock.
 *
 * Mọi bản vẽ là FIXTURE do test tự dựng (`impactFixtures.ts`).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';

import { findUserByLogin } from '../src/accounts/repository.js';
import { resetRateLimit } from '../src/auth/rateLimit.js';
import { layerStats } from '../src/notifications/layerFanout.js';
import { setCollaborator } from '../src/repos/collaborators.js';
import { createRepo } from '../src/repos/repository.js';

import { createTestApp, createTestUser, resetDb, testPool } from './helpers.js';
import { Drawing, line, oidOf, updateRefHttp } from './impactFixtures.js';

const API = '/api/v1/repos/chu/repo';
const PASSWORD = 'mat-khau-123456';
const KINDS = ['layer_watch', 'layer_foreign', 'impact_review'];

let pool: Pool;
let app: Express;
let ids: Record<string, number>;
let cookies: Record<string, string>;
let repoId: number;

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
  ids = {};
  cookies = {};
  for (const login of ['chu', 'an', 'binh', 'doc', 'la']) {
    await createTestUser(pool, { login, password: PASSWORD });
    const row = await findUserByLogin(pool, login);
    if (row === undefined) throw new Error('thieu user');
    ids[login] = row.id;
    const response = await request(app).post('/api/v1/auth/login').send({ username: login, password: PASSWORD });
    cookies[login] = String(response.headers['set-cookie']);
  }
  const repo = await createRepo(pool, {
    ownerId: ids.chu as number,
    ownerKind: 'user',
    name: 'repo',
    visibility: 'private',
    units: 'm',
    orgId: null,
  });
  if (repo === undefined) throw new Error('tao repo that bai');
  repoId = repo.id;
  await setCollaborator(pool, repoId, ids.an as number, 'write', true);
  await setCollaborator(pool, repoId, ids.binh as number, 'write', true);
  await setCollaborator(pool, repoId, ids.doc as number, 'read', true);
});

interface Note {
  readonly account_id: string;
  readonly kind: string;
  readonly actor_id: string | null;
  readonly data: Record<string, any>;
}

async function layerNotes(kinds: string[] = KINDS): Promise<Note[]> {
  const result = await pool.query<Note>(
    'SELECT account_id, kind, actor_id, data FROM notifications WHERE kind = ANY($1::text[]) ORDER BY id',
    [kinds],
  );
  return result.rows;
}

function notesOf(notes: Note[], login: string, kind?: string): Note[] {
  return notes.filter(
    (note) => Number(note.account_id) === ids[login] && (kind === undefined || note.kind === kind),
  );
}

async function watch(login: string, pattern: string): Promise<number> {
  const response = await request(app)
    .put(`${API}/layer-subscriptions/${encodeURIComponent(pattern)}`)
    .set('Cookie', cookies[login] as string);
  return response.status;
}

/** c1: tường (3 object) layer HIEN_TRANG_TUONG, cửa (2) THIET_KE_CUA, 1 object TU_DO; tạo `main`. */
async function baseRepo(): Promise<{ drawing: Drawing; c1: string }> {
  const drawing = new Drawing()
    .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0, 10, 0))
    .set(oidOf(2), 'HIEN_TRANG_TUONG', line(0, 20, 10, 20))
    .set(oidOf(3), 'HIEN_TRANG_TUONG', line(0, 40, 10, 40))
    .set(oidOf(4), 'THIET_KE_CUA', line(4, 0.5, 5, 0.5))
    .set(oidOf(5), 'THIET_KE_CUA', line(50, 50, 51, 50))
    .set(oidOf(6), 'TU_DO', line(90, 90, 91, 90));
  const c1 = await drawing.push(app, cookies.chu as string, ids.chu as number, [], 'c1 goc');
  expect(await updateRefHttp(app, cookies.chu as string, 'main', null, c1)).toBe(200);
  return { drawing, c1 };
}

describe('API theo doi layer', () => {
  it('dat, doc, liet ke, bo; chuan hoa mau; idempotent; chi cua minh', async () => {
    expect(await watch('binh', 'hien_trang_*')).toBe(200);
    expect(await watch('binh', 'HIEN_TRANG_*')).toBe(200);
    expect(await watch('binh', 'tu_do')).toBe(200);
    expect(await watch('an', 'THIET_KE')).toBe(200);

    const mine = await request(app).get(`${API}/layer-subscriptions`).set('Cookie', cookies.binh as string);
    expect(mine.status).toBe(200);
    expect(mine.body.map((row: { pattern: string }) => row.pattern)).toEqual(['HIEN_TRANG_*', 'TU_DO']);

    const one = await request(app)
      .get(`${API}/layer-subscriptions/${encodeURIComponent('hien_trang_*')}`)
      .set('Cookie', cookies.binh as string);
    expect(one.status).toBe(200);
    expect(one.body.pattern).toBe('HIEN_TRANG_*');
    const other = await request(app)
      .get(`${API}/layer-subscriptions/THIET_KE`)
      .set('Cookie', cookies.binh as string);
    expect(other.status).toBe(404);

    expect(await watch('binh', 'A*B')).toBe(422);
    expect(await watch('binh', '*A*')).toBe(422);

    const target = `${API}/layer-subscriptions/${encodeURIComponent('HIEN_TRANG_*')}`;
    expect((await request(app).delete(target).set('Cookie', cookies.binh as string)).status).toBe(204);
    expect((await request(app).delete(target).set('Cookie', cookies.binh as string)).status).toBe(204);
    const after = await request(app).get(`${API}/layer-subscriptions`).set('Cookie', cookies.binh as string);
    expect(after.body).toHaveLength(1);
  });

  it('can dang nhap va quyen Read: anonymous 401, nguoi la tren kho private 404', async () => {
    expect((await request(app).get(`${API}/layer-subscriptions`)).status).toBe(401);
    expect((await request(app).put(`${API}/layer-subscriptions/X`)).status).toBe(401);
    expect(await watch('la', 'X')).toBe(404);
    const list = await request(app).get(`${API}/layer-subscriptions`).set('Cookie', cookies.la as string);
    expect(list.status).toBe(404);
    expect((await request(app).delete(`${API}/layer-subscriptions/X`).set('Cookie', cookies.la as string)).status).toBe(404);
    // Chi Read cung theo doi duoc.
    expect(await watch('doc', 'X')).toBe(200);
  });
});

describe('thong bao theo doi layer (layer_watch)', () => {
  it('B theo doi HIEN_TRANG_*; A doi 3 object do va 1 object layer khac: B nhan dung mot thong bao, so dem dung', async () => {
    const { drawing, c1 } = await baseRepo();
    expect(await watch('binh', 'HIEN_TRANG_*')).toBe(200);

    const next = drawing
      .clone()
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1))
      .set(oidOf(2), 'HIEN_TRANG_TUONG', line(0, 21, 10, 21))
      .set(oidOf(3), 'HIEN_TRANG_TUONG', line(0, 41, 10, 41))
      .set(oidOf(6), 'TU_DO', line(90, 91, 91, 91));
    const c2 = await next.push(app, cookies.an as string, ids.an as number, [c1], 'c2 doi hien trang');
    expect(await updateRefHttp(app, cookies.an as string, 'main', c1, c2)).toBe(200);

    const notes = await layerNotes();
    const forBinh = notesOf(notes, 'binh');
    expect(forBinh).toHaveLength(1);
    const note = forBinh[0] as Note;
    expect(note.kind).toBe('layer_watch');
    expect(Number(note.actor_id)).toBe(ids.an);
    expect(note.data.from).toBe(c1);
    expect(note.data.to).toBe(c2);
    expect(note.data.totals).toEqual({ added: 0, modified: 3, removed: 0 });
    expect(note.data.layers).toEqual([{ layer: 'HIEN_TRANG_TUONG', added: 0, modified: 3, removed: 0 }]);
    // Khong ai khac theo doi: khong co thong bao layer cho nguoi khac.
    expect(notes).toHaveLength(1);
  });

  it('push 5 commit mot lan van la mot thong bao; object sua hai lan chi tinh mot, them roi xoa thi khong tinh', async () => {
    const { drawing, c1 } = await baseRepo();
    expect(await watch('binh', 'HIEN_TRANG_*')).toBe(200);

    let state = drawing.clone();
    let parent = c1;
    const steps: Array<(d: Drawing) => Drawing> = [
      (d) => d.set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1)),
      (d) => d.set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 2, 10, 2)).set(oidOf(7), 'HIEN_TRANG_TUONG', line(0, 60, 1, 60)),
      (d) => d.set(oidOf(8), 'HIEN_TRANG_NHA', line(0, 70, 1, 70)).set(oidOf(2), 'HIEN_TRANG_TUONG', line(0, 22, 10, 22)),
      (d) => d.remove(oidOf(7)).remove(oidOf(3)),
      (d) => d.set(oidOf(6), 'TU_DO', line(90, 95, 91, 95)),
    ];
    for (const [index, step] of steps.entries()) {
      state = step(state.clone());
      parent = await state.push(app, cookies.an as string, ids.an as number, [parent], `c${index + 2}`);
    }
    expect(await updateRefHttp(app, cookies.an as string, 'main', c1, parent)).toBe(200);

    const forBinh = notesOf(await layerNotes(), 'binh');
    expect(forBinh).toHaveLength(1);
    const data = (forBinh[0] as Note).data;
    expect(data.commitCount).toBe(5);
    // TUONG: oid1 va oid2 sua (oid1 hai lan = mot), oid3 xoa, oid7 them roi xoa = khong tinh. NHA: oid8 them.
    expect(data.layers).toEqual([
      { layer: 'HIEN_TRANG_NHA', added: 1, modified: 0, removed: 0 },
      { layer: 'HIEN_TRANG_TUONG', added: 0, modified: 2, removed: 1 },
    ]);
    expect(data.totals).toEqual({ added: 1, modified: 2, removed: 1 });
  });

  it('khong bao cho nguoi gay ra, khong bao cho nguoi mat quyen Read, khong bao khi layer khong khop', async () => {
    const { drawing, c1 } = await baseRepo();
    expect(await watch('an', 'HIEN_TRANG_*')).toBe(200); // chinh nguoi push
    expect(await watch('binh', 'HIEN_TRANG_*')).toBe(200); // se mat quyen
    expect(await watch('doc', 'HIEN_TRANG_*')).toBe(200); // chi Read: van nhan
    expect(await watch('chu', 'THIET_KE_*')).toBe(200); // layer khong doi
    await pool.query('DELETE FROM repo_collaborators WHERE repo_id = $1 AND user_id = $2', [repoId, ids.binh]);

    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1));
    const c2 = await next.push(app, cookies.an as string, ids.an as number, [c1], 'c2');
    expect(await updateRefHttp(app, cookies.an as string, 'main', c1, c2)).toBe(200);

    const notes = await layerNotes();
    expect(notesOf(notes, 'an')).toHaveLength(0);
    expect(notesOf(notes, 'binh')).toHaveLength(0);
    expect(notesOf(notes, 'chu')).toHaveLength(0);
    expect(notesOf(notes, 'doc', 'layer_watch')).toHaveLength(1);
  });

  it('nhanh khac nhanh mac dinh va lan tao nhanh mac dinh dau tien khong sinh thong bao', async () => {
    expect(await watch('binh', '*')).toBe(200);
    const { drawing, c1 } = await baseRepo();
    expect(await layerNotes()).toHaveLength(0);

    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1));
    const c2 = await next.push(app, cookies.an as string, ids.an as number, [c1], 'c2');
    expect(await updateRefHttp(app, cookies.an as string, 'tinh-nang', null, c2)).toBe(200);
    expect(await layerNotes()).toHaveLength(0);
  });
});

describe('thong bao cho chu layer (layer_foreign)', () => {
  it('A sua layer cua B: B nhan "da sua layer cua doi ban"; A khong tu nhan', async () => {
    const { drawing, c1 } = await baseRepo();
    const owner = await request(app)
      .put(`${API}/layer-owners/${encodeURIComponent('THIET_KE_*')}`)
      .set('Cookie', cookies.chu as string)
      .send({ owners: [{ kind: 'user', login: 'binh' }] });
    expect(owner.status).toBe(200);

    const next = drawing
      .clone()
      .set(oidOf(5), 'THIET_KE_CUA', line(50, 51, 51, 51))
      .set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 1, 10, 1));
    const c2 = await next.push(app, cookies.an as string, ids.an as number, [c1], 'c2');
    expect(await updateRefHttp(app, cookies.an as string, 'main', c1, c2)).toBe(200);

    const notes = await layerNotes(['layer_foreign']);
    expect(notes).toHaveLength(1);
    const note = notes[0] as Note;
    expect(Number(note.account_id)).toBe(ids.binh);
    expect(Number(note.actor_id)).toBe(ids.an);
    expect(note.data.layers).toEqual([{ layer: 'THIET_KE_CUA', editors: ['Chu'] }]);
    expect(note.data.from).toBe(c1);
    expect(note.data.to).toBe(c2);
  });

  it('chu layer tu day len khong tu nhan; push nhieu commit sua cung layer van mot thong bao', async () => {
    const { drawing, c1 } = await baseRepo();
    await request(app)
      .put(`${API}/layer-owners/${encodeURIComponent('THIET_KE_*')}`)
      .set('Cookie', cookies.chu as string)
      .send({ owners: [{ kind: 'user', login: 'binh' }, { kind: 'user', login: 'doc' }] });

    // binh (chu) sua layer cua minh: khong co co nen khong co thong bao.
    const own = drawing.clone().set(oidOf(5), 'THIET_KE_CUA', line(50, 51, 51, 51));
    const c2 = await own.push(app, cookies.binh as string, ids.binh as number, [c1], 'c2 cua binh');
    expect(await updateRefHttp(app, cookies.binh as string, 'main', c1, c2)).toBe(200);
    expect(await layerNotes(['layer_foreign'])).toHaveLength(0);

    // an sua hai lan trong hai commit, mot lan push: binh va doc moi nguoi mot thong bao.
    const s3 = own.clone().set(oidOf(5), 'THIET_KE_CUA', line(50, 52, 51, 52));
    const c3 = await s3.push(app, cookies.an as string, ids.an as number, [c2], 'c3');
    const s4 = s3.clone().set(oidOf(4), 'THIET_KE_CUA', line(4, 1, 5, 1));
    const c4 = await s4.push(app, cookies.an as string, ids.an as number, [c3], 'c4');
    expect(await updateRefHttp(app, cookies.an as string, 'main', c2, c4)).toBe(200);

    const notes = await layerNotes(['layer_foreign']);
    expect(notes.map((note) => Number(note.account_id)).sort()).toEqual([ids.binh, ids.doc].sort());
  });
});

describe('thong bao cho nguoi theo doi layer phu thuoc (impact_review)', () => {
  it('doi tuong tuong gan cua thi nguoi theo doi THIET_KE_* nhan "1 object can xem lai"', async () => {
    const { drawing, c1 } = await baseRepo();
    const rule = await request(app)
      .post(`${API}/impact-rules`)
      .set('Cookie', cookies.chu as string)
      .send({ sourcePattern: 'HIEN_TRANG_*', targetPattern: 'THIET_KE_*', distance: 2 });
    expect(rule.status).toBe(201);
    expect(await watch('binh', 'THIET_KE_*')).toBe(200);
    expect(await watch('doc', 'TU_DO')).toBe(200);

    const next = drawing.clone().set(oidOf(1), 'HIEN_TRANG_TUONG', line(0, 0.3, 10, 0.3));
    const c2 = await next.push(app, cookies.an as string, ids.an as number, [c1], 'c2 doi tuong');
    expect(await updateRefHttp(app, cookies.an as string, 'main', c1, c2)).toBe(200);

    const notes = await layerNotes();
    const forBinh = notesOf(notes, 'binh');
    expect(forBinh).toHaveLength(1);
    expect((forBinh[0] as Note).kind).toBe('impact_review');
    expect((forBinh[0] as Note).data.count).toBe(1);
    expect((forBinh[0] as Note).data.layers).toEqual([{ layer: 'THIET_KE_CUA', count: 1 }]);
    expect(notesOf(notes, 'doc')).toHaveLength(0);
    expect(notesOf(notes, 'an')).toHaveLength(0);
  });
});

describe('layerStats (don vi)', () => {
  it('move tinh la sua o ca hai layer', () => {
    const stats = layerStats([
      { oid: 'a', change: 'move', oldLayer: 'X', newLayer: 'Y', oldBlob: 'h', newBlob: 'h' },
      { oid: 'b', change: 'add', oldLayer: null, newLayer: 'Y', oldBlob: null, newBlob: 'h' },
    ]);
    expect(stats.get('X')).toEqual({ added: 0, modified: 1, removed: 0 });
    expect(stats.get('Y')).toEqual({ added: 1, modified: 1, removed: 0 });
  });
});

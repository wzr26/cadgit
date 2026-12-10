import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';

import { createUser } from '../src/accounts/repository.js';
import { hashPassword } from '../src/auth/password.js';
import { createOrg } from '../src/orgs/repository.js';
import { createTeam } from '../src/orgs/teams.js';
import { effectivePermission } from '../src/permissions/effective.js';
import { setCollaborator, setTeamAccess } from '../src/repos/collaborators.js';
import { createRepo } from '../src/repos/repository.js';

import { resetDb, testPool } from './helpers.js';

/**
 * Ma trận quyền — `docs/plan/plan.md` §6.14.
 *
 * Mỗi hàng là một tổ hợp nguồn; kết quả mong đợi viết tay.
 */
interface MatrixRow {
  readonly name: string;
  readonly actor: 'owner' | 'orgOwner' | 'siteAdmin' | 'member' | 'teamOnly' | 'collaborator' | 'stranger' | 'nobody';
  readonly repo: 'personal' | 'org';
  readonly visibility: 'private' | 'public';
  readonly orgDefault?: 'none' | 'read' | 'write' | 'admin';
  readonly teamPermission?: 'read' | 'triage' | 'write' | 'maintain' | 'admin';
  readonly collaboratorPermission?: 'read' | 'triage' | 'write' | 'maintain' | 'admin';
  readonly expected: 'none' | 'read' | 'triage' | 'write' | 'maintain' | 'admin';
  readonly expectedSource?: string;
}

describe('ma tran quyen (P3-04)', () => {
  let pool: Pool;

  beforeAll(() => {
    pool = testPool();
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await resetDb(pool);
  });

  it('ma tran >= 40 hang', () => {    expect(buildMatrix().length).toBeGreaterThanOrEqual(40);
  });

  it('moi hang cua ma tran dung ket qua', async () => {
    const rows = buildMatrix();
    // Tao bo nguoi dung MOT LAN cho ca ma tran (scrypt lao, tao lai 7 lan moi
    // hang se qua cham).
    const ownerId = await makeUserIn(pool, 'owner', false);
    const orgOwnerId = await makeUserIn(pool, 'orgowner', false);
    const siteAdminId = await makeUserIn(pool, 'siteadmin', true);
    const memberId = await makeUserIn(pool, 'member', false);
    const teamOnlyId = await makeUserIn(pool, 'teamonly', false);
    const collaboratorId = await makeUserIn(pool, 'collab', false);
    const strangerId = await makeUserIn(pool, 'stranger', false);

    for (const row of rows) {
      const result = await runRow(pool, row, {
        ownerId,
        orgOwnerId,
        siteAdminId,
        memberId,
        teamOnlyId,
        collaboratorId,
        strangerId,
      });
      expect(result.permission, `${row.name}: quyen`).toBe(row.expected === 'none' ? null : row.expected);
      if (row.expectedSource !== undefined) {
        expect(result.sources, `${row.name}: nguon`).toContain(row.expectedSource);
      }
    }
  });
});

/** Tạo dữ liệu cho một hàng rồi tính quyền. */
async function makeUserIn(pool: Pool, login: string, isSiteAdmin: boolean): Promise<number> {
  const created = await createUser(pool, {
    login,
    passwordHash: hashPassword('mat-khau-123456'),
    isSiteAdmin,
  });
  if (created === undefined) throw new Error(`khong tao duoc ${login}`);
  return created.id;
}

/** Các id người dùng dùng chung cho cả ma trận. */
interface Actors {
  readonly ownerId: number;
  readonly orgOwnerId: number;
  readonly siteAdminId: number;
  readonly memberId: number;
  readonly teamOnlyId: number;
  readonly collaboratorId: number;
  readonly strangerId: number;
}

async function runRow(
  pool: Pool,
  row: MatrixRow,
  actors: Actors,
): Promise<{ permission: string | null; sources: string[] }> {
  // Moi hang la mot bo du lieu moi: xoa repo/to chuc/team, giu nguoi dung.
  await pool.query('DELETE FROM repos');
  await pool.query('DELETE FROM organizations');
  await pool.query("DELETE FROM accounts WHERE kind = 'org'");

  const { ownerId, orgOwnerId, siteAdminId, memberId, teamOnlyId, collaboratorId, strangerId } = actors;

  const org = await createOrg(pool, {
    login: 'org1',
    defaultRepoPermission: row.orgDefault ?? 'read',
    ownerId: orgOwnerId,
  });
  if (org === undefined) throw new Error('khong tao duoc to chuc');

  for (const userId of [memberId, teamOnlyId]) {
    await pool.query('INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3)', [
      org.id,
      userId,
      'member',
    ]);
  }

  const team = await createTeam(pool, { orgId: org.id, slug: 'team1', name: 'Team 1' });
  if (team === undefined) throw new Error('khong tao duoc team');
  if (row.teamPermission !== undefined) {
    await pool.query('INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)', [
      team.id,
      teamOnlyId,
    ]);
  }

  const repo = await createRepo(pool, {
    ownerId: row.repo === 'org' ? org.id : ownerId,
    ownerKind: row.repo === 'org' ? 'org' : 'user',
    name: 'repo1',
    visibility: row.visibility,
    units: 'm',
    orgId: row.repo === 'org' ? org.id : null,
  });
  if (repo === undefined) throw new Error('khong tao duoc repo');

  if (row.teamPermission !== undefined) {
    await setTeamAccess(pool, repo.id, team.id, row.teamPermission);
  }
  if (row.collaboratorPermission !== undefined) {
    await setCollaborator(pool, repo.id, collaboratorId, row.collaboratorPermission, true);
  }

  const actorId =
    row.actor === 'owner'
      ? ownerId
      : row.actor === 'orgOwner'
        ? orgOwnerId
        : row.actor === 'siteAdmin'
          ? siteAdminId
          : row.actor === 'member'
            ? memberId
            : row.actor === 'teamOnly'
              ? teamOnlyId
              : row.actor === 'collaborator'
                ? collaboratorId
                : row.actor === 'stranger'
                  ? strangerId
                  : null;

  return effectivePermission(pool, actorId, repo.id, actorId === siteAdminId);
}

/** Ma tran: 6 nguon x nhieu to hop. */
function buildMatrix(): MatrixRow[] {
  const rows: MatrixRow[] = [];

  // 1. Chu repo.
  rows.push({ name: 'chu repo private', actor: 'owner', repo: 'personal', visibility: 'private', expected: 'admin' });
  rows.push({ name: 'chu repo public', actor: 'owner', repo: 'personal', visibility: 'public', expected: 'admin' });

  // 2. Owner to chuc / site admin.
  rows.push({ name: 'owner to chuc', actor: 'orgOwner', repo: 'org', visibility: 'private', expected: 'admin' });
  rows.push({
    name: 'site admin',
    actor: 'siteAdmin',
    repo: 'org',
    visibility: 'private',
    expected: 'admin',
    expectedSource: 'site-admin',
  });

  // 3. Member voi quyen mac dinh cua to chuc.
  rows.push({
    name: 'member, mac dinh none',
    actor: 'member',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'none',
    expected: 'none',
  });
  rows.push({
    name: 'member, mac dinh read',
    actor: 'member',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'read',
    expected: 'read',
  });
  rows.push({
    name: 'member, mac dinh write',
    actor: 'member',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    expected: 'write',
  });
  rows.push({
    name: 'member, mac dinh admin',
    actor: 'member',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'admin',
    expected: 'admin',
  });

  // 4. Team.
  for (const teamPermission of ['read', 'triage', 'write', 'maintain', 'admin'] as const) {
    rows.push({
      name: `team ${teamPermission}`,
      actor: 'teamOnly',
      repo: 'org',
      visibility: 'private',
      orgDefault: 'none',
      teamPermission,
      expected: teamPermission,
    });
  }

  // 5. Cong tac vien truc tiep.
  for (const permission of ['read', 'triage', 'write', 'maintain', 'admin'] as const) {
    rows.push({
      name: `collaborator ${permission}`,
      actor: 'collaborator',
      repo: 'personal',
      visibility: 'private',
      collaboratorPermission: permission,
      expected: permission,
    });
  }

  // 6b. Repo org: nguoi chua dang nhap (cot "Chua dang nhap" cua §6.14).
  rows.push({ name: 'public org: chua dang nhap co read', actor: 'nobody', repo: 'org', visibility: 'public', expected: 'read' });
  rows.push({ name: 'private org: chua dang nhap khong co gi', actor: 'nobody', repo: 'org', visibility: 'private', expected: 'none' });
  rows.push({ name: 'public ca nhan: chua dang nhap co read', actor: 'nobody', repo: 'personal', visibility: 'public', expected: 'read' });
  rows.push({ name: 'public, chu repo', actor: 'owner', repo: 'personal', visibility: 'public', expected: 'admin' });

  // private + nguoi ngoai.
  rows.push({ name: 'private, nguoi la', actor: 'stranger', repo: 'personal', visibility: 'private', expected: 'none' });
  rows.push({ name: 'private, chua dang nhap', actor: 'nobody', repo: 'personal', visibility: 'private', expected: 'none' });

  // To hop nhieu nguon: "muc cao nhat".
  rows.push({
    name: 'team write > mac dinh read',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'read',
    teamPermission: 'write',
    expected: 'write',
  });
  rows.push({
    name: 'team read < mac dinh write',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    teamPermission: 'read',
    expected: 'write',
  });
  rows.push({
    name: 'collaborator admin > mac dinh write',
    actor: 'collaborator',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    collaboratorPermission: 'admin',
    expected: 'admin',
  });
  rows.push({
    name: 'owner to chuc > team read',
    actor: 'orgOwner',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'read',
    teamPermission: 'read',
    expected: 'admin',
  });
  rows.push({
    name: 'public khong ghi de team write',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'public',
    orgDefault: 'none',
    teamPermission: 'write',
    expected: 'write',
  });
  rows.push({
    name: 'public khong ghi de mac dinh none',
    actor: 'member',
    repo: 'org',
    visibility: 'public',
    orgDefault: 'none',
    expected: 'read',
  });
  rows.push({
    name: 'repo ca nhan khong lien quan toi to chuc',
    actor: 'member',
    repo: 'personal',
    visibility: 'private',
    orgDefault: 'admin',
    expected: 'none',
  });
  rows.push({
    name: 'site admin tren repo ca nhan',
    actor: 'siteAdmin',
    repo: 'personal',
    visibility: 'private',
    expected: 'admin',
    expectedSource: 'site-admin',
  });
  rows.push({
    name: 'team triage',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'none',
    teamPermission: 'triage',
    expected: 'triage',
  });
  rows.push({
    name: 'team maintain > mac dinh write',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    teamPermission: 'maintain',
    expected: 'maintain',
  });
  rows.push({
    name: 'collaborator maintain tren repo public',
    actor: 'collaborator',
    repo: 'personal',
    visibility: 'public',
    collaboratorPermission: 'maintain',
    expected: 'maintain',
  });
  rows.push({
    name: 'owner to chuc, mac dinh none',
    actor: 'orgOwner',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'none',
    expected: 'admin',
  });
  rows.push({
    name: 'owner to chuc, repo public',
    actor: 'orgOwner',
    repo: 'org',
    visibility: 'public',
    expected: 'admin',
  });
  rows.push({
    name: 'site admin, repo public',
    actor: 'siteAdmin',
    repo: 'personal',
    visibility: 'public',
    expected: 'admin',
    expectedSource: 'site-admin',
  });
  rows.push({
    name: 'team admin, mac dinh admin',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'admin',
    teamPermission: 'admin',
    expected: 'admin',
  });
  rows.push({
    name: 'team write, mac dinh write',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    teamPermission: 'write',
    expected: 'write',
  });
  rows.push({
    name: 'team read, mac dinh write',
    actor: 'teamOnly',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    teamPermission: 'read',
    expected: 'write',
  });
  rows.push({
    name: 'collaborator read, mac dinh write (nguoi ngoai to chuc)',
    actor: 'collaborator',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'write',
    collaboratorPermission: 'read',
    // Nguoi nay KHONG phai thanh vien to chuc nen quyen mac dinh khong ap dung.
    expected: 'read',
  });
  rows.push({
    name: 'collaborator admin, mac dinh none',
    actor: 'collaborator',
    repo: 'org',
    visibility: 'private',
    orgDefault: 'none',
    collaboratorPermission: 'admin',
    expected: 'admin',
  });
  rows.push({
    name: 'nguoi la, repo to chuc private',
    actor: 'stranger',
    repo: 'org',
    visibility: 'private',
    expected: 'none',
  });
  rows.push({
    name: 'nguoi la, repo to chuc public',
    actor: 'stranger',
    repo: 'org',
    visibility: 'public',
    expected: 'read',
  });
  rows.push({
    name: 'chua dang nhap, repo to chuc public',
    actor: 'nobody',
    repo: 'org',
    visibility: 'public',
    expected: 'read',
  });
  rows.push({
    name: 'chu repo, mac dinh none',
    actor: 'owner',
    repo: 'personal',
    visibility: 'private',
    orgDefault: 'none',
    expected: 'admin',
  });
  rows.push({
    name: 'member, mac dinh none, repo public',
    actor: 'member',
    repo: 'org',
    visibility: 'public',
    orgDefault: 'none',
    expected: 'read',
  });

  return rows;
}

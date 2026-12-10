/**
 * Xoá tài khoản và toàn bộ dữ liệu thuộc về nó (D31, P3-13).
 *
 * Chạy trong MỘT transaction: repo cá nhân (object, ref, event cascade theo),
 * rời mọi tổ chức/team, thu hồi phiên và token, xóa email token và liên kết
 * OAuth (CASCADE), rồi biến tài khoản thành bia mộ (`deleted-<id>`) để commit
 * cũ vẫn trỏ được tác giả. Nếu lỗi giữa chừng thì rollback, không để dở dang.
 */

import type { Pool } from 'pg';

import { deleteRepo } from '../repos/repository.js';
import { findSoleOwnedOrgs, leaveAllOrgsAndTeams, revokeAllCredentials, tombstoneAccount } from './repository.js';
import { ApiError } from '../http/errors.js';

/**
 * Xoá tài khoản và dữ liệu của nó. Bia mộ giữ lại để commit cũ vẫn trỏ được.
 * Ném `sole_org_owner` nếu là Owner duy nhất của tổ chức nào.
 */
export async function deleteAccountCompletely(pool: Pool, accountId: number): Promise<{ deletedRepos: number }> {
  const soleOrgs = await findSoleOwnedOrgs(pool, accountId);
  if (soleOrgs.length > 0) {
    throw new ApiError(409, 'sole_org_owner', 'Bạn là Owner duy nhất của tổ chức, hãy chuyển quyền hoặc xóa tổ chức trước.', {
      orgs: soleOrgs,
    });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const owned = await client.query<{ id: string }>(
      `SELECT id FROM repos WHERE owner_kind = 'user' AND owner_id = $1`,
      [accountId],
    );
    for (const row of owned.rows) {
      await deleteRepo(client, Number(row.id));
    }
    await leaveAllOrgsAndTeams(client, accountId);
    await revokeAllCredentials(client, accountId);
    await tombstoneAccount(client, accountId);
    await client.query('COMMIT');
    return { deletedRepos: owned.rows.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Middleware `repoAccess(min)` — hàng rào bảo mật của mọi route repo.
 *
 * - Repo **private** mà người gọi không có quyền Read → **404** (không phải 403:
 *   không được tiết lộ repo tồn tại).
 * - Có quyền Read nhưng thiếu mức `min` → **403** kèm `details.required`.
 * - Chưa đăng nhập → **401**.
 *
 * Mọi route dưới `/repos/:owner/:repo` **phải** đi qua middleware này. Route
 * nào ngoại lệ thì phải có chú thích giải thích.
 */

import type { NextFunction, RequestHandler, Response } from 'express';
import type { Pool } from 'pg';

import type { AuthenticatedRequest } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import type { Georef } from '../read/georef.js';

import { effectivePermission, type PermissionSource } from './effective.js';
import { permissionRank, type Permission } from './levels.js';

/** Request có `repo` và `permission`. */
export interface RepoRequest extends AuthenticatedRequest {
  repo?: {
    readonly id: number;
    readonly owner: string;
    readonly name: string;
    readonly visibility: 'private' | 'public';
    readonly orgId: number | null;
    readonly defaultBranch: string;
    readonly georef: Georef | null;
  };
  permission?: Permission | null;
  /** Các nguồn trao quyền (đúng enum của `spec/openapi.yaml`). */
  sources?: PermissionSource[];
}

/** Thông tin repo tối thiểu mà middleware gắn vào request. */
export interface RepoRow {
  readonly id: number;
  readonly owner: string;
  readonly ownerKind: 'user' | 'org';
  readonly name: string;
  readonly visibility: 'private' | 'public';
  readonly orgId: number | null;
  readonly defaultBranch: string;
  readonly georef: Georef | null;
}

/** Tìm repo theo `owner/name` (không phân biệt hoa thường). */
export async function findRepoByFullName(
  pool: Pool,
  owner: string,
  name: string,
): Promise<RepoRow | undefined> {
  const result = await pool.query<{
    id: string;
    owner: string;
    owner_kind: 'user' | 'org';
    name: string;
    visibility: 'private' | 'public';
    org_id: string | null;
    default_branch: string;
    georef: Georef | null;
  }>(
    `SELECT r.id, a.login::text AS owner, r.owner_kind, r.name::text AS name, r.visibility, r.org_id,
            r.default_branch, r.georef
     FROM repos r
     JOIN accounts a ON a.id = r.owner_id
     WHERE a.login = $1 AND r.name = $2`,
    [owner, name],
  );
  const row = result.rows[0];
  if (row === undefined) return undefined;
  return {
    id: Number(row.id),
    owner: row.owner,
    ownerKind: row.owner_kind,
    name: row.name,
    visibility: row.visibility,
    orgId: row.org_id === null ? null : Number(row.org_id),
    defaultBranch: row.default_branch,
    georef: row.georef,
  };
}

/**
 * Dấu đánh dấu middleware `repoAccess` — dùng để test tự động khẳng định mọi
 * route dưới `/repos/:owner/:repo` đều đi qua hàng rào này.
 */
export const REPO_ACCESS_MARKER = Symbol('repoAccess');

/**
 * Middleware bảo vệ route repo.
 *
 * @param min mức quyền tối thiểu cần có.
 */
export function repoAccess(pool: Pool, min: Permission): RequestHandler {
  const handler = async (req: RepoRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = req.user;
      const owner = String(req.params.owner ?? '');
      const name = String(req.params.repo ?? '');

      const repo = await findRepoByFullName(pool, owner, name);
      if (repo === undefined) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }

      const effective = await effectivePermission(
        pool,
        user?.accountId ?? null,
        repo.id,
        user?.isSiteAdmin ?? false,
      );

      // Khong co quyen Read: repo private -> 404, repo public -> Read (da xu ly o
      // effectivePermission).
      if (effective.permission === null) {
        throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      }

      // An danh chi duoc doc: thao tac ghi luon 401, khong phai 403.
      // Repo private da 404 o tren nen khong lo ton tai.
      if (user === undefined && min !== 'read') {
        throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
      }

      if (permissionRank(effective.permission) < permissionRank(min)) {
        throw new ApiError(403, 'forbidden', 'Không đủ quyền cho thao tác này.', { required: min });
      }

      req.repo = {
        id: repo.id,
        owner: repo.owner,
        name: repo.name,
        visibility: repo.visibility,
        orgId: repo.orgId,
        defaultBranch: repo.defaultBranch,
        georef: repo.georef,
      };
      req.permission = effective.permission;
      req.sources = effective.sources;
      next();
    } catch (error) {
      next(error);
    }
  };
  (handler as RequestHandler & { [REPO_ACCESS_MARKER]?: boolean })[REPO_ACCESS_MARKER] = true;
  return handler;
}

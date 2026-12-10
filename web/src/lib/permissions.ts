/**
 * Mức quyền repo kiểu GitHub (thấp lên cao): Read < Triage < Write <
 * Maintain < Admin. Nhãn + giải thích ngắn tiếng Việt cho giao diện; giữ
 * nguyên thuật ngữ Git ở tên mức.
 */
export const PERMISSION_ORDER = ['read', 'triage', 'write', 'maintain', 'admin'] as const;

export type RepoPermission = (typeof PERMISSION_ORDER)[number];

export const PERMISSION_INFO: Record<RepoPermission, {label: string; description: string}> = {
  read: {label: 'Read', description: 'Xem, clone, pull.'},
  triage: {label: 'Triage', description: 'Quản lý pull request của người khác.'},
  write: {label: 'Write', description: 'Đẩy commit, tạo nhánh.'},
  maintain: {label: 'Maintain', description: 'Quản lý cộng tác viên, đổi nhánh mặc định.'},
  admin: {label: 'Admin', description: 'Toàn quyền với kho bản vẽ.'},
};

export type BasePermission = 'none' | 'read' | 'write' | 'admin';

export const BASE_PERMISSION_INFO: Record<BasePermission, {label: string; description: string}> = {
  none: {label: 'Không có', description: 'Thành viên mới chưa thấy gì.'},
  read: {label: 'Read', description: 'Xem mọi kho bản vẽ của tổ chức.'},
  write: {label: 'Write', description: 'Đẩy commit mọi kho bản vẽ của tổ chức.'},
  admin: {label: 'Admin', description: 'Toàn quyền mọi kho bản vẽ của tổ chức.'},
};

export type OrgRole = 'owner' | 'member';

export const ORG_ROLE_INFO: Record<OrgRole, {label: string; description: string}> = {
  owner: {label: 'Owner', description: 'Toàn quyền tổ chức.'},
  member: {label: 'Member', description: 'Thành viên thường.'},
};

/** `have` có đạt ít nhất `need` không (không biết thì false). */
export function hasPermissionAtLeast(have: string | null | undefined, need: RepoPermission): boolean {
  if (have === null || have === undefined) return false;
  const haveIndex = (PERMISSION_ORDER as readonly string[]).indexOf(have.toLowerCase());
  const needIndex = (PERMISSION_ORDER as readonly string[]).indexOf(need);
  if (haveIndex < 0 || needIndex < 0) return false;
  return haveIndex >= needIndex;
}

/** Vai trò tổ chức có phải Owner không. */
export function isOrgOwner(role: string | null | undefined): boolean {
  return role === 'owner';
}

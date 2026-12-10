/**
 * Mức quyền — `docs/plan/plan.md` §6.14.
 *
 * Thứ tự tăng dần: `read < triage < write < maintain < admin`.
 */

/** Quyền trên repo. */
export type Permission = 'read' | 'triage' | 'write' | 'maintain' | 'admin';

/** Quyền mặc định của tổ chức với repo mới (không phải đủ 5 mức). */
export type BasePermission = 'none' | 'read' | 'write' | 'admin';

/** Các mức quyền theo thứ tự tăng dần. */
export const PERMISSIONS: readonly Permission[] = ['read', 'triage', 'write', 'maintain', 'admin'];

/** Thứ hạng của một mức quyền; `-1` nghĩa là không có quyền. */
export function permissionRank(permission: Permission | null): number {
  if (permission === null) return -1;
  const index = PERMISSIONS.indexOf(permission);
  return index;
}

/** Mức cao hơn trong hai mức. */
export function highestPermission(
  a: Permission | null,
  b: Permission | null,
): Permission | null {
  if (a === null) return b;
  if (b === null) return a;
  return permissionRank(a) >= permissionRank(b) ? a : b;
}

/** Quyền mặc định của tổ chức có phải là một mức quyền hợp lệ không. */
export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Kiểm tra chuỗi là quyền mặc định hợp lệ. */
export function isBasePermission(value: string): value is BasePermission {
  return value === 'none' || value === 'read' || value === 'write' || value === 'admin';
}

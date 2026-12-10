/**
 * Quy tắc bảo vệ nhánh phía giao diện (P7-03). Chỉ để HIỂN THỊ và khóa nút;
 * server là hàng rào thật (server/src/protection/rules.ts). Hai bản phải giữ cùng logic.
 */

export interface BranchRule {
  pattern: string;
  requirePullRequest: boolean;
  requiredApprovals: number;
}

/** Mẫu `prefix*` khớp mọi nhánh có tiền tố; tên đầy đủ khớp đúng một nhánh. */
export function patternMatches(pattern: string, branch: string): boolean {
  if (pattern.endsWith('*')) return branch.startsWith(pattern.slice(0, -1));
  return pattern === branch;
}

/** Quy tắc cụ thể nhất khớp với nhánh: tên đầy đủ, rồi mẫu có tiền tố dài hơn. */
export function ruleFor(rules: readonly BranchRule[], branch: string): BranchRule | undefined {
  // Điểm: tên đầy đủ = vô cực; mẫu `prefix*` = độ dài tiền tố (giống server).
  const score = (pattern: string): number =>
    pattern.endsWith('*') ? pattern.length - 1 : Number.MAX_SAFE_INTEGER;
  let best: BranchRule | undefined;
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, branch)) continue;
    if (best === undefined || score(rule.pattern) > score(best.pattern)) best = rule;
  }
  return best;
}

/** Thông điệp tiếng Việt về quy tắc, hoặc `null` nếu nhánh không được bảo vệ. */
export function protectionNote(rule: BranchRule | undefined): string | null {
  if (rule === undefined) return null;
  if (rule.requirePullRequest) return 'Được bảo vệ: chỉ merge pull request mới cập nhật được';
  if (rule.requiredApprovals > 0) return 'Được bảo vệ: cần duyệt trước khi merge';
  return null;
}

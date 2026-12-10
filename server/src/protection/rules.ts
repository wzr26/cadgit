/**
 * Khớp quy tắc bảo vệ nhánh (P7-03). Hàm thuần, không đụng DB.
 *
 * Mẫu là tên nhánh đầy đủ (`main`) hoặc tiền tố kết thúc bằng đúng một `*`
 * (`release/*`, `*`). Khi nhiều quy tắc cùng khớp, quy tắc cụ thể hơn thắng:
 * tên đầy đủ > mẫu có tiền tố dài hơn.
 */

/** Một quy tắc bảo vệ. */
export interface ProtectionRule {
  readonly pattern: string;
  readonly requirePullRequest: boolean;
  readonly requiredApprovals: number;
}

/** Tên nhánh (không có `refs/heads/`) hợp lệ, theo spec/protocol.md §1. */
const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,98}[A-Za-z0-9_]$/;

/** Tiền tố của mẫu `prefix*`: rỗng hoặc gồm ký tự hợp lệ của tên nhánh. */
const PREFIX = /^(?:[A-Za-z0-9][A-Za-z0-9._/-]{0,97})?$/;

/** Kiểm tra mẫu quy tắc: tên đầy đủ, hoặc tiền tố + `*` cuối. Trả về thông báo lỗi hoặc `null`. */
export function patternProblem(pattern: string): string | null {
  if (pattern.length === 0 || pattern.length > 100) return 'Mẫu nhánh phải dài từ 1 đến 100 ký tự.';
  if (pattern.includes('*')) {
    if (!pattern.endsWith('*') || pattern.indexOf('*') !== pattern.length - 1) {
      return 'Dấu * chỉ được đứng cuối mẫu, và chỉ một lần.';
    }
    const prefix = pattern.slice(0, -1);
    if (prefix.includes('..') || prefix.includes('//')) return 'Mẫu nhánh không hợp lệ.';
    if (!PREFIX.test(prefix)) return 'Mẫu nhánh chứa ký tự không hợp lệ.';
    return null;
  }
  if (pattern.includes('..') || pattern.includes('//') || pattern.endsWith('.lock')) {
    return 'Tên nhánh không hợp lệ.';
  }
  if (!BRANCH_NAME.test(pattern)) return 'Tên nhánh chứa ký tự không hợp lệ.';
  return null;
}

/** Mẫu có khớp tên nhánh không. */
export function patternMatches(pattern: string, branch: string): boolean {
  if (pattern.endsWith('*')) return branch.startsWith(pattern.slice(0, -1));
  return pattern === branch;
}

/** Điểm cụ thể: tên đầy đủ luôn hơn mọi mẫu; mẫu dài tiền tố hơn thì hơn. */
function specificity(pattern: string): number {
  return pattern.endsWith('*') ? pattern.length - 1 : Number.MAX_SAFE_INTEGER;
}

/** Quy tắc áp cho một nhánh, hoặc `undefined` nếu không có quy tắc nào khớp. */
export function ruleFor(rules: readonly ProtectionRule[], branch: string): ProtectionRule | undefined {
  let best: ProtectionRule | undefined;
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, branch)) continue;
    if (best === undefined || specificity(rule.pattern) > specificity(best.pattern)) best = rule;
  }
  return best;
}

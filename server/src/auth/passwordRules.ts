/**
 * Quy tắc mật khẩu khi đăng ký / đổi mật khẩu (D31, P3-11).
 *
 * - Dài 8–256 ký tự.
 * - Không trùng tên đăng nhập hay email (không phân biệt hoa thường).
 * - Không nằm trong ~1000 mật khẩu phổ biến (`common-passwords.txt`, nguồn
 *   SecLists, so sánh không phân biệt hoa thường).
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIN_LENGTH = 8;
const MAX_LENGTH = 256;

let commonPasswords: Set<string> | undefined;

/** Tải danh sách mật khẩu phổ biến (lười, đọc một lần). */
function loadCommonPasswords(): Set<string> {
  if (commonPasswords !== undefined) return commonPasswords;
  const dir = dirname(fileURLToPath(import.meta.url));
  const text = readFileSync(join(dir, 'common-passwords.txt'), 'utf8');
  commonPasswords = new Set(
    text
      .split('\n')
      .map((line) => line.trim().toLowerCase())
      .filter((line) => line.length > 0 && !line.startsWith('#')),
  );
  return commonPasswords;
}

/** Lý do mật khẩu không đạt (tiếng Việt, hiện cho người dùng). */
export type PasswordProblem = { path: string; message: string };

/** Kiểm tra mật khẩu, trả danh sách lỗi (rỗng là đạt). */
export function checkPassword(password: string, login: string, email: string): PasswordProblem[] {
  const problems: PasswordProblem[] = [];
  if (password.length < MIN_LENGTH) {
    problems.push({ path: 'password', message: `Mật khẩu phải có ít nhất ${MIN_LENGTH} ký tự.` });
  }
  if (password.length > MAX_LENGTH) {
    problems.push({ path: 'password', message: `Mật khẩu không quá ${MAX_LENGTH} ký tự.` });
  }
  const lowered = password.toLowerCase();
  if (login.length > 0 && lowered === login.toLowerCase()) {
    problems.push({ path: 'password', message: 'Mật khẩu không được trùng tên đăng nhập.' });
  }
  if (email.length > 0 && lowered === email.trim().toLowerCase()) {
    problems.push({ path: 'password', message: 'Mật khẩu không được trùng email.' });
  }
  if (loadCommonPasswords().has(lowered)) {
    problems.push({ path: 'password', message: 'Mật khẩu quá phổ biến, hãy chọn mật khẩu khác.' });
  }
  return problems;
}

/** Số mật khẩu phổ biến đã nạp (dùng cho test/kiểm chứng). */
export function commonPasswordCount(): number {
  return loadCommonPasswords().size;
}

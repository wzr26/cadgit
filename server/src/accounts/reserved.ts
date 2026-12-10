/**
 * Tên đăng nhập dành riêng — không cho tạo tài khoản trùng tên các route hay
 * trang của hệ thống.
 */

import { z } from 'zod';

/** Mẫu tên đăng nhập (`spec/openapi.yaml`, schema `Login`). */
export const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Schema zod của tên đăng nhập. */
export const loginSchema = z.string().regex(LOGIN_PATTERN, 'Tên đăng nhập không hợp lệ.');

/** Các tên dành riêng. */
export const RESERVED_LOGINS: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'login',
  'logout',
  'new',
  'orgs',
  'settings',
  'assets',
  'health',
  'static',
  'users',
  'repos',
  'me',
  'about',
  'explore',
  'search',
  'notifications',
]);

/** Tên đăng nhập có dành riêng không. */
export function isReservedLogin(login: string): boolean {
  return RESERVED_LOGINS.has(login.toLowerCase());
}

/** Kiểm tra tên đăng nhập: đúng mẫu và không dành riêng. */
export function isValidLogin(login: string): boolean {
  return LOGIN_PATTERN.test(login) && !isReservedLogin(login);
}

/** Chuẩn hóa tên đăng nhập: giữ cách viết gốc, so sánh thì không phân biệt hoa thường. */
export function normalizeLogin(login: string): string {
  return login.trim();
}

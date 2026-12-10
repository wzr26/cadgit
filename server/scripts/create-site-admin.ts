/**
 * Tạo site admin đầu tiên.
 *
 * Mật khẩu đọc từ biến môi trường `CADGIT_ADMIN_PASSWORD` hoặc từ stdin —
 * **không** nhận qua tham số dòng lệnh (để không lọt vào lịch sử shell).
 *
 * Chạy: `npm run create-site-admin -- --login <tên>`
 */

import { loadConfig, loadEnvFiles, ConfigError } from '../src/config.js';
import { createUser, findUserByLogin, markEmailVerified } from '../src/accounts/repository.js';
import { isValidLogin } from '../src/accounts/reserved.js';
import { hashPassword } from '../src/auth/password.js';
import { createPool } from '../src/db.js';

async function readPassword(): Promise<string> {
  const fromEnv = process.env.CADGIT_ADMIN_PASSWORD;
  if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv;

  if (process.stdin.isTTY === true) {
    process.stdout.write('Mat khau site admin: ');
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
    process.stdout.write('\n');
    return Buffer.concat(chunks).toString('utf8').trim();
  }

  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8').trim();
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  return process.argv[index + 1];
}

async function main(): Promise<void> {
  loadEnvFiles();

  const login = argValue('--login');
  if (login === undefined || login.length === 0) {
    console.error('Thieu tham so --login <ten>');
    process.exit(1);
  }
  if (!isValidLogin(login)) {
    console.error('Ten dang nhap khong hop le hoac danh rieng.');
    process.exit(1);
  }

  const password = await readPassword();
  if (password.length < 10) {
    console.error('Mat khau phai co it nhat 10 ky tu.');
    process.exit(1);
  }

  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  const pool = createPool(config);
  try {
    const existing = await findUserByLogin(pool, login);
    if (existing !== undefined) {
      console.error(`Tai khoan "${login}" da ton tai.`);
      process.exit(1);
    }
    const created = await createUser(pool, {
      login,
      passwordHash: hashPassword(password),
      isSiteAdmin: true,
    });
    if (created === undefined) {
      console.error(`Khong tao duoc tai khoan "${login}".`);
      process.exit(1);
    }
    // Site admin đầu tiên phải dùng được ngay (tạo repo, push) trên máy chủ
    // mới chưa có mail: đánh dấu đã xác thực như chú thích ở `verified.ts`.
    await markEmailVerified(pool, created.id);
    console.log(`Da tao site admin "${login}" (id ${created.id}).`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

/**
 * Cấu hình server — đọc biến môi trường, **không có secret mặc định**.
 *
 * `DB_PASSWORD` và `SESSION_SECRET` là bắt buộc. Thiếu hoặc sai thì báo rõ
 * **tên biến** nhưng không in giá trị.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

/** Cấu hình đã kiểm tra. */
export interface Config {
  readonly port: number;
  readonly nodeEnv: string;
  readonly db: {
    readonly host: string;
    readonly port: number;
    readonly user: string;
    readonly password: string;
    readonly name: string;
  };
  readonly sessionSecret: string;
  readonly corsOrigin: string;
  /** Giới hạn yêu cầu/phút/IP cho ẩn danh (mặc định 120). */
  readonly anonRateLimitPerMinute: number;
  /** Hạn mức repo cho tài khoản mới (mặc định 20; site admin miễn). */
  readonly newAccountRepoLimit: number;
  /** Đăng ký công khai: `open` (mặc định) hoặc `closed` (chỉ site admin tạo). */
  readonly signupMode: 'open' | 'closed';
  /** Phiên bản điều khoản đang hiệu lực (so với `acceptTerms`). */
  readonly termsVersion: string;
  readonly smtp: {
    readonly host: string;
    readonly port: number;
    readonly secure: boolean;
    readonly user: string;
    readonly password: string;
  };
  readonly mailFrom: string;
  readonly publicUrl: string;
}

/** Lỗi cấu hình: nêu tên biến, không nêu giá trị. */
export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Cấu hình môi trường không hợp lệ: ${problems.join('; ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3400),
  NODE_ENV: z.string().default('development'),
  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(5437),
  DB_USER: z.string().min(1).default('cadgit'),
  DB_PASSWORD: z.string().min(1, 'không được rỗng'),
  DB_NAME: z.string().min(1).default('cadgit'),
  // PaaS (D30, P9-01): mot bien DATABASE_URL thay cho ca bo DB_*.
  // Khi co thi thang, ke ca DB_PASSWORD rieng le (van bat buoc theo schema).
  DATABASE_URL: z.string().min(1).optional(),
  SESSION_SECRET: z.string().min(32, 'phải có ít nhất 32 ký tự'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5180'),
  ANON_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).default(120),
  NEW_ACCOUNT_REPO_LIMIT: z.coerce.number().int().min(0).default(20),
  SIGNUP_MODE: z.enum(['open', 'closed']).default('open'),
  TERMS_VERSION: z.string().min(1).default('1'),
  SMTP_HOST: z.string().min(1).default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: z.enum(['0', '1', 'true', 'false']).default('false').transform((value) => value === '1' || value === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  MAIL_FROM: z.string().min(1).default('cadgit@localhost'),
  PUBLIC_URL: z.string().min(1).default('http://localhost:3400'),
});

/**
 * Nạp file `.env` từ thư mục hiện tại rồi tới thư mục cha (thư mục gốc repo).
 *
 * Biến đã có trong `process.env` không bị ghi đè.
 */
export function loadEnvFiles(cwd: string = process.cwd()): void {
  const candidates = [resolve(cwd, '.env'), resolve(cwd, '..', '.env')];
  for (const path of candidates) {
    if (existsSync(path)) {
      loadDotenv({ path });
    }
  }
}

/**
 * Tach `DATABASE_URL` dang `postgres://user:pass@host:port/db` (PaaS cap,
 * D30, P9-01). Mat khau URL-encode duoc giai ma. Sai dinh dang thi nem
 * ConfigError neu TEN BIEN (khong in gia tri).
 */
export function parseDatabaseUrl(url: string): {
  host: string;
  port: number;
  user: string;
  password: string;
  name: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConfigError(['DATABASE_URL khong hop le']);
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new ConfigError(['DATABASE_URL khong hop le']);
  }
  const name = parsed.pathname.replace(/^\//, '');
  const port =
    parsed.port === '' ? 5432 : Number.parseInt(parsed.port, 10);
  if (
    parsed.hostname === '' ||
    name === '' ||
    parsed.username === '' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new ConfigError(['DATABASE_URL khong hop le']);
  }
  return {
    host: parsed.hostname,
    port,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    name: decodeURIComponent(name),
  };
}

/**
 * Đọc và kiểm tra cấu hình.
 *
 * @throws ConfigError khi thiếu biến bắt buộc hoặc giá trị không hợp lệ.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems: string[] = [];
    for (const issue of parsed.error.issues) {
      const name = issue.path.join('.');
      if (env[name] === undefined) {
        problems.push(`thiếu biến ${name}`);
      } else {
        problems.push(`${name} không hợp lệ (${issue.message})`);
      }
    }
    throw new ConfigError(problems);
  }

  const value = parsed.data;
  const db =
    value.DATABASE_URL === undefined
      ? {
          host: value.DB_HOST,
          port: value.DB_PORT,
          user: value.DB_USER,
          password: value.DB_PASSWORD,
          name: value.DB_NAME,
        }
      : parseDatabaseUrl(value.DATABASE_URL);
  if (value.NODE_ENV === 'production' && env.SMTP_HOST === undefined) {
    throw new ConfigError(['production thiếu SMTP_HOST (không gửi được mail xác thực)']);
  }
  return {
    port: value.PORT,
    nodeEnv: value.NODE_ENV,
    db,
    sessionSecret: value.SESSION_SECRET,
    corsOrigin: value.CORS_ORIGIN,
    anonRateLimitPerMinute: value.ANON_RATE_LIMIT_PER_MIN,
    newAccountRepoLimit: value.NEW_ACCOUNT_REPO_LIMIT,
    signupMode: value.SIGNUP_MODE,
    termsVersion: value.TERMS_VERSION,
    smtp: {
      host: value.SMTP_HOST,
      port: value.SMTP_PORT,
      secure: value.SMTP_SECURE,
      user: value.SMTP_USER,
      password: value.SMTP_PASSWORD,
    },
    mailFrom: value.MAIL_FROM,
    publicUrl: value.PUBLIC_URL,
  };
}

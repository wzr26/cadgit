import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig, parseDatabaseUrl } from '../src/config.js';

const VALID = {
  DB_PASSWORD: 'mat-khau-test',
  SESSION_SECRET: '0123456789abcdef0123456789abcdef',
} as Record<string, string>;

describe('loadConfig', () => {
  it('lay gia tri mac dinh khi thieu bien tuy chon', () => {
    const config = loadConfig({ ...VALID });
    expect(config.port).toBe(3400);
    expect(config.db.host).toBe('127.0.0.1');
    expect(config.db.port).toBe(5437);
    expect(config.db.user).toBe('cadgit');
    expect(config.db.name).toBe('cadgit');
    expect(config.corsOrigin).toBe('http://localhost:5180');
  });

  it('bao loi khi thieu DB_PASSWORD va noi ten bien', () => {
    try {
      loadConfig({ SESSION_SECRET: VALID.SESSION_SECRET });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const problems = (error as ConfigError).problems;
      expect(problems.some((problem) => problem.includes('DB_PASSWORD'))).toBe(true);
      expect(problems.some((problem) => problem.includes('SESSION_SECRET'))).toBe(false);
    }
  });

  it('bao loi khi thieu SESSION_SECRET va noi ten bien', () => {
    try {
      loadConfig({ DB_PASSWORD: 'mat-khau-test' });
      expect.unreachable('phai nem loi');
    } catch (error) {
      const problems = (error as ConfigError).problems;
      expect(problems.some((problem) => problem.includes('SESSION_SECRET'))).toBe(true);
    }
  });

  it('tu choi SESSION_SECRET ngan hon 32 ky tu', () => {
    try {
      loadConfig({ DB_PASSWORD: 'mat-khau-test', SESSION_SECRET: 'short' });
      expect.unreachable('phai nem loi');
    } catch (error) {
      const problems = (error as ConfigError).problems;
      expect(problems.some((problem) => problem.includes('SESSION_SECRET'))).toBe(true);
    }
  });

  it('khong in gia tri bien khi bao loi', () => {
    try {
      loadConfig({ DB_PASSWORD: 'mat-khau-test', SESSION_SECRET: 'ngan' });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as Error).message).not.toContain('ngan');
    }
  });

  it('khong co secret mac dinh trong ma', () => {
    // Gia tri mac dinh cua SESSION_SECRET la chuoi rong -> luon phai bi tu choi.
    expect(() => loadConfig({ DB_PASSWORD: 'x' })).toThrow(ConfigError);
  });
});

describe('DATABASE_URL (PaaS, P9-01)', () => {
  it('thang bo DB_* khi co DATABASE_URL', () => {
    const config = loadConfig({
      ...VALID,
      DB_HOST: 'khong-dung',
      DB_PASSWORD: 'van-bat-buoc',
      DATABASE_URL: 'postgres://paas-user:p%40ss@db.render.com:5432/paasdb',
    });
    expect(config.db).toEqual({
      host: 'db.render.com',
      port: 5432,
      user: 'paas-user',
      password: 'p@ss',
      name: 'paasdb',
    });
  });

  it('chap nhan postgresql: va cong mac dinh 5432', () => {
    const config = loadConfig({
      ...VALID,
      DATABASE_URL: 'postgresql://u:pw@host/dbname',
    });
    expect(config.db.host).toBe('host');
    expect(config.db.port).toBe(5432);
    expect(config.db.name).toBe('dbname');
  });

  it('tu choi URL sai va chi neu ten bien', () => {
    for (const bad of [
      'khong-phai-url',
      'mysql://u:p@host/db',
      'postgres://u:p@host',
      'postgres://:p@host/db',
      'postgres://u:p@/db',
    ]) {
      try {
        parseDatabaseUrl(bad);
        expect.unreachable(`phai nem loi: ${bad}`);
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        expect((error as Error).message).toContain('DATABASE_URL');
        expect((error as Error).message).not.toContain(bad);
      }
    }
  });
});

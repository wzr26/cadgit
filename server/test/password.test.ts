import { describe, expect, it } from 'vitest';

import { SCRYPT_N, SCRYPT_P, SCRYPT_R, dummyVerify, hashPassword, verifyPassword } from '../src/auth/password.js';

describe('hashPassword / verifyPassword', () => {
  it('mat khau dung thi xac nhan dung', () => {
    const hash = hashPassword('mat-khau-dung');
    expect(verifyPassword('mat-khau-dung', hash)).toBe(true);
  });

  it('mat khau sai thi xac nhan sai', () => {
    const hash = hashPassword('mat-khau-dung');
    expect(verifyPassword('mat-khau-sai', hash)).toBe(false);
  });

  it('khac mui thi khac bam', () => {
    const a = hashPassword('mat-khau');
    const b = hashPassword('mat-khau');
    expect(a).not.toBe(b);
    expect(verifyPassword('mat-khau', a)).toBe(true);
    expect(verifyPassword('mat-khau', b)).toBe(true);
  });

  it('chuoi bam luu tham so scrypt', () => {
    const hash = hashPassword('mat-khau');
    const parts = hash.split('$');
    expect(parts).toHaveLength(6);
    expect(parts[0]).toBe('scrypt');
    expect(parts[1]).toBe(String(SCRYPT_N));
    expect(parts[2]).toBe(String(SCRYPT_R));
    expect(parts[3]).toBe(String(SCRYPT_P));
    expect(parts[4]).toBeDefined();
    expect(parts[5]).toBeDefined();
  });

  it('chuoi bam hong bi tu choi', () => {
    expect(verifyPassword('x', 'hong-phai-chuoi-bam')).toBe(false);
    expect(verifyPassword('x', 'scrypt$abc$8$1$c2FsdA==$aGFzaA==')).toBe(false);
    expect(verifyPassword('x', 'scrypt$16384$8$1$$')).toBe(false);
    expect(verifyPassword('x', 'md5$1$2$3$4')).toBe(false);
  });

  it('dummyVerify chay duoc', () => {
    expect(() => dummyVerify()).not.toThrow();
  });
});

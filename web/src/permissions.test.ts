import {describe, expect, it} from 'vitest';

import {
  BASE_PERMISSION_INFO,
  ORG_ROLE_INFO,
  PERMISSION_INFO,
  PERMISSION_ORDER,
  hasPermissionAtLeast,
  isOrgOwner,
} from './lib/permissions';

describe('muc quyen', () => {
  it('thu tu thap len cao', () => {
    expect([...PERMISSION_ORDER]).toEqual(['read', 'triage', 'write', 'maintain', 'admin']);
  });

  it('moi muc co nhan va giai thich', () => {
    for (const level of PERMISSION_ORDER) {
      expect(PERMISSION_INFO[level].label.length).toBeGreaterThan(0);
      expect(PERMISSION_INFO[level].description.length).toBeGreaterThan(0);
    }
    expect(BASE_PERMISSION_INFO.read.label).toBe('Read');
    expect(ORG_ROLE_INFO.owner.label).toBe('Owner');
  });

  it('du quyen', () => {
    expect(hasPermissionAtLeast('admin', 'read')).toBe(true);
    expect(hasPermissionAtLeast('write', 'write')).toBe(true);
    expect(hasPermissionAtLeast('read', 'write')).toBe(false);
    expect(hasPermissionAtLeast('triage', 'write')).toBe(false);
    expect(hasPermissionAtLeast('maintain', 'admin')).toBe(false);
    expect(hasPermissionAtLeast(undefined, 'read')).toBe(false);
    expect(hasPermissionAtLeast('la-gi-do', 'read')).toBe(false);
    expect(hasPermissionAtLeast('WRITE', 'write')).toBe(true);
  });

  it('vai tro to chuc', () => {
    expect(isOrgOwner('owner')).toBe(true);
    expect(isOrgOwner('member')).toBe(false);
    expect(isOrgOwner(null)).toBe(false);
  });
});

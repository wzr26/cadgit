import {describe, expect, it} from 'vitest';

import {feedSegments, feedText} from './lib/feedText';

const REPO = {owner: 'mo-than-a', name: 'hien-trang', fullName: 'mo-than-a/hien-trang'};

describe('cau su kien kieu GitHub (P6-11)', () => {
  it('push co old/new: cau + lien ket compare', () => {
    const segments = feedSegments({
      type: 'push',
      actor: {login: 'quan-ly', name: 'Quản lý'},
      ref: 'refs/heads/main',
      data: {old: `${'a'.repeat(64)}`, new: `${'b'.repeat(64)}`},
      repo: REPO,
    });
    expect(feedText({type: 'push', actor: {login: 'quan-ly'}, ref: 'refs/heads/main', data: {old: 'a'.repeat(64), new: 'b'.repeat(64)}, repo: REPO})).toBe(
      'quan-ly đã push lên main trong mo-than-a/hien-trang (aaaaaaaa...bbbbbbbb)',
    );
    expect(segments.some(s => s.to === '/mo-than-a/hien-trang/commits/main')).toBe(true);
    expect(segments.some(s => (s.to ?? '').includes('/compare/'))).toBe(true);
  });

  it('push tao nhanh moi (old null): khong co ngoac compare', () => {
    const text = feedText({
      type: 'push',
      actor: {login: 'tham-do'},
      ref: 'refs/heads/phuong-an-b',
      data: {old: null, new: 'c'.repeat(64)},
      repo: REPO,
    });
    expect(text).toBe('tham-do đã push lên phuong-an-b trong mo-than-a/hien-trang');
  });

  it('tao/xoa nhanh', () => {
    expect(
      feedText({type: 'branch_create', actor: {login: 'a'}, ref: 'refs/heads/x', repo: REPO}),
    ).toBe('a đã tạo nhánh x trong mo-than-a/hien-trang');
    expect(
      feedText({type: 'branch_delete', actor: null, ref: 'refs/heads/x', repo: REPO}),
    ).toBe('hệ thống đã xóa nhánh x trong mo-than-a/hien-trang');
  });

  it('push co commitCount va headMessage (P6-12)', () => {
    const segments = feedSegments({
      type: 'push',
      actor: {login: 'quan-ly'},
      ref: 'refs/heads/main',
      data: {old: 'a'.repeat(64), new: 'b'.repeat(64), commitCount: 3, headMessage: 'Gop sua-nha-x'},
      repo: REPO,
    });
    expect(feedText({type: 'push', actor: {login: 'quan-ly'}, ref: 'refs/heads/main', data: {old: 'a'.repeat(64), new: 'b'.repeat(64), commitCount: 3, headMessage: 'Gop sua-nha-x'}, repo: REPO})).toBe(
      'quan-ly đã push 3 commit lên main trong mo-than-a/hien-trang (aaaaaaaa...bbbbbbbb): Gop sua-nha-x',
    );
    expect(segments.some(s => s.to === '/mo-than-a/hien-trang/commit/' + 'b'.repeat(64))).toBe(true);
  });

  it('push vuot 100: hien 100+', () => {
    const text = feedText({
      type: 'push',
      actor: {login: 'a'},
      ref: 'refs/heads/main',
      data: {old: 'a'.repeat(64), new: 'b'.repeat(64), commitCount: 100, commitCountCapped: true, headMessage: 'x'},
      repo: REPO,
    });
    expect(text).toContain('100+ commit');
  });

  it('permission_change: cau theo du lieu server', () => {
    expect(
      feedText({type: 'permission_change', actor: {login: 'quan-ly'}, data: {target: 'tham-do', permission: 'write', action: 'set'}, repo: REPO}),
    ).toBe('quan-ly đã cấp quyền write cho tham-do trong mo-than-a/hien-trang');
    expect(
      feedText({type: 'permission_change', actor: {login: 'quan-ly'}, data: {team: 'tham-do', permission: 'write', action: 'set'}, repo: REPO}),
    ).toBe('quan-ly đã cấp quyền write cho team tham-do trong mo-than-a/hien-trang');
    expect(feedText({type: 'permission_change', actor: {login: 'a'}, repo: REPO})).toBe(
      'a đã permission_change trong mo-than-a/hien-trang',
    );
  });
});

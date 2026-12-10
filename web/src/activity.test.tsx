import {screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {EventRow} from './pages/ActivityPage';
import {mockFetch, renderWithProviders} from './testing';

const OLD_EVENT = {
  id: 1,
  type: 'push' as const,
  actor: {id: 4, login: 'quan-ly', name: 'Quản lý'},
  at: '2026-10-30T05:33:03.000Z',
  ref: 'refs/heads/main',
  data: {old: 'a'.repeat(64), new: 'b'.repeat(64)},
};

const RICH_EVENT = {
  id: 2,
  type: 'push' as const,
  actor: {id: 2, login: 'tham-do', name: 'Tham Đo'},
  at: '2026-10-30T05:32:28.000Z',
  ref: 'refs/heads/main',
  data: {old: 'c'.repeat(64), new: 'd'.repeat(64), commitCount: 3, headMessage: 'Giu nha theo 2023'},
};

const DELETED_EVENT = {
  id: 3,
  type: 'branch_delete' as const,
  at: '2026-10-30T05:30:00.000Z',
  ref: 'refs/heads/cu',
  data: {},
};

describe('EventRow (P6-12)', () => {
  it('su kien cu (thieu commitCount) van hien duoc', async () => {
    mockFetch([]);
    const {container} = renderWithProviders(
      <EventRow event={OLD_EVENT} owner="mo-than-a" repo="hien-trang" />,
      '/',
    );
    await screen.findByRole('link', {name: 'main'});
    expect(container.textContent ?? '').toContain('quan-ly đã push lên main trong mo-than-a/hien-trang');
    expect(container.textContent ?? '').not.toContain('commit lên');
  });

  it('su kien giau: so commit + loi nhan la lien ket', async () => {
    mockFetch([]);
    const {container} = renderWithProviders(
      <EventRow event={RICH_EVENT} owner="mo-than-a" repo="hien-trang" />,
      '/',
    );
    expect(await screen.findByRole('link', {name: 'Giu nha theo 2023'})).toHaveAttribute(
      'href',
      `/mo-than-a/hien-trang/commit/${'d'.repeat(64)}`,
    );
    expect(container.textContent ?? '').toContain('tham-do đã push 3 commit lên main');
  });

  it('actor null hien "he thong"', async () => {
    mockFetch([]);
    const {container} = renderWithProviders(
      <EventRow event={DELETED_EVENT} owner="mo-than-a" repo="hien-trang" />,
      '/',
    );
    await screen.findByRole('link', {name: 'cu'});
    expect(container.textContent ?? '').toContain('hệ thống đã xóa nhánh cu');
  });
});

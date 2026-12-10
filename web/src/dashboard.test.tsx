import {screen, waitFor} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {DashboardPage} from './pages/DashboardPage';
import {mockFetch, renderWithProviders, user} from './testing';

const ME = {id: 7, login: 'tham-do', kind: 'user', isSiteAdmin: false};
const REPOS = [
  {
    id: 1,
    owner: {id: 10, login: 'mo-than-a', kind: 'org'},
    name: 'hien-trang',
    fullName: 'mo-than-a/hien-trang',
    description: 'Hiện trạng',
    visibility: 'private',
    defaultBranch: 'main',
    units: 'm',
  },
  {
    id: 2,
    owner: {id: 7, login: 'tham-do', kind: 'user'},
    name: 'nhap',
    fullName: 'tham-do/nhap',
    description: '',
    visibility: 'public',
    defaultBranch: 'main',
    units: 'm',
  },
];
const ORGS = [{id: 10, login: 'mo-than-a', kind: 'org', displayName: 'Mo Than A', myRole: 'member'}];
const EVENTS = [
  {
    id: 9,
    type: 'push',
    actor: {id: 4, login: 'quan-ly', name: 'Quản lý'},
    at: '2026-10-30T05:33:03.000Z',
    ref: 'refs/heads/main',
    data: {old: 'a'.repeat(64), new: 'b'.repeat(64)},
    repo: {owner: 'mo-than-a', name: 'quy-hoach', fullName: 'mo-than-a/quy-hoach'},
  },
];

function mockDashboard() {
  mockFetch([
    {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME},
    {match: url => url.includes('/api/v1/repos'), status: 200, body: REPOS},
    {match: url => url.endsWith('/api/v1/orgs'), status: 200, body: ORGS},
    {match: url => url.includes('/api/v1/me/events'), status: 200, body: EVENTS},
  ]);
}

describe('DashboardPage', () => {
  it('hiện kho bản vẽ (kèm Private/Public) và tổ chức', async () => {
    mockDashboard();
    renderWithProviders(<DashboardPage />, '/');

    expect(await screen.findByText('mo-than-a/hien-trang')).toBeInTheDocument();
    expect(screen.getByText('tham-do/nhap')).toBeInTheDocument();
    expect(screen.getByText('Private')).toBeInTheDocument();
    expect(screen.getByText('Public')).toBeInTheDocument();
    expect(screen.getByText('Mo Than A')).toBeInTheDocument();
    const link = screen.getByRole('link', {name: 'mo-than-a/hien-trang'});
    expect(link).toHaveAttribute('href', '/mo-than-a/hien-trang');
  });

  it('ô lọc thu hẹp danh sách, không khớp thì báo rỗng', async () => {
    mockDashboard();
    renderWithProviders(<DashboardPage />, '/');

    await screen.findByText('mo-than-a/hien-trang');
    await user.type(screen.getByLabelText('Lọc kho bản vẽ theo tên'), 'nhap');
    await waitFor(() => {
      expect(screen.queryByText('mo-than-a/hien-trang')).not.toBeInTheDocument();
    });
    expect(screen.getByText('tham-do/nhap')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Lọc kho bản vẽ theo tên'));
    await user.type(screen.getByLabelText('Lọc kho bản vẽ theo tên'), 'khong-co');
    expect(await screen.findByText('Không tìm thấy kết quả nào')).toBeInTheDocument();
  });

  it('chưa có kho bản vẽ thì rỗng kèm nút tạo', async () => {
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {match: url => url.includes('/api/v1/repos'), status: 200, body: []},
      {match: url => url.endsWith('/api/v1/orgs'), status: 200, body: []},
      {match: url => url.includes('/api/v1/me/events'), status: 200, body: []},
    ]);
    renderWithProviders(<DashboardPage />, '/');

    expect(await screen.findByText('Chưa có kho bản vẽ nào')).toBeInTheDocument();
    const newLinks = screen.getAllByRole('link', {name: 'Tạo kho bản vẽ'});
    expect(newLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of newLinks) {
      expect(link).toHaveAttribute('href', '/new');
    }
  });

  it('cot giua hien cau hoat dong kieu GitHub', async () => {
    mockDashboard();
    renderWithProviders(<DashboardPage />, '/');

    expect(await screen.findByText(/đã push/)).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'mo-than-a/quy-hoach'})).toBeInTheDocument();
  });

  it('lỗi tải thì báo lỗi kèm Thử lại', async () => {
    mockFetch([]);
    renderWithProviders(<DashboardPage />, '/');

    expect(await screen.findByText(/Không tải được dashboard/)).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Thử lại'})).toBeInTheDocument();
  });
});

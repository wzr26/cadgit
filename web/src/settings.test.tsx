import {screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {AdminUsersPage} from './pages/admin/UsersPage';
import {TokensPage} from './pages/TokensPage';
import {describeSources} from './lib/permissionSources';
import {mockFetch, renderWithProviders, user} from './testing';

const ME = {id: 1, login: 'a', kind: 'user', isSiteAdmin: false};
const ME_ADMIN = {id: 1, login: 'root', kind: 'user', isSiteAdmin: true};

describe('describeSources', () => {
  it('dich nguon quyen sang tieng Viet, la thi giu nguyen', () => {
    expect(describeSources(['owner'])).toBe('chủ kho bản vẽ');
    expect(describeSources(['team', 'collaborator'])).toBe('team, cộng tác viên');
    expect(describeSources([])).toBe('không rõ nguồn');
    expect(describeSources(['nguon-la'])).toBe('nguon-la');
  });
});

describe('TokensPage', () => {
  it('danh sach rong thi bao rong', async () => {
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {match: url => url.endsWith('/api/v1/me/tokens'), status: 200, body: []},
    ]);
    renderWithProviders(<TokensPage />, '/settings/tokens');
    expect(await screen.findByText('Chưa có token nào')).toBeInTheDocument();
    expect(screen.getByText(/CG_LOGIN/)).toBeInTheDocument();
  });

  it('hien prefix + lich su, khong bao gio hien gia tri', async () => {
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {
        match: url => url.endsWith('/api/v1/me/tokens'),
        status: 200,
        body: [{id: 3, name: 'may-tram', prefix: 'cgt_abc', createdAt: '2026-10-29T00:00:00Z', lastUsedAt: null}],
      },
    ]);
    renderWithProviders(<TokensPage />, '/settings/tokens');
    expect(await screen.findByText('may-tram')).toBeInTheDocument();
    expect(screen.getByText(/cgt_abc/)).toBeInTheDocument();
    expect(screen.queryByText(/cgt_abc123/)).not.toBeInTheDocument();
  });

  it('tao voi ten rong thi bao loi tai cho, khong goi API', async () => {
    const calls = mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {match: url => url.endsWith('/api/v1/me/tokens'), status: 200, body: []},
    ]);
    renderWithProviders(<TokensPage />, '/settings/tokens');
    await screen.findByText('Chưa có token nào');
    await user.click(screen.getByRole('button', {name: 'Tạo token'}));
    expect(await screen.findByText(/Tên token không được để trống/)).toBeInTheDocument();
    expect(calls.some(c => c.startsWith('POST'))).toBe(false);
  });

  it('tao xong hien hop mot lan + sao chep', async () => {
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {match: url => url.endsWith('/api/v1/me/tokens'), status: 200, body: []},
      {
        method: 'POST',
        match: url => url.endsWith('/api/v1/me/tokens'),
        status: 201,
        body: {id: 4, name: 'moi', prefix: 'cgt_x', createdAt: '2026-10-29T00:00:00Z', token: 'cgt_bimat123'},
      },
    ]);
    renderWithProviders(<TokensPage />, '/settings/tokens');
    await screen.findByText('Chưa có token nào');
    await user.type(screen.getByLabelText('Tên token mới'), 'moi');
    await user.click(screen.getByRole('button', {name: 'Tạo token'}));
    expect(await screen.findByText(/chỉ hiện một lần/)).toBeInTheDocument();
    expect(screen.getByText('cgt_bimat123')).toBeInTheDocument();
  });
});

describe('AdminUsersPage', () => {
  it('khong phai site admin thi 404', async () => {
    mockFetch([{match: url => url.endsWith('/api/v1/me'), status: 200, body: ME}]);
    renderWithProviders(<AdminUsersPage />, '/admin/users');
    expect(await screen.findByText('Không tìm thấy trang')).toBeInTheDocument();
  });

  it('site admin thay danh sach + tao tai khoan', async () => {
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME_ADMIN},
      {
        match: url => url.includes('/api/v1/users'),
        status: 200,
        body: [{id: 1, login: 'root', kind: 'user', isSiteAdmin: true}],
      },
      {
        method: 'POST',
        match: url => url.endsWith('/api/v1/admin/users'),
        status: 201,
        body: {id: 2, login: 'moi', kind: 'user'},
      },
    ]);
    renderWithProviders(<AdminUsersPage />, '/admin/users');
    expect(await screen.findByText('root')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Tên đăng nhập'), 'moi');
    await user.type(screen.getByLabelText(/Mật khẩu \(tối thiểu/), 'mat-khau-123456');
    await user.click(screen.getByRole('button', {name: 'Tạo tài khoản'}));
  });

  it('mat khau ngan thi bao loi tai cho', async () => {
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: ME_ADMIN},
      {match: url => url.includes('/api/v1/users'), status: 200, body: []},
    ]);
    renderWithProviders(<AdminUsersPage />, '/admin/users');
    await screen.findByText('Chưa có người dùng nào');
    await user.type(screen.getByLabelText('Tên đăng nhập'), 'ngan');
    await user.type(screen.getByLabelText(/Mật khẩu \(tối thiểu/), 'ngan');
    await user.click(screen.getByRole('button', {name: 'Tạo tài khoản'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/tối thiểu 10 ký tự/);
  });
});

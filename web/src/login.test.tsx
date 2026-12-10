import {screen, waitFor} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {LoginPage} from './pages/LoginPage';
import {mockFetch, renderWithProviders, user} from './testing';

const ME = {id: 7, login: 'tham-do', kind: 'user', isSiteAdmin: false};

describe('LoginPage', () => {
  it('ô trống thì lỗi từng ô, giữ nguyên tên đã nhập khi server từ chối', async () => {
    mockFetch([
      {
        method: 'POST',
        match: url => url.endsWith('/api/v1/auth/login'),
        status: 401,
        body: {error: {code: 'unauthenticated', message: 'Tên đăng nhập hoặc mật khẩu không đúng.'}},
      },
    ]);
    renderWithProviders(<LoginPage />, '/login?next=/new');

    await user.click(screen.getByRole('button', {name: 'Đăng nhập'}));
    expect(await screen.findByText('Tên đăng nhập không được để trống.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Tên đăng nhập/), 'tham-do');
    await user.type(screen.getByLabelText(/Mật khẩu/), 'sai-mat-khau');
    await user.click(screen.getByRole('button', {name: 'Đăng nhập'}));
    expect(await screen.findByText('Tên đăng nhập hoặc mật khẩu không đúng.')).toBeInTheDocument();
    expect(screen.getByLabelText(/Tên đăng nhập/)).toHaveValue('tham-do');
  });

  it('429 hiện thông báo thân thiện', async () => {
    mockFetch([
      {
        method: 'POST',
        match: url => url.endsWith('/api/v1/auth/login'),
        status: 429,
        body: {error: {code: 'rate_limited', message: 'Quá nhiều lần.'}},
      },
    ]);
    renderWithProviders(<LoginPage />, '/login');

    await user.type(screen.getByLabelText(/Tên đăng nhập/), 'tham-do');
    await user.type(screen.getByLabelText(/Mật khẩu/), 'mat-khau');
    await user.click(screen.getByRole('button', {name: 'Đăng nhập'}));
    expect(await screen.findByText(/Quá nhiều lần đăng nhập sai/)).toBeInTheDocument();
  });

  it('đăng nhập đúng thì gọi API một lần, không hiện lỗi', async () => {
    const calls = mockFetch([
      {
        method: 'POST',
        match: url => url.endsWith('/api/v1/auth/login'),
        status: 200,
        body: ME,
      },
    ]);
    renderWithProviders(<LoginPage />, '/login');

    await user.type(screen.getByLabelText(/Tên đăng nhập/), 'tham-do');
    await user.type(screen.getByLabelText(/Mật khẩu/), 'mat-khau-dung');
    await user.click(screen.getByRole('button', {name: 'Đăng nhập'}));
    await waitFor(() => {
      expect(calls.filter(c => c.includes('/api/v1/auth/login'))).toHaveLength(1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

import {screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {AppHeader} from './components/AppHeader';
import {mockFetch, renderWithProviders, user} from './testing';

const ME = {id: 7, login: 'tham-do', kind: 'user', isSiteAdmin: false};

describe('nut menu nguoi dung tren header', () => {
  it('la nut co aria-label ten login, bam mo duoc menu Dang xuat', async () => {
    mockFetch([{match: url => url.endsWith('/api/v1/me'), status: 200, body: ME}]);
    renderWithProviders(<AppHeader />, '/');

    const anchor = await screen.findByRole('button', {name: 'Menu của tham-do'});
    await user.click(anchor);
    expect(await screen.findByRole('menuitem', {name: 'Đăng xuất'})).toBeInTheDocument();
  });

  it('chua dang nhap thi hien nut Dang nhap', async () => {
    mockFetch([
      {
        match: url => url.endsWith('/api/v1/me'),
        status: 401,
        body: {error: {code: 'unauthenticated', message: 'Cần đăng nhập.'}},
      },
    ]);
    renderWithProviders(<AppHeader />, '/');

    expect(await screen.findByRole('link', {name: 'Đăng nhập'})).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('button', {name: /Menu của/})).not.toBeInTheDocument();
  });
});

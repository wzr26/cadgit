import {screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {LoginPage} from './pages/LoginPage';
import {SignupPage} from './pages/SignupPage';
import {VerifyEmailPage} from './pages/VerifyEmailPage';
import {scorePassword} from './lib/passwordStrength';
import {mockFetch, renderWithProviders, user} from './testing';

const GUEST = {match: (url: string) => url.endsWith('/api/v1/me'), status: 401, body: {error: {code: 'unauthenticated', message: 'Cần đăng nhập.'}}};
const OPEN_CONFIG = {
  match: (url: string) => url.endsWith('/api/v1/auth/config'),
  status: 200,
  body: {signupMode: 'open', emailVerificationRequired: true, termsVersion: '1', oauthProviders: ['google', 'github']},
};
const CLOSED_CONFIG = {
  match: (url: string) => url.endsWith('/api/v1/auth/config'),
  status: 200,
  body: {signupMode: 'closed', emailVerificationRequired: true, termsVersion: '1', oauthProviders: []},
};
const FREE_LOGIN = {
  match: (url: string) => url.includes('/api/v1/users/'),
  status: 404,
  body: {error: {code: 'not_found', message: 'Không thấy.'}},
};

describe('scorePassword', () => {
  it('ngan thi yeu, du dai + da dang thi manh', () => {
    expect(scorePassword('').bars).toBe(0);
    expect(scorePassword('abc').grade).toBe('yeu');
    expect(scorePassword('matkhau1').grade).toBe('yeu');
    expect(scorePassword('Mat-khau-123').grade).toBe('manh');
    expect(scorePassword('Matkhau123').grade).toBe('trung-binh');
  });
});

describe('SignupPage', () => {
  it('closed mode thi bao dong', async () => {
    mockFetch([GUEST, CLOSED_CONFIG]);
    renderWithProviders(<SignupPage />, '/signup');
    expect(await screen.findByText('Đăng ký đang đóng')).toBeInTheDocument();
  });

  it('ten sai dinh dang thi bao tai cho', async () => {
    mockFetch([GUEST, OPEN_CONFIG, FREE_LOGIN]);
    renderWithProviders(<SignupPage />, '/signup');
    await screen.findByRole('heading', {name: 'Tạo tài khoản cadgit'});
    await user.type(screen.getByLabelText('Tên đăng nhập'), '-sai-');
    await user.click(screen.getByRole('button', {name: 'Tạo tài khoản'}));
    expect(await screen.findByText(/bắt đầu bằng chữ\/số/)).toBeInTheDocument();
  });

  it('trung login thi bao 409 than thien', async () => {
    mockFetch([
      GUEST,
      OPEN_CONFIG,
      FREE_LOGIN,
      {
        method: 'POST',
        match: url => url.endsWith('/api/v1/auth/signup'),
        status: 409,
        body: {error: {code: 'conflict', message: 'Tên đăng nhập đã tồn tại.'}},
      },
    ]);
    renderWithProviders(<SignupPage />, '/signup');
    await screen.findByRole('heading', {name: 'Tạo tài khoản cadgit'});
    await user.type(screen.getByLabelText('Tên đăng nhập'), 'nguoi-moi');
    await user.type(screen.getByLabelText('Email'), 'moi@example.test');
    await user.type(screen.getByLabelText(/Mật khẩu \(tối thiểu/), 'Mat-khau-123456');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', {name: 'Tạo tài khoản'}));
    expect(await screen.findByText(/đã được dùng/)).toBeInTheDocument();
  });

  it('khong dong y dieu khoan thi chan', async () => {
    mockFetch([GUEST, OPEN_CONFIG, FREE_LOGIN]);
    renderWithProviders(<SignupPage />, '/signup');
    await screen.findByRole('heading', {name: 'Tạo tài khoản cadgit'});
    await user.type(screen.getByLabelText('Tên đăng nhập'), 'nguoi-moi');
    await user.type(screen.getByLabelText('Email'), 'moi@example.test');
    await user.type(screen.getByLabelText(/Mật khẩu \(tối thiểu/), 'Mat-khau-123456');
    await user.click(screen.getByRole('button', {name: 'Tạo tài khoản'}));
    expect(await screen.findByText(/cần đồng ý/)).toBeInTheDocument();
  });
});

describe('LoginPage', () => {
  it('hien nut OAuth theo config + link quen/tai khoan', async () => {
    mockFetch([GUEST, OPEN_CONFIG]);
    renderWithProviders(<LoginPage />, '/login');
    expect(await screen.findByRole('link', {name: 'Tiếp tục với Google'})).toHaveAttribute(
      'href',
      '/api/v1/auth/oauth/google/start',
    );
    expect(screen.getByRole('link', {name: 'Tiếp tục với GitHub'})).toHaveAttribute(
      'href',
      '/api/v1/auth/oauth/github/start',
    );
    expect(screen.getByRole('link', {name: 'Quên mật khẩu?'})).toHaveAttribute('href', '/password/forgot');
    expect(screen.getByRole('link', {name: 'Tạo tài khoản'})).toHaveAttribute('href', '/signup');
  });

  it('429 hien so giay tu Retry-After', async () => {
    const realFetch = global.fetch;
    global.fetch = (async (input: unknown, init?: {method?: string}) => {
      const url = typeof input === 'string' ? input : String(input);
      if (url.endsWith('/api/v1/me')) {
        return new Response(JSON.stringify({error: {code: 'unauthenticated', message: 'x'}}), {status: 401});
      }
      if (url.endsWith('/api/v1/auth/config')) {
        return new Response(JSON.stringify({signupMode: 'open', emailVerificationRequired: true, termsVersion: '1', oauthProviders: []}), {status: 200});
      }
      return new Response(JSON.stringify({error: {code: 'rate_limited', message: 'Chậm lại.'}}), {
        status: 429,
        headers: {'Content-Type': 'application/json', 'Retry-After': '45'},
      });
    }) as typeof fetch;
    try {
      renderWithProviders(<LoginPage />, '/login');
      await screen.findByRole('heading', {name: 'Đăng nhập vào cadgit'});
      await user.type(screen.getByLabelText('Tên đăng nhập'), 'ai-do');
      await user.type(screen.getByLabelText('Mật khẩu'), 'mat-khau-123456');
      await user.click(screen.getByRole('button', {name: 'Đăng nhập'}));
      expect(await screen.findByText(/sau 45 giây/)).toBeInTheDocument();
    } finally {
      global.fetch = realFetch;
    }
  });
});

describe('VerifyEmailPage', () => {
  it('thieu token thi bao', async () => {
    mockFetch([GUEST]);
    renderWithProviders(<VerifyEmailPage />, '/verify-email');
    expect(await screen.findByText('Thiếu mã xác thực')).toBeInTheDocument();
  });

  it('dung ma thi xoa token khoi URL', async () => {
    const replaceSpy = vi.spyOn(window.history, 'replaceState');
    const calls = mockFetch([
      GUEST,
      {method: 'POST', match: url => url.endsWith('/api/v1/auth/email/verify'), status: 204, body: {}},
    ]);
    const {container} = renderWithProviders(<VerifyEmailPage />, '/verify-email?token=mot-ma-hop-le');
    await vi.waitFor(() => {
      if (!calls.some(c => c.includes('/api/v1/auth/email/verify'))) throw new Error('chua goi verify');
    });
    await screen.findByRole('heading', {name: 'Đã xác thực email'});
    expect(container.textContent ?? '').not.toContain('mot-ma-hop-le');
    expect(replaceSpy).toHaveBeenCalledWith(null, '', '/verify-email');
    replaceSpy.mockRestore();
  });
});

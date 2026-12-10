import {screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {ConfirmDialog} from './components/ConfirmDialog';
import {UserPicker} from './components/UserPicker';
import type {Account} from './api/client';
import {mockFetch, renderWithProviders, user} from './testing';

const ACCOUNTS: Account[] = [
  {id: 2, login: 'tham-do', kind: 'user', displayName: 'Tham do'},
  {id: 3, login: 'thiet-ke', kind: 'user', displayName: ''},
];

function renderPlain(element: React.ReactElement) {
  return renderWithProviders(element, '/');
}

describe('UserPicker (khong go tay ten khong ton tai)', () => {
  it('loc danh sach va chon dung account', async () => {
    const onPick = vi.fn();
    renderPlain(<UserPicker mode="list" options={ACCOUNTS} onPick={onPick} label="Thêm từ tổ chức" />);
    await user.type(screen.getByLabelText('Thêm từ tổ chức'), 'tham');
    await user.click(screen.getByRole('button', {name: /tham-do/}));
    expect(onPick).toHaveBeenCalledWith(ACCOUNTS[0]);
  });

  it('khong khop thi bao va khong co nut chon', async () => {
    const onPick = vi.fn();
    renderPlain(<UserPicker mode="list" options={ACCOUNTS} onPick={onPick} label="Thêm từ tổ chức" />);
    await user.type(screen.getByLabelText('Thêm từ tổ chức'), 'khong-co-ai');
    expect(await screen.findByText(/Chỉ chọn được tài khoản có sẵn/)).toBeInTheDocument();
    expect(onPick).not.toHaveBeenCalled();
  });

  it('che do search goi API theo tu khoa', async () => {
    const calls: string[] = [];
    const realFetch = global.fetch;
    global.fetch = (async (input: unknown, init?: {method?: string}) => {
      const url = typeof input === 'string' ? input : String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.includes('/api/v1/users')) {
        return new Response(JSON.stringify(ACCOUNTS), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }
      return realFetch(input as string, init as RequestInit);
    }) as typeof fetch;
    try {
      renderPlain(<UserPicker mode="search" onPick={() => {}} label="Thêm thành viên" />);
      await user.type(screen.getByLabelText('Thêm thành viên'), 'tham');
      await screen.findByRole('button', {name: /tham-do/});
      expect(calls.some(url => url.includes('/api/v1/users') && url.includes('q=tham'))).toBe(true);
    } finally {
      global.fetch = realFetch;
    }
  });
});

describe('ConfirmDialog (go lai ten)', () => {
  it('nut xac nhan khoa khi chua go dung, focus vao o nhap', async () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    const triggerRef = {current: trigger} as React.RefObject<{focus(): void} | null>;
    renderPlain(
      <ConfirmDialog
        title="Xóa tổ chức alian?"
        description="Không hoàn tác được."
        expected="alian"
        confirmLabel="Xóa tổ chức"
        onConfirm={onConfirm}
        onClose={onClose}
        triggerRef={triggerRef}
      />,
    );
    const confirm = screen.getByRole('button', {name: 'Xóa tổ chức'});
    expect(confirm).toBeDisabled();
    expect(screen.getByLabelText('Gõ alian để xác nhận')).toHaveFocus();
    await user.type(screen.getByLabelText('Gõ alian để xác nhận'), 'alian');
    expect(screen.getByRole('button', {name: 'Xóa tổ chức'})).not.toBeDisabled();
    await user.click(screen.getByRole('button', {name: 'Xóa tổ chức'}));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    trigger.remove();
  });
});

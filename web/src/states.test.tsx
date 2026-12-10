import {render, screen} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';

import {EmptyState, ErrorState, LoadingState, NoAccessState, NoResultsState} from './components/states';
import {validateDescription, validateLoginForm, validateRepoName} from './lib/validate';
import {modeLabel, nextMode} from './theme/ColorMode';
import {user} from './testing';

describe('che do mau', () => {
  it('xoay vong auto -> day -> night -> auto', () => {
    expect(nextMode('auto')).toBe('day');
    expect(nextMode('day')).toBe('night');
    expect(nextMode('night')).toBe('auto');
    expect(modeLabel('auto')).toContain('hệ thống');
  });
});

describe('validateRepoName (trùng quy tắc server)', () => {
  it('chấp nhận tên hợp lệ', () => {
    expect(validateRepoName('hien-trang')).toBeNull();
    expect(validateRepoName('a.b_c-d9')).toBeNull();
  });

  it('từ chối tên trống, quá dài, ký tự lạ', () => {
    expect(validateRepoName('   ')).not.toBeNull();
    expect(validateRepoName('a'.repeat(101))).not.toBeNull();
    expect(validateRepoName('nhà đẹp')).not.toBeNull();
    expect(validateRepoName('a/b')).not.toBeNull();
    expect(validateRepoName('Tham Do')).not.toBeNull();
  });

  it('mô tả quá 500 ký tự thì lỗi', () => {
    expect(validateDescription('a'.repeat(501))).not.toBeNull();
    expect(validateDescription('ổn')).toBeNull();
  });

  it('form đăng nhập trống thì lỗi từng ô', () => {
    expect(validateLoginForm('', '')).toEqual({
      username: expect.any(String),
      password: expect.any(String),
    });
    expect(validateLoginForm('tham-do', 'mat-khau')).toEqual({});
  });
});

describe('trạng thái dùng chung', () => {
  it('LoadingState có nhãn cho assistive technology', () => {
    render(<LoadingState label="Đang tải dashboard…" />);
    expect(screen.getByText('Đang tải dashboard…')).toBeInTheDocument();
  });

  it('EmptyState hiện nút hành động thật', () => {
    render(
      <EmptyState
        title="Chưa có kho bản vẽ nào"
        description="Tạo kho bản vẽ đầu tiên."
        action={{label: 'New repository', href: '/new'}}
      />,
    );
    const action = screen.getByRole('link', {name: 'New repository'});
    expect(action).toHaveAttribute('href', '/new');
  });

  it('ErrorState có nút Thử lại gọi lại đúng hàm', async () => {
    const retry = vi.fn();
    render(<ErrorState message="Mất mạng." onRetry={retry} />);
    await user.click(screen.getByRole('button', {name: 'Thử lại'}));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('NoAccessState không lộ thông tin private', () => {
    render(<NoAccessState title="Không tìm thấy kho bản vẽ" />);
    expect(screen.getByText('Không tìm thấy kho bản vẽ')).toBeInTheDocument();
    expect(screen.getByRole('link', {name: 'Đăng nhập'})).toHaveAttribute('href', '/login');
  });

  it('NoResultsState hiện đúng từ khóa', () => {
    render(<NoResultsState query="hien" />);
    expect(screen.getByText(/hien/)).toBeInTheDocument();
  });
});

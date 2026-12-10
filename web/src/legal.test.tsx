import {screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import {renderMarkdown} from './lib/markdown';
import {renderWithProviders} from './testing';
import {LegalDocPage} from './pages/LegalDocPage';

describe('renderMarkdown (an toan, khong innerHTML)', () => {
  it('tieu de, doan, dam, danh sach', async () => {
    const {container} = renderWithProviders(
      <div>{renderMarkdown('# Tieu de\n\nDoan **dam**.\n\n- mot\n- hai\n', 't')}</div>,
      '/',
    );
    expect(container.querySelector('h1')?.textContent).toBe('Tieu de');
    expect(container.querySelector('strong')?.textContent).toBe('dam');
    expect(container.querySelectorAll('li')).toHaveLength(2);
  });

  it('thoat HTML thay vi thuc thi', async () => {
    const {container} = renderWithProviders(
      <div>{renderMarkdown('<script>alert(1)</script>\n\n<img src=x onerror=y>\n', 'x')}</div>,
      '/',
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });

  it('code span hien dang ma', async () => {
    const {container} = renderWithProviders(
      <div>{renderMarkdown('Dung `GET /auth/config` de xem.\n', 'c')}</div>,
      '/',
    );
    expect(container.querySelector('code')?.textContent).toBe('GET /auth/config');
  });

  it('lien ket la thi giu, javascript: thi vo hieu', async () => {
    const {container} = renderWithProviders(
      <div>{renderMarkdown('[trong](/terms) [ngoai](https://example.test) [xau](javascript:alert(1))\n', 'l')}</div>,
      '/',
    );
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe('/terms');
    expect(container.textContent).toContain('xau (javascript:alert(1))');
  });

  it('bang du lieu', async () => {
    const {container} = renderWithProviders(
      <div>{renderMarkdown('| A | B |\n|---|---|\n| 1 | 2 |\n', 'b')}</div>,
      '/',
    );
    expect(container.querySelector('table')).not.toBeNull();
    expect(container.querySelector('th')?.textContent).toBe('A');
    expect(container.querySelector('td')?.textContent).toBe('1');
  });
});

describe('LegalDocPage', () => {
  it('trang terms hien noi dung that tu legal/terms.md', async () => {
    renderWithProviders(<LegalDocPage kind="terms" />, '/terms');
    expect(await screen.findByRole('heading', {name: 'Điều khoản dịch vụ'})).toBeInTheDocument();
    expect(screen.queryByText(/Bản nháp/)).toBeNull();
    expect(screen.getAllByRole('heading', {level: 1})).toHaveLength(1);
    expect(screen.getByText(/Phiên bản:/)).toBeInTheDocument();
  });

  it('trang privacy hien bang du lieu', async () => {
    const {container} = renderWithProviders(<LegalDocPage kind="privacy" />, '/privacy');
    expect(await screen.findByRole('heading', {name: 'Chính sách quyền riêng tư'})).toBeInTheDocument();
    expect(container.querySelector('table')).not.toBeNull();
    expect(screen.getByText(/Nghị định 13\/2023/)).toBeInTheDocument();
  });
});

import {render, screen} from '@testing-library/react';
import {QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import {describe, expect, it, vi} from 'vitest';

import {ChangeList} from './components/ChangeList';
import type {Change} from './api/client';
import {AuthProvider} from './auth/AuthContext';
import {CommitsPage} from './pages/CommitsPage';
import {ColorModeProvider} from './theme/ColorMode';
import {mockFetch, renderWithProviders, testQueryClient, user} from './testing';

const LAYERS = [
  {key: 'NHA', name: 'NHA', objectCount: 2, props: {}},
  {key: 'DUONG', name: 'DUONG', objectCount: 1, props: {}},
];

const CHANGES: Change[] = [
  {oid: 'aaa', change: 'add', newLayer: 'NHA', type: 'LWPolyline'},
  {oid: 'bbb', change: 'modify', oldLayer: 'NHA', newLayer: 'NHA', type: 'LWPolyline'},
  {oid: 'ccc', change: 'delete', oldLayer: 'DUONG', type: 'LWPolyline'},
  {oid: 'ddd', change: 'move', oldLayer: 'NHA', newLayer: 'DUONG', type: 'LWPolyline'},
];

describe('ChangeList', () => {
  it('nhom theo layer, du icon + nhan chu 4 loai', () => {
    renderWithProviders(
      <ChangeList changes={CHANGES} layers={LAYERS} owner='o' repo='r' selection={null} onSelect={() => {}} />,
      '/x/y/commit/h',
    );
    expect(screen.getByText('NHA (2)')).toBeInTheDocument();
    expect(screen.getByText('DUONG (2)')).toBeInTheDocument();
    expect(screen.getByText('Thêm')).toBeInTheDocument();
    expect(screen.getByText('Sửa')).toBeInTheDocument();
    expect(screen.getByText('Xóa')).toBeInTheDocument();
    expect(screen.getByText('Đổi layer')).toBeInTheDocument();
  });

  it('Enter tren dong chon dung oid', async () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <ChangeList changes={CHANGES} layers={LAYERS} owner='o' repo='r' selection={null} onSelect={onSelect} />,
      '/x/y/commit/h',
    );
    const row = screen.getByRole('button', {name: /Sửa LWPolyline bbb/});
    row.focus();
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith({kind: 'change', oid: 'bbb'});
  });

  it('dong dang chon co aria-current, bam lai thi bo chon', async () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <ChangeList
        changes={CHANGES}
        layers={LAYERS}
        owner="o"
        repo="r"
        selection={{kind: 'change', oid: 'aaa'}}
        onSelect={onSelect}
      />,
      '/x/y/commit/h',
    );
    const row = screen.getByRole('button', {name: /Thêm LWPolyline aaa/, current: true});
    expect(row).toBeInTheDocument();
    await user.click(row);
    expect(onSelect).toHaveBeenCalledWith(null);
  });
});

describe('CommitsPage phan trang (fetch gia 2 trang)', () => {
  it('tai them noi them, khong trung', async () => {
    const page1 = {
      items: [
        {hash: 'h3', parents: ['h2'], author: {id: 1, name: 'a'}, message: 'ba', time: '2026-10-29T03:00:00Z'},
        {hash: 'h2', parents: ['h1'], author: {id: 1, name: 'a'}, message: 'hai', time: '2026-10-29T02:00:00Z'},
      ],
      nextBefore: 'h2',
    };
    const page2 = {
      items: [
        {hash: 'h1', parents: [], author: {id: 1, name: 'a'}, message: 'mot', time: '2026-10-29T01:00:00Z'},
      ],
      nextBefore: null,
    };
    mockFetch([
      {match: url => url.endsWith('/api/v1/me'), status: 200, body: {id: 1, login: 'a', kind: 'user'}},
      {
        match: url => url.includes('/api/v1/repos/o/r') && !url.includes('/commits'),
        status: 200,
        body: {
          id: 1, owner: {id: 1, login: 'o', kind: 'user'}, name: 'r', visibility: 'private',
          defaultBranch: 'main', units: 'm',
        },
      },
      {match: url => url.includes('/branches'), status: 200, body: [{name: 'main', commit: page1.items[0], isDefault: true}]},
      {
        match: url => url.includes('/commits?') && !url.includes('before='),
        status: 200,
        body: page1,
      },
      {
        match: url => url.includes('before=h2'),
        status: 200,
        body: page2,
      },
      {match: url => url.includes('/layers'), status: 200, body: []},
    ]);
    render(
      <QueryClientProvider client={testQueryClient()}>
        <ColorModeProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={['/o/r/commits/main']}>
              <Routes>
                <Route path="/:owner/:repo/commits/:branch" element={<CommitsPage />} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </ColorModeProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText('ba')).toBeInTheDocument();
    expect(screen.getByText('hai')).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Tải thêm'}));
    expect(await screen.findByText('mot')).toBeInTheDocument();
    // Khong trung: moi message dung mot lien ket.
    expect(screen.getAllByRole('link', {name: 'ba'})).toHaveLength(1);
    expect(screen.queryByRole('button', {name: 'Tải thêm'})).not.toBeInTheDocument();
    expect(screen.getByText(/Hết lịch sử \(3 commit\)/)).toBeInTheDocument();
  });
});

import {screen, within} from '@testing-library/react';
import {matchRoutes, Route, Routes} from 'react-router-dom';
import {describe, expect, it} from 'vitest';

import {appRoutes} from './App';
import {CommitRow} from './components/CommitRow';
import {ForeignLayersLabel, ForeignLayersNotice, unionForeignLayers} from './components/ForeignLayersLabel';
import {LayerOwnersPage, parseOwners} from './pages/repoSettings/LayerOwnersPage';
import {mockFetch, renderWithProviders, user} from './testing';

const REPO = {
  id: 1,
  owner: {id: 1, login: 'mo', kind: 'user'},
  name: 'dr',
  visibility: 'private',
  defaultBranch: 'main',
  units: 'm',
  myPermission: 'admin',
};

describe('ForeignLayersLabel (P7-05)', () => {
  it('co layer thi hien chu canh bao, khong co thi khong hien gi', () => {
    const {container, rerender} = renderWithProviders(<ForeignLayersLabel layers={['THIET_KE', 'HIEN_TRANG_NHA']} />);
    expect(screen.getByText(/Sửa layer của đội khác: THIET_KE, HIEN_TRANG_NHA/)).toBeInTheDocument();
    rerender(<ForeignLayersLabel layers={[]} />);
    expect(container.textContent ?? '').not.toContain('đội khác');
  });

  it('gop layer cua nhieu commit, bo trung, sap xep', () => {
    expect(unionForeignLayers([{foreignLayers: ['B', 'A']}, {foreignLayers: ['A']}, {}])).toEqual(['A', 'B']);
  });

  it('khoi canh bao cua PR noi ro van merge duoc', () => {
    renderWithProviders(<ForeignLayersNotice layers={['THIET_KE']} />);
    const note = screen.getByRole('note');
    expect(within(note).getByText(/THIET_KE/)).toBeInTheDocument();
    expect(within(note).getByText(/vẫn merge được/)).toBeInTheDocument();
  });

  it('dong commit trong danh sach hien nhan khi co co', () => {
    const commit = {
      hash: 'a'.repeat(64),
      parents: [],
      author: {id: 1, name: 'An', login: 'an'},
      message: 'Sửa thiết kế',
      time: '2026-11-25T00:00:00Z',
      foreignLayers: ['THIET_KE'],
    };
    renderWithProviders(<CommitRow owner="mo" repo="dr" commit={commit} />);
    expect(screen.getByText(/Sửa layer của đội khác: THIET_KE/)).toBeInTheDocument();
  });
});

describe('parseOwners', () => {
  it('tach nguoi va team, bo @ va khoang trang', () => {
    expect(parseOwners('an, @binh; team:doi-a  ')).toEqual([
      {kind: 'user', login: 'an'},
      {kind: 'user', login: 'binh'},
      {kind: 'team', slug: 'doi-a'},
    ]);
    expect(parseOwners(' , team: ')).toEqual([]);
  });
});

describe('route cai dat layer', () => {
  it('/:owner/:repo/settings/layers co route rieng, truoc /:owner', () => {
    const paths = (matchRoutes(appRoutes, '/mo/dr/settings/layers') ?? []).map(m => (m.route as {path?: string}).path);
    expect(paths).toContain('/:owner/:repo/settings/layers');
    expect(paths).not.toContain('/:owner');
  });
});

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/:owner/:repo/settings/layers" element={<LayerOwnersPage />} />
    </Routes>,
    '/mo/dr/settings/layers',
  );
}

describe('LayerOwnersPage', () => {
  function routes(permission: string, rules: unknown[]) {
    return [
      {match: (u: string) => u.endsWith('/api/v1/me'), status: 200, body: {id: 1, login: 'mo', kind: 'user', isSiteAdmin: false}},
      {match: (u: string) => u.endsWith('/api/v1/repos/mo/dr'), status: 200, body: {...REPO, myPermission: permission}},
      {
        match: (u: string) => u.endsWith('/api/v1/repos/mo/dr/permission'),
        status: 200,
        body: {permission, sources: []},
      },
      {match: (u: string) => u.endsWith('/api/v1/repos/mo/dr/layer-owners'), status: 200, body: rules},
    ];
  }

  it('khong phai Admin thi khong co quyen, khong goi API quy tac', async () => {
    const calls = mockFetch(routes('write', []));
    renderPage();
    expect(await screen.findByText('Không có quyền')).toBeInTheDocument();
    expect(calls.some(c => c.includes('layer-owners'))).toBe(false);
  });

  it('Admin thay danh sach quy tac, chu la nguoi hoac team', async () => {
    mockFetch(
      routes('admin', [
        {pattern: 'HIEN_TRANG_*', owners: [{kind: 'user', id: 2, name: 'an'}]},
        {pattern: 'THIET_KE', owners: [{kind: 'team', id: 3, name: 'doi-binh'}]},
      ]),
    );
    renderPage();
    expect(await screen.findByText('HIEN_TRANG_*')).toBeInTheDocument();
    expect(screen.getByText('an')).toBeInTheDocument();
    expect(screen.getByText('team:doi-binh')).toBeInTheDocument();
    expect(screen.getByText(/push và merge vẫn luôn được phép/)).toBeInTheDocument();
  });

  it('rong thi bao rong; luu thieu chu thi bao loi tai cho, khong goi PUT', async () => {
    const calls = mockFetch(routes('admin', []));
    renderPage();
    expect(await screen.findByText('Chưa có layer nào được gán chủ')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Layer hoặc mẫu'), 'THIET_KE');
    await user.click(screen.getByRole('button', {name: 'Lưu quy tắc'}));
    expect(await screen.findByText(/ít nhất một chủ/)).toBeInTheDocument();
    expect(calls.some(c => c.startsWith('PUT'))).toBe(false);
  });
});

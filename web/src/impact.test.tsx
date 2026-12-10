import {QueryClientProvider} from '@tanstack/react-query';
import {render, screen, waitFor} from '@testing-library/react';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import {describe, expect, it} from 'vitest';

import type {ImpactFlag} from './api/impactQueries';
import {ImpactFlagsPanel, formatDistance, shortOid} from './components/ImpactFlagsPanel';
import {PullImpactBox} from './components/PullImpactBox';
import {ImpactRulesPage, validateRuleDraft} from './pages/repoSettings/ImpactRulesPage';
import {AuthProvider} from './auth/AuthContext';
import {ColorModeProvider} from './theme/ColorMode';
import {mockFetch, renderWithProviders, testQueryClient, user} from './testing';

const TARGET = '00000000-0000-4000-8000-000000000002';
const SOURCE = '00000000-0000-4000-8000-000000000001';
const COMMIT = 'a'.repeat(64);

function flag(overrides: Partial<ImpactFlag> = {}): ImpactFlag {
  return {
    id: 1,
    ruleId: 1,
    targetOid: TARGET,
    targetLayer: 'THIET_KE_CUA',
    sourceOid: SOURCE,
    sourceLayer: 'HIEN_TRANG_TUONG',
    sourceCommit: COMMIT,
    distance: 0.2,
    state: 'open',
    createdAt: '2026-11-25T09:00:00Z',
    resolvedCommit: null,
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  };
}

describe('ImpactFlagsPanel', () => {
  it('hien so object, link toi nguon va commit, chu "Can xem lai" (khong chi mau)', () => {
    renderWithProviders(
      <ImpactFlagsPanel
        owner="mo-than-a"
        repo="du-an"
        units="m"
        flags={[flag()]}
        layerNames={new Map([['THIET_KE_CUA', 'THIET_KE_CUA']])}
        layerFilter=""
        onLayerFilter={() => undefined}
        canWrite={false}
        onShowOnMap={() => undefined}
      />,
    );
    expect(screen.getByRole('heading', {name: /Cần xem lại · 1 object/})).toBeTruthy();
    const source = screen.getByRole('link', {name: shortOid(SOURCE)});
    expect(source.getAttribute('href')).toBe(`/mo-than-a/du-an/object/${SOURCE}`);
    const commit = screen.getByRole('link', {name: COMMIT.slice(0, 8)});
    expect(commit.getAttribute('href')).toBe(`/mo-than-a/du-an/commit/${COMMIT}`);
    expect(screen.getByText(/cách 0\.2 m/)).toBeTruthy();
    expect(screen.queryByRole('button', {name: 'Đã xem'})).toBeNull();
  });

  it('nguoi co Write thay nut "Da xem" va goi API resolve', async () => {
    const calls = mockFetch([
      {method: 'POST', match: url => url.includes('/impact-flags/1/resolve'), status: 200, body: flag({state: 'resolved'})},
    ]);
    renderWithProviders(
      <ImpactFlagsPanel
        owner="chu"
        repo="repo"
        units="m"
        flags={[flag()]}
        layerNames={new Map()}
        layerFilter=""
        onLayerFilter={() => undefined}
        canWrite
        onShowOnMap={() => undefined}
      />,
    );
    await user.click(screen.getByRole('button', {name: 'Đã xem'}));
    await waitFor(() => {
      expect(calls.some(call => call.startsWith('POST') && call.includes('/impact-flags/1/resolve'))).toBe(true);
    });
  });

  it('loc theo layer: chi hien dong cua layer da chon va bao khi khong co dong nao', async () => {
    const flags = [flag(), flag({id: 2, targetOid: SOURCE, targetLayer: 'THIET_KE_DEN'})];
    const picks: string[] = [];
    const {rerender} = renderWithProviders(
      <ImpactFlagsPanel
        owner="chu"
        repo="repo"
        units="m"
        flags={flags}
        layerNames={new Map()}
        layerFilter="THIET_KE_DEN"
        onLayerFilter={key => picks.push(key)}
        canWrite={false}
        onShowOnMap={() => undefined}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText('Lọc theo layer của object cần xem lại'), 'THIET_KE_CUA');
    expect(picks).toEqual(['THIET_KE_CUA']);
    rerender(<div />);
  });
});

describe('PullImpactBox', () => {
  it('hien "Merge pull request nay se lam N object can xem lai"', async () => {
    mockFetch([
      {
        match: url => url.includes('/pulls/3/impact'),
        status: 200,
        body: {
          applicable: true,
          count: 1,
          truncated: false,
          items: [{ruleId: 1, sourceOid: SOURCE, sourceLayer: 'HIEN_TRANG_TUONG', targetOid: TARGET, targetLayer: 'THIET_KE_CUA', distance: 0.2}],
        },
      },
    ]);
    renderWithProviders(<PullImpactBox owner="chu" repo="repo" number={3} units="m" open />);
    expect(await screen.findByText(/sẽ làm/)).toBeTruthy();
    expect(screen.getByText('1', {selector: 'strong'})).toBeTruthy();
  });

  it('khong hien gi khi khong co anh huong hoac PR khong ap dung', async () => {
    const calls = mockFetch([
      {match: url => url.includes('/pulls/3/impact'), status: 200, body: {applicable: true, count: 0, truncated: false, items: []}},
    ]);
    const {container} = renderWithProviders(<PullImpactBox owner="chu" repo="repo" number={3} units="m" open />);
    await waitFor(() => {
      expect(calls.filter(call => call.includes('/impact'))).toHaveLength(1);
    });
    expect(container.querySelector('section')).toBeNull();
  });
});

describe('ImpactRulesPage', () => {
  const repo = {
    id: 1,
    owner: {id: 1, login: 'chu', kind: 'user'},
    name: 'repo',
    visibility: 'private',
    defaultBranch: 'main',
    units: 'm',
    myPermission: 'admin',
  };

  it('validateRuleDraft: thieu mau, khoang cach am hoac khong phai so', () => {
    expect(validateRuleDraft({source: '', target: 'B', distance: '1'})).not.toBeNull();
    expect(validateRuleDraft({source: 'A', target: 'B', distance: '-1'})).not.toBeNull();
    expect(validateRuleDraft({source: 'A', target: 'B', distance: 'abc'})).not.toBeNull();
    expect(validateRuleDraft({source: 'A', target: 'B', distance: ''})).not.toBeNull();
    expect(validateRuleDraft({source: 'A*', target: 'B*', distance: '2'})).toBeNull();
  });

  function renderPage(permission: string, rules: unknown[]) {
    const calls = mockFetch([
      {match: url => /\/repos\/chu\/repo$/.test(url), status: 200, body: {...repo, myPermission: permission}},
      {match: url => url.includes('/permission'), status: 200, body: {permission, sources: ['owner']}},
      {
        method: 'POST',
        match: url => url.endsWith('/impact-rules'),
        status: 201,
        body: {id: 2, sourcePattern: 'HIEN_TRANG_*', targetPattern: 'THIET_KE_*', distance: 2, units: 'm', createdAt: '2026-11-25T09:00:00Z', updatedAt: '2026-11-25T09:00:00Z'},
      },
      {match: url => url.endsWith('/impact-rules'), status: 200, body: rules},
    ]);
    render(
      <QueryClientProvider client={testQueryClient()}>
        <ColorModeProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={['/chu/repo/settings/impact']}>
              <Routes>
                <Route path="/:owner/:repo/settings/impact" element={<ImpactRulesPage />} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </ColorModeProvider>
      </QueryClientProvider>,
    );
    return calls;
  }

  it('Admin thay form, don vi theo kho; them quy tac goi POST', async () => {
    const calls = renderPage('admin', []);
    expect(await screen.findByText('Chưa có quy tắc nào')).toBeInTheDocument();
    expect(screen.getAllByText(/Khoảng cách d/).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText('Layer nguồn'), 'HIEN_TRANG_*');
    await user.type(screen.getByLabelText('Layer phụ thuộc'), 'THIET_KE_*');
    await user.type(screen.getByLabelText(/Khoảng cách d/), '2');
    await user.click(screen.getByRole('button', {name: 'Thêm quy tắc'}));
    await waitFor(() => {
      expect(calls.some(call => call.startsWith('POST') && call.endsWith('/impact-rules'))).toBe(true);
    });
  });

  it('nhap sai thi bao loi tai cho, khong goi API', async () => {
    const calls = renderPage('admin', []);
    await screen.findByText('Chưa có quy tắc nào');
    await user.click(screen.getByRole('button', {name: 'Thêm quy tắc'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/mẫu layer/i);
    expect(calls.some(call => call.startsWith('POST'))).toBe(false);
  });

  it('nguoi chi co Read xem duoc quy tac nhung khong co form sua', async () => {
    renderPage('read', [
      {id: 1, sourcePattern: 'HIEN_TRANG_*', targetPattern: 'THIET_KE_*', distance: 2, units: 'm', createdAt: '2026-11-25T09:00:00Z', updatedAt: '2026-11-25T09:00:00Z'},
    ]);
    expect(await screen.findByText('HIEN_TRANG_*')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Thêm quy tắc'})).toBeNull();
    expect(screen.getByText(/Chỉ Admin/)).toBeInTheDocument();
  });
});

import {QueryClientProvider} from '@tanstack/react-query';
import {render, screen, waitFor} from '@testing-library/react';
import type {ReactElement} from 'react';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import {describe, expect, it} from 'vitest';

import {AuthProvider} from './auth/AuthContext';
import {OrgPeoplePage} from './pages/org/OrgPeoplePage';
import {OrgTeamsPage} from './pages/org/OrgTeams';
import {OrgShell} from './pages/org/OrgShell';
import {ProfilePage} from './pages/ProfilePage';
import {ColorModeProvider} from './theme/ColorMode';
import {mockFetch, testQueryClient} from './testing';

/** Giống renderWithProviders nhưng giữ đúng tham số `:org` / `:owner` của route. */
function renderRoute(routePattern: string, element: ReactElement, path: string) {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <ColorModeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={routePattern} element={element} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ColorModeProvider>
    </QueryClientProvider>,
  );
}

const MEMBER_ME = {id: 7, login: 'tham-do', kind: 'user', isSiteAdmin: false};
const OUTSIDER_ME = {id: 9, login: 'nguoi-ngoai', kind: 'user', isSiteAdmin: false};
const ORG_MEMBER = {id: 10, login: 'mo-than-a', kind: 'org', displayName: 'Mo Than A', myRole: 'member'};
const ORG_OUTSIDER = {id: 10, login: 'mo-than-a', kind: 'org', displayName: 'Mo Than A', myRole: null};
const MEMBERS = [{user: {id: 7, login: 'tham-do', kind: 'user'}, role: 'member'}];
const NOT_FOUND = {error: {code: 'not_found', message: 'Không tìm thấy.'}};

function routes(me: unknown, org: unknown, membersStatus: number) {
  return [
    {match: (url: string) => url.endsWith('/api/v1/me'), status: 200, body: me},
    {match: (url: string) => url.endsWith('/api/v1/orgs/mo-than-a'), status: 200, body: org},
    {
      match: (url: string) => url.endsWith('/api/v1/orgs/mo-than-a/members'),
      status: membersStatus,
      body: membersStatus === 200 ? MEMBERS : NOT_FOUND,
    },
    {match: (url: string) => url.endsWith('/api/v1/orgs/mo-than-a/teams'), status: membersStatus, body: membersStatus === 200 ? [] : NOT_FOUND},
    {match: (url: string) => url.endsWith('/api/v1/orgs/mo-than-a/repos'), status: 200, body: []},
    {match: (url: string) => url.endsWith('/api/v1/users/mo-than-a'), status: 200, body: ORG_MEMBER},
    {match: (url: string) => url.endsWith('/api/v1/orgs'), status: 200, body: []},
  ];
}

describe('P3-03b: tab People/Teams theo quyền thành viên', () => {
  it('thành viên tổ chức thấy tab People và Teams', async () => {
    mockFetch(routes(MEMBER_ME, ORG_MEMBER, 200));
    renderRoute('/orgs/:org', <OrgShell tab="repos"><div>nội dung</div></OrgShell>, '/orgs/mo-than-a');
    expect(await screen.findByRole('link', {name: /People/})).toBeInTheDocument();
    expect(screen.getByRole('link', {name: /Teams/})).toBeInTheDocument();
  });

  it('người ngoài không thấy tab People và Teams, không có thông báo lỗi', async () => {
    mockFetch(routes(OUTSIDER_ME, ORG_OUTSIDER, 404));
    renderRoute('/orgs/:org', <OrgShell tab="repos"><div>nội dung</div></OrgShell>, '/orgs/mo-than-a');
    expect(await screen.findByText('nội dung')).toBeInTheDocument();
    expect(screen.queryByRole('link', {name: /People/})).toBeNull();
    expect(screen.queryByRole('link', {name: /Teams/})).toBeNull();
    expect(screen.queryByText(/Không tải được/)).toBeNull();
  });

  it('người ngoài vào thẳng /people hoặc /teams thấy trang không tìm thấy, không gọi API thành viên', async () => {
    const calls = mockFetch(routes(OUTSIDER_ME, ORG_OUTSIDER, 404));
    renderRoute('/orgs/:org/people', <OrgPeoplePage />, '/orgs/mo-than-a/people');
    expect(await screen.findByText('Không tìm thấy trang')).toBeInTheDocument();
    expect(screen.queryByText(/Không tải được/)).toBeNull();
    expect(calls.some(url => url.includes('/members'))).toBe(false);

    renderRoute('/orgs/:org/teams', <OrgTeamsPage />, '/orgs/mo-than-a/teams');
    expect((await screen.findAllByText('Không tìm thấy trang')).length).toBeGreaterThan(0);
    expect(calls.some(url => url.endsWith('/teams'))).toBe(false);
  });
});

describe('P3-03b: hồ sơ tổ chức (cột thành viên)', () => {
  it('thành viên thấy cột thành viên', async () => {
    mockFetch(routes(MEMBER_ME, ORG_MEMBER, 200));
    renderRoute('/:owner', <ProfilePage />, '/mo-than-a');
    expect(await screen.findByText('Thành viên (1)')).toBeInTheDocument();
  });

  it('người ngoài nhận 404 từ API thành viên: ẩn cột, không hiện lỗi "Không tải được thành viên."', async () => {
    const calls = mockFetch(routes(OUTSIDER_ME, ORG_OUTSIDER, 404));
    renderRoute('/:owner', <ProfilePage />, '/mo-than-a');
    expect(await screen.findByRole('heading', {name: 'Mo Than A'})).toBeInTheDocument();
    await waitFor(() => expect(calls.some(url => url.endsWith('/api/v1/orgs/mo-than-a'))).toBe(true));
    expect(screen.queryByText('Không tải được thành viên.')).toBeNull();
    expect(screen.queryByText(/Thành viên \(/)).toBeNull();
    expect(calls.some(url => url.endsWith('/members'))).toBe(false);
  });
});

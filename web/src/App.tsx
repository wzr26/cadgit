import {createBrowserRouter, Navigate, Outlet, RouterProvider} from 'react-router-dom';

import {AuthProvider} from './auth/AuthContext';
import {RequireAuth} from './auth/RequireAuth';
import {PageShell} from './components/AppHeader';
import {BranchesPage} from './pages/BranchesPage';
import {PullPage} from './pages/pulls/PullPage';
import {PullsPage} from './pages/pulls/PullsPage';
import {CommitPage} from './pages/CommitPage';
import {CommitsPage} from './pages/CommitsPage';
import {ComparePage} from './pages/ComparePage';
import {DashboardPage} from './pages/DashboardPage';
import {LoginPage} from './pages/LoginPage';
import {NewRepoPage} from './pages/NewRepoPage';
import {NotFoundPage} from './pages/NotFoundPage';
import {NotificationsPage} from './pages/NotificationsPage';
import {ObjectHistoryPage} from './pages/ObjectHistoryPage';
import {ActivityPage} from './pages/ActivityPage';
import {AdminUsersPage} from './pages/admin/UsersPage';
import {AccountConnectionsPage} from './pages/account/AccountConnectionsPage';
import {AccountEmailsPage} from './pages/account/AccountEmailsPage';
import {AccountProfilePage} from './pages/account/AccountProfilePage';
import {AccountSecurityPage} from './pages/account/AccountSecurityPage';
import {AccountSettingsShell} from './pages/account/AccountSettingsShell';
import {ForgotPasswordPage, ResetPasswordPage} from './pages/PasswordPages';
import {LegalDocPage} from './pages/LegalDocPage';
import {OAuthCompletePage} from './pages/OAuthCompletePage';
import {BranchesSettings} from './pages/repoSettings/BranchesSettings';
import {ImpactRulesPage} from './pages/repoSettings/ImpactRulesPage';
import {RepoAccessPage} from './pages/repoSettings/RepoAccessPage';
import {LayerOwnersPage} from './pages/repoSettings/LayerOwnersPage';
import {RepoSettingsPage} from './pages/repoSettings/RepoSettingsPage';
import {SignupPage} from './pages/SignupPage';
import {TokensPage} from './pages/TokensPage';
import {VerifyEmailPage} from './pages/VerifyEmailPage';
import {OrgNewPage, OrgReposTab} from './pages/org/OrgPages';
import {OrgPeoplePage} from './pages/org/OrgPeoplePage';
import {OrgSettingsPage} from './pages/org/OrgSettingsPage';
import {OrgShell} from './pages/org/OrgShell';
import {OrgTeamPage, OrgTeamsPage} from './pages/org/OrgTeams';
import {ProfilePage} from './pages/ProfilePage';
import {RepoPage} from './pages/RepoPage';
import {MapViewerLandingPage, MapViewerPage} from './pages/MapViewerPage';
import {MapStylesPage} from './pages/MapStylesPage';

function OrgShellWrap({tab, children}: {tab: 'repos' | 'people' | 'teams' | 'settings'; children: React.ReactNode}) {
  return <OrgShell tab={tab}>{children}</OrgShell>;
}

function Shell() {
  if (window.location.port === '3100') return <Outlet />;
  return (
    <PageShell>
      <Outlet />
    </PageShell>
  );
}

function HomePage() {
  return window.location.port === '3100' ? <MapViewerLandingPage /> : <RequireAuth><DashboardPage /></RequireAuth>;
}

export const appRoutes = [
  {path: '/viewer/:owner/:repo/styles', element: <MapStylesPage />},
  {path: '/viewer/:owner/:repo', element: <MapViewerPage />},
  {
    element: <Shell />,
    children: [
      {path: '/login', element: <LoginPage />},
      {path: '/signup', element: <SignupPage />},
      {path: '/signup/oauth', element: <OAuthCompletePage />},
      {path: '/verify-email', element: <VerifyEmailPage />},
      {path: '/password/forgot', element: <ForgotPasswordPage />},
      {path: '/password/reset', element: <ResetPasswordPage />},
      {path: '/terms', element: <LegalDocPage kind="terms" />},
      {path: '/privacy', element: <LegalDocPage kind="privacy" />},
      {path: '/legal/terms', element: <Navigate to="/terms" replace />},
      {path: '/legal/privacy', element: <Navigate to="/privacy" replace />},
      {
        path: '/',
        element: <HomePage />,
      },
      {path: '/notifications', element: <RequireAuth><NotificationsPage /></RequireAuth>},
      {
        path: '/new',
        element: (
          <RequireAuth>
            <NewRepoPage />
          </RequireAuth>
        ),
      },
      // Trang repo xem được khi chưa đăng nhập với repo public (giống GitHub);
      // repo private mà không có quyền thì server trả 404.
      {path: '/:owner/:repo', element: <RepoPage />},
      {path: '/:owner/:repo/tree/:branch', element: <RepoPage />},
      {path: '/:owner/:repo/map-styles', element: <MapStylesPage />},
      {path: '/:owner/:repo/commits/:branch', element: <CommitsPage />},
      {path: '/:owner/:repo/commit/:hash', element: <CommitPage />},
      {path: '/:owner/:repo/branches', element: <BranchesPage />},
      {path: '/:owner/:repo/compare/:range', element: <ComparePage />},
      {path: '/:owner/:repo/pulls', element: <PullsPage />},
      {path: '/:owner/:repo/pull/:number', element: <PullPage />},
      {path: '/:owner/:repo/object/:oid', element: <ObjectHistoryPage />},
      {path: '/:owner/:repo/activity', element: <ActivityPage />},
      {path: '/:owner/:repo/settings', element: <RepoSettingsPage />},
      {path: '/:owner/:repo/settings/access', element: <RepoAccessPage />},
      {path: '/:owner/:repo/settings/branches', element: <BranchesSettings />},
      {path: '/:owner/:repo/settings/impact', element: <ImpactRulesPage />},
      {path: '/:owner/:repo/settings/layers', element: <LayerOwnersPage />},
      {path: '/settings/tokens', element: <RequireAuth><TokensPage /></RequireAuth>},
      {
        path: '/settings',
        element: <RequireAuth><AccountSettingsShell /></RequireAuth>,
        children: [
          {path: 'profile', element: <AccountProfilePage />},
          {path: 'emails', element: <AccountEmailsPage />},
          {path: 'security', element: <AccountSecurityPage />},
          {path: 'connections', element: <AccountConnectionsPage />},
        ],
      },
      {path: '/admin/users', element: <RequireAuth><AdminUsersPage /></RequireAuth>},
      {path: '/orgs/new', element: <RequireAuth><OrgNewPage /></RequireAuth>},
      {path: '/orgs/:org', element: <OrgShellWrap tab="repos"><OrgReposTab /></OrgShellWrap>},
      {path: '/orgs/:org/people', element: <OrgPeoplePage />},
      {path: '/orgs/:org/teams', element: <OrgTeamsPage />},
      {path: '/orgs/:org/teams/:slug', element: <OrgTeamPage />},
      {path: '/orgs/:org/settings', element: <OrgSettingsPage />},
      // Trang hồ sơ `/:owner` (P6-11, đặt sau mọi route cố định để không đè):
      // người dùng và tổ chức dùng chung; `/orgs/:org` cũ vẫn chạy.
      {path: '/:owner', element: <ProfilePage />},
      {path: '*', element: <NotFoundPage />},
    ],
  },
];

const router = createBrowserRouter(appRoutes);

export function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}

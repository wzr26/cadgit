import {GearIcon, OrganizationIcon, PeopleIcon, PersonIcon, RepoIcon} from '@primer/octicons-react';
import {Box, Heading, Label, Text, UnderlineNav} from '@primer/react';
import {Link, useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useOrg} from '../../api/queries';
import {useAuth} from '../../auth/AuthContext';
import {Avatar} from '../../components/Avatar';
import {ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {NotFoundPage} from '../NotFoundPage';

/**
 * Thành viên và team của tổ chức chỉ dành cho thành viên tổ chức hoặc site
 * admin (server trả 404 cho người khác, xem P3-03a). Dùng chung cho web để
 * không gọi các API đó khi biết chắc sẽ bị 404.
 */
export function canSeeOrgMembers(org: {myRole?: string | null} | undefined, me: {isSiteAdmin?: boolean} | null | undefined): boolean {
  return (org?.myRole ?? null) !== null || me?.isSiteAdmin === true;
}

/**
 * Khung trang tổ chức: danh tính + tab Repositories/People/Teams/Settings
 * (Settings chỉ Owner thấy; site admin không phải Owner vẫn dùng được nhưng
 * có nhãn "Site admin" rõ ràng). Người ngoài chỉ thấy Repositories (giống
 * GitHub); vào thẳng URL People/Teams thì hiện trang không tìm thấy.
 */
export function OrgShell({tab, children}: {tab: 'repos' | 'people' | 'teams' | 'settings'; children: React.ReactNode}) {
  const params = useParams();
  const orgLogin = params.org ?? params.owner ?? '';
  const {me} = useAuth();
  const orgQuery = useOrg(orgLogin);

  if (orgQuery.isLoading) return <LoadingState label="Đang tải tổ chức…" />;
  if (orgQuery.isError) {
    const error = orgQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return <NoAccessState title="Không tìm thấy tổ chức" />;
    }
    return (
      <ErrorState
        message="Không tải được tổ chức."
        onRetry={() => {
          void orgQuery.refetch();
        }}
      />
    );
  }
  const org = orgQuery.data;
  if (org === undefined) return <LoadingState label="Đang tải tổ chức…" />;

  const myRole = org.myRole ?? null;
  const isOwner = myRole === 'owner';
  const isSiteAdmin = me?.isSiteAdmin === true;
  const canSeeMembers = canSeeOrgMembers(org, me);

  if (!canSeeMembers && (tab === 'people' || tab === 'teams')) return <NotFoundPage />;

  return (
    <Box>
      <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mb: 1}}>
        <Avatar login={org.login} kind="org" size={32} />
        <Box>
          <Heading as="h1" sx={{fontSize: 4, fontWeight: '600'}}>
            {org.displayName ?? org.login}
          </Heading>
          <Text sx={{color: 'fg.muted', fontSize: 1}}>{org.login}</Text>
        </Box>
        {myRole !== null ? (
          <Label variant={isOwner ? 'accent' : 'default'}>{isOwner ? 'Owner' : 'Member'}</Label>
        ) : null}
        {isSiteAdmin && !isOwner ? <Label variant="attention">Site admin</Label> : null}
      </Box>
      {org.description !== undefined && org.description !== null && org.description !== '' ? (
        <Text sx={{color: 'fg.muted', display: 'block', mb: 2}}>{org.description}</Text>
      ) : null}
      <UnderlineNav aria-label="Điều hướng tổ chức" sx={{mt: 2, paddingLeft: 0, '& li:first-child > a': {paddingLeft: 0}}}>
        <UnderlineNav.Item as={Link} to={`/orgs/${org.login}`} aria-current={tab === 'repos' ? 'page' : undefined}>
          <RepoIcon aria-hidden="true" /> Kho bản vẽ
        </UnderlineNav.Item>
        {canSeeMembers ? (
          <UnderlineNav.Item as={Link} to={`/orgs/${org.login}/people`} aria-current={tab === 'people' ? 'page' : undefined}>
            <PersonIcon aria-hidden="true" /> People
          </UnderlineNav.Item>
        ) : null}
        {canSeeMembers ? (
          <UnderlineNav.Item as={Link} to={`/orgs/${org.login}/teams`} aria-current={tab === 'teams' ? 'page' : undefined}>
            <PeopleIcon aria-hidden="true" /> Teams
          </UnderlineNav.Item>
        ) : null}
        {isOwner || isSiteAdmin ? (
          <UnderlineNav.Item as={Link} to={`/orgs/${org.login}/settings`} aria-current={tab === 'settings' ? 'page' : undefined}>
            <GearIcon aria-hidden="true" /> Settings
          </UnderlineNav.Item>
        ) : null}
      </UnderlineNav>
      <Box sx={{py: 3}}>{children}</Box>
    </Box>
  );
}

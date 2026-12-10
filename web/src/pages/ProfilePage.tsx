import {Box, Heading, Text} from '@primer/react';
import {useParams} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useAccount, useMyOrgs, useOrg, useOrgMembers, useOwnerRepos} from '../api/queries';
import {useAuth} from '../auth/AuthContext';
import {Avatar} from '../components/Avatar';
import {RepoList} from '../components/RepoList';
import {EmptyState, ErrorState, LoadingState} from '../components/states';
import {OrgReposTab} from './org/OrgPages';
import {OrgShell, canSeeOrgMembers} from './org/OrgShell';
import {NotFoundPage} from './NotFoundPage';

/** Cột phải hồ sơ tổ chức: số thành viên và avatar thành viên. */
function OrgMembersSide({orgLogin}: {orgLogin: string}) {
  const membersQuery = useOrgMembers(orgLogin);
  if (membersQuery.isLoading) return <LoadingState label="Đang tải thành viên…" />;
  // Người ngoài nhận 404/401 (P3-03a): ẩn cả khối, không hiện lỗi.
  if (membersQuery.isError && membersQuery.error instanceof ApiError && (membersQuery.error.status === 404 || membersQuery.error.status === 401)) {
    return null;
  }
  if (membersQuery.isError || membersQuery.data === undefined) {
    return (
      <ErrorState
        message="Không tải được thành viên."
        onRetry={() => {
          void membersQuery.refetch();
        }}
      />
    );
  }
  const members = membersQuery.data;
  return (
    <Box>
      <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
        Thành viên ({members.length})
      </Heading>
      {members.length === 0 ? (
        <Text sx={{color: 'fg.muted', fontSize: 1}}>Chưa có thành viên nào.</Text>
      ) : (
        <Box sx={{display: 'flex', gap: 1, flexWrap: 'wrap'}}>
          {members.slice(0, 20).map(member => (
            <Avatar key={member.user.id} login={member.user.login} kind="user" size={32} />
          ))}
        </Box>
      )}
    </Box>
  );
}

/**
 * Trang hồ sơ `/:owner` kiểu GitHub. Tổ chức: đầu trang có avatar vuông, tên,
 * tên hiển thị, tab Repositories/People/Teams/Settings; danh sách repo kiểu
 * GitHub; cột phải là số thành viên và avatar. Người dùng: cột trái có avatar
 * lớn, tên hiển thị, tên đăng nhập, các tổ chức (của chính mình); cột phải là
 * danh sách repo người đó mà người xem thấy được.
 */
export function ProfilePage() {
  const params = useParams();
  const login = params.owner ?? '';
  const {me} = useAuth();
  const accountQuery = useAccount(login);
  const reposQuery = useOwnerRepos(login, accountQuery.isSuccess);
  const myOrgsQuery = useMyOrgs();
  // Chỉ hỏi vai trò khi là tổ chức (người dùng không có /orgs/:login).
  const orgQuery = useOrg(login, accountQuery.data?.kind === 'org');

  if (accountQuery.isLoading) return <LoadingState label="Đang tải hồ sơ…" />;
  if (accountQuery.isError) {
    const error = accountQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return <NotFoundPage />;
    }
    return (
      <ErrorState
        message="Không tải được hồ sơ."
        onRetry={() => {
          void accountQuery.refetch();
        }}
      />
    );
  }
  const account = accountQuery.data;
  if (account === undefined) return <LoadingState label="Đang tải hồ sơ…" />;

  if (account.kind === 'org') {
    return (
      <OrgShell tab="repos">
        <Box
          sx={{
            display: 'flex',
            flexDirection: ['column', 'column', 'row'],
            gap: 4,
            alignItems: 'flex-start',
          }}
        >
          <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
            <OrgReposTab />
          </Box>
          {canSeeOrgMembers(orgQuery.data, me) ? (
            <Box sx={{width: ['100%', '100%', '280px'], flexShrink: 0}}>
              <OrgMembersSide orgLogin={account.login} />
            </Box>
          ) : null}
        </Box>
      </OrgShell>
    );
  }

  const repos = reposQuery.data ?? [];
  const myOrgs = myOrgsQuery.data ?? [];
  const showOrgs = me !== null && me.login.toLowerCase() === login.toLowerCase();

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: ['column', 'column', 'row'],
        gap: 4,
        alignItems: 'flex-start',
      }}
    >
      <Box sx={{width: ['100%', '100%', '280px'], flexShrink: 0}}>
        <Avatar login={account.login} kind="user" size={48} />
        <Heading as="h1" sx={{fontSize: 3, fontWeight: '600', mt: 2}}>
          {account.displayName ?? account.login}
        </Heading>
        <Text sx={{color: 'fg.muted', fontSize: 2, display: 'block'}}>{account.login}</Text>
        {showOrgs ? (
          <Box sx={{mt: 3}}>
            <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
              Tổ chức
            </Heading>
            {myOrgs.length === 0 ? (
              <Text sx={{color: 'fg.muted', fontSize: 1}}>Chưa tham gia tổ chức nào.</Text>
            ) : (
              <Box sx={{display: 'flex', gap: 1, flexWrap: 'wrap'}}>
                {myOrgs.map(org => (
                  <Avatar key={org.login} login={org.login} kind="org" size={32} />
                ))}
              </Box>
            )}
          </Box>
        ) : null}
      </Box>
      <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
        {reposQuery.isLoading ? (
          <LoadingState label="Đang tải kho bản vẽ…" />
        ) : reposQuery.isError ? (
          <ErrorState
            message="Không tải được danh sách kho bản vẽ."
            onRetry={() => {
              void reposQuery.refetch();
            }}
          />
        ) : (
          <RepoList repos={repos} emptyTitle={`${login} chưa có kho bản vẽ nào bạn thấy được`} />
        )}
      </Box>
    </Box>
  );
}

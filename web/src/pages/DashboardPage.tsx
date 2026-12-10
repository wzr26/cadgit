import {useMemo, useState} from 'react';
import {OrganizationIcon, RepoIcon, SearchIcon} from '@primer/octicons-react';
import {Box, Button, Heading, Label, Link, RelativeTime, Text, TextInput} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';
import {useFeed, useMyOrgs, useMyRepos} from '../api/queries';
import {useAuth} from '../auth/AuthContext';
import {Avatar} from '../components/Avatar';
import {EmptyState, ErrorState, LoadingState, NoResultsState, PageHeading} from '../components/states';
import {feedSegments} from '../lib/feedText';

/** Một dòng hoạt động: avatar, câu kiểu GitHub, thời gian tương đối (di chuột thấy giờ đầy đủ). */
function FeedRow({event}: {event: Parameters<typeof feedSegments>[0] & {id: number; at: string}}) {
  const segments = feedSegments(event);
  return (
    <Box sx={{display: 'flex', alignItems: 'baseline', gap: 2, flexWrap: 'wrap'}}>
      <Avatar login={event.actor?.login ?? event.actor?.name ?? 'he-thong'} kind="user" size={20} />
      <Text sx={{fontSize: 1}}>
        {segments.map((segment, index) =>
          segment.to !== undefined ? (
            <Link key={index} as={RouterLink} to={segment.to}>
              {segment.text}
            </Link>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
      </Text>
      <Text sx={{color: 'fg.muted', fontSize: 1}} title={new Date(event.at).toLocaleString('vi-VN')}>
        <RelativeTime datetime={event.at} />
      </Text>
    </Box>
  );
}

/**
 * Dashboard ba cột kiểu GitHub (P6-11): trái là repo (lọc, nút Mới, tối đa 10,
 * "Xem thêm"), giữa là hoạt động gần đây (câu kiểu GitHub, "Tải thêm"), phải
 * là tổ chức + liên kết. Khổ hẹp xếp một cột: hoạt động, repo, tổ chức.
 */
export function DashboardPage() {
  const {me} = useAuth();
  const reposQuery = useMyRepos();
  const orgsQuery = useMyOrgs();
  const feedQuery = useFeed();
  const [filter, setFilter] = useState('');
  const [showAllRepos, setShowAllRepos] = useState(false);

  const needle = filter.trim().toLowerCase();
  const filteredRepos = useMemo(() => {
    const repos = reposQuery.data ?? [];
    if (needle === '') return repos;
    return repos.filter(repo => `${repo.owner.login}/${repo.name}`.toLowerCase().includes(needle));
  }, [filter, reposQuery.data, needle]);
  const listedRepos = showAllRepos ? filteredRepos : filteredRepos.slice(0, 10);

  const feedItems = useMemo(
    () => (feedQuery.data?.pages ?? []).flatMap(page => page.items),
    [feedQuery.data],
  );

  if (reposQuery.isLoading || orgsQuery.isLoading) {
    return <LoadingState label="Đang tải dashboard…" />;
  }
  if (reposQuery.isError || orgsQuery.isError) {
    return (
      <ErrorState
        message="Không tải được dashboard. Hãy kiểm tra mạng rồi thử lại."
        onRetry={() => {
          void reposQuery.refetch();
          void orgsQuery.refetch();
        }}
      />
    );
  }

  const repos = reposQuery.data ?? [];
  const orgs = orgsQuery.data ?? [];

  return (
    <Box>
      <PageHeading
        title={`Chào ${me?.displayName ?? me?.login ?? 'bạn'}!`}
        description="Kho bản vẽ bạn thấy được và tổ chức của bạn."
      />
      {repos.length === 0 ? (
        <EmptyState
          title="Chưa có kho bản vẽ nào"
          description="Tạo kho bản vẽ đầu tiên để quản lý bản vẽ theo phiên bản, rồi tải plugin AutoCAD hoặc CLI để đẩy bản vẽ lên."
          action={{label: 'Tạo kho bản vẽ', href: '/new'}}
        />
      ) : null}
      <Box
        sx={{
          display: 'flex',
          flexDirection: ['column', 'column', 'row'],
          gap: 4,
          alignItems: 'flex-start',
        }}
      >
        <Box sx={{width: ['100%', '100%', '25%'], minWidth: 0, order: [2, 2, 1]}}>
          <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mb: 2}}>
            <Heading as="h2" sx={{fontSize: 2}}>
              Kho bản vẽ của bạn
            </Heading>
            <Box sx={{flexGrow: 1}} />
            <Button as={RouterLink} to="/new" variant="primary" size="small">
              Mới
            </Button>
          </Box>
          <Box sx={{mb: 2}}>
            <TextInput
              leadingVisual={SearchIcon}
              aria-label="Lọc kho bản vẽ theo tên"
              placeholder="Lọc theo tên…"
              value={filter}
              onChange={e => {
                setFilter(e.target.value);
              }}
              block
            />
          </Box>
          {repos.length === 0 && needle === '' ? (
            <Text sx={{color: 'fg.muted', fontSize: 1}}>Tạo kho bản vẽ đầu tiên ở trên để bắt đầu.</Text>
          ) : filteredRepos.length === 0 ? (
            <NoResultsState query={filter.trim()} />
          ) : (
            <Box as="ul" sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}>
              {listedRepos.map(repo => (
                <Box
                  as="li"
                  key={`${repo.owner.login}/${repo.name}`}
                  sx={{p: 2, display: 'flex', alignItems: 'center', gap: 2, borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
                >
                  <Avatar login={repo.owner.login} kind={repo.owner.kind === 'org' ? 'org' : 'user'} size={20} />
                  <Box sx={{minWidth: 0}}>
                    <Link as={RouterLink} to={`/${repo.owner.login}/${repo.name}`} sx={{fontWeight: '600', fontSize: 1}}>
                      {repo.owner.login}/{repo.name}
                    </Link>
                    {repo.description !== undefined && repo.description !== null && repo.description !== '' ? (
                      <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block'}}>{repo.description}</Text>
                    ) : null}
                  </Box>
                  <Box sx={{flexGrow: 1}} />
                  <Label variant={repo.visibility === 'private' ? 'accent' : 'success'} size="small">
                    {repo.visibility === 'private' ? 'Private' : 'Public'}
                  </Label>
                </Box>
              ))}
            </Box>
          )}
          {filteredRepos.length > 10 ? (
            <Button
              variant="invisible"
              size="small"
              sx={{mt: 1}}
              onClick={() => {
                setShowAllRepos(shown => !shown);
              }}
            >
              {showAllRepos ? 'Thu gọn' : `Xem thêm (${filteredRepos.length - 10})`}
            </Button>
          ) : null}
        </Box>
        <Box sx={{width: ['100%', '100%', '50%'], minWidth: 0, order: [1, 1, 2]}}>
          <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
            Hoạt động gần đây
          </Heading>
          {feedQuery.isLoading ? (
            <LoadingState label="Đang tải hoạt động…" />
          ) : feedQuery.isError ? (
            <ErrorState
              message="Không tải được hoạt động."
              onRetry={() => {
                void feedQuery.refetch();
              }}
            />
          ) : feedItems.length === 0 ? (
            <Text sx={{color: 'fg.muted', fontSize: 1}}>Chưa có hoạt động nào ở kho bản vẽ bạn thấy được.</Text>
          ) : (
            <Box
              as="ul"
              sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
            >
              {feedItems.map(event => (
                <Box
                  as="li"
                  key={event.id}
                  sx={{p: 2, borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
                >
                  <FeedRow event={event} />
                </Box>
              ))}
            </Box>
          )}
          {feedQuery.hasNextPage === true ? (
            <Button
              variant="invisible"
              size="small"
              sx={{mt: 1}}
              disabled={feedQuery.isFetchingNextPage}
              onClick={() => {
                void feedQuery.fetchNextPage();
              }}
            >
              {feedQuery.isFetchingNextPage ? 'Đang tải…' : 'Tải thêm'}
            </Button>
          ) : null}
        </Box>
        <Box sx={{width: ['100%', '100%', '25%'], minWidth: 0, order: [3, 3, 3]}}>
          <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
            Tổ chức của bạn
          </Heading>
          {orgs.length === 0 ? (
            <Text sx={{color: 'fg.muted'}}>Bạn chưa tham gia tổ chức nào.</Text>
          ) : (
            <Box as="ul" sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2, mb: 2}}>
              {orgs.map(org => (
                <Box
                  as="li"
                  key={org.login}
                  sx={{p: 2, display: 'flex', alignItems: 'center', gap: 2, borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
                >
                  <Avatar login={org.login} kind="org" size={20} />
                  <Box>
                    <Link as={RouterLink} to={`/${org.login}`} sx={{fontWeight: '600', display: 'block'}}>
                      {org.displayName ?? org.login}
                    </Link>
                    <Text sx={{color: 'fg.muted', fontSize: 1}}>{org.login}</Text>
                  </Box>
                </Box>
              ))}
            </Box>
          )}
          <Box sx={{display: 'flex', flexDirection: 'column', gap: 1}}>
            <Link as={RouterLink} to="/orgs/new" sx={{fontSize: 1}}>
              Tạo tổ chức mới
            </Link>
            <Link as={RouterLink} to="/settings/tokens" sx={{fontSize: 1}}>
              Tokens
            </Link>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

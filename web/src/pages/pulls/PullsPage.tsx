import {GitPullRequestIcon} from '@primer/octicons-react';
import {Box, Button, Heading, Link} from '@primer/react';
import {Link as RouterLink, useParams, useSearchParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useRepo} from '../../api/queries';
import {usePulls, type PullFilter} from '../../api/pullQueries';
import {PullRow} from '../../components/PullRow';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';

const FILTERS: ReadonlyArray<{value: PullFilter; label: string}> = [
  {value: 'open', label: 'Đang mở'},
  {value: 'closed', label: 'Đã đóng'},
  {value: 'merged', label: 'Đã merge'},
];

function parseFilter(value: string | null): PullFilter {
  return value === 'closed' || value === 'merged' || value === 'all' ? value : 'open';
}

/**
 * Danh sách pull request (DESIGN_SYSTEM §7.1). Lọc theo trạng thái qua
 * `?state=`; nút tạo PR đi tới trang so sánh như github.com.
 */
export function PullsPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repoName = params.repo ?? '';
  const [search] = useSearchParams();
  const filter = parseFilter(search.get('state'));

  const repoQuery = useRepo(owner, repoName);
  const pullsQuery = usePulls(owner, repoName, filter, repoQuery.isSuccess);

  if (repoQuery.isLoading) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (repoQuery.isError) {
    const error = repoQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return <NoAccessState title="Không tìm thấy kho bản vẽ" />;
    }
    return (
      <ErrorState
        message="Không tải được kho bản vẽ."
        onRetry={() => {
          void repoQuery.refetch();
        }}
      />
    );
  }
  const data = repoQuery.data;
  if (data === undefined) return <LoadingState label="Đang tải kho bản vẽ…" />;

  const compareTo = `/${owner}/${repoName}/compare/${encodeURIComponent(data.defaultBranch)}...${encodeURIComponent(data.defaultBranch)}`;

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="pulls" />
      <Box sx={{py: 3}}>
        <Box sx={{display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', alignItems: 'center', mb: 3}}>
          <Heading as="h2" sx={{fontSize: 3}}>
            Pull requests
          </Heading>
          <Button as={RouterLink} to={compareTo} variant="primary">
            Tạo pull request
          </Button>
        </Box>
        <Box as="nav" aria-label="Lọc theo trạng thái" sx={{display: 'flex', gap: 3, borderBottomWidth: 1, borderBottomStyle: 'solid', borderColor: 'border.default', mb: 0, pb: 2}}>
          {FILTERS.map(item => {
            const current = item.value === filter;
            return (
              <Link
                key={item.value}
                as={RouterLink}
                to={`?state=${item.value}`}
                aria-current={current ? 'page' : undefined}
                sx={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 1,
                  fontWeight: current ? 'bold' : 'normal',
                  color: current ? 'fg.default' : 'fg.muted',
                  textDecoration: 'none',
                  borderBottomWidth: 2,
                  borderBottomStyle: 'solid',
                  borderColor: current ? 'primer.border.active' : 'transparent',
                  pb: 2,
                  mb: '-9px',
                }}
              >
                <GitPullRequestIcon aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </Box>
        <Box sx={{mt: 3}}>
          {pullsQuery.isLoading ? (
            <LoadingState label="Đang tải pull request…" />
          ) : pullsQuery.isError ? (
            <ErrorState
              message="Không tải được danh sách pull request."
              onRetry={() => {
                void pullsQuery.refetch();
              }}
            />
          ) : (pullsQuery.data ?? []).length === 0 ? (
            <EmptyState
              title={filter === 'open' ? 'Không có pull request đang mở' : 'Không có pull request nào'}
              description="Pull request giúp đề xuất đưa thay đổi từ một nhánh vào nhánh khác. Tạo từ trang so sánh nhánh."
            />
          ) : (
            <Box as="ul" sx={{listStyle: 'none', p: 0, m: 0, borderWidth: 1, borderStyle: 'solid', borderColor: 'border.default', borderRadius: 2}}>
              {(pullsQuery.data ?? []).map(pull => (
                <PullRow key={pull.number} owner={data.owner.login} repo={data.name} pull={pull} />
              ))}
            </Box>
          )}
        </Box>
      </Box>
    </Box>
  );
}

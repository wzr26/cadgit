import {useMemo, useState} from 'react';
import {Box, Button, Heading} from '@primer/react';
import {useParams} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useBranches, useCommits, useLayers, useRepo} from '../api/queries';
import {CommitGraphSlice, ROW_HEIGHT} from '../components/CommitGraph';
import {CommitRow} from '../components/CommitRow';
import {RepoHeader} from '../components/RepoHeader';
import {RepoTabsBar} from '../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../components/states';
import {LayerFilter} from '../components/ChangeList';
import {groupByDay} from '../lib/groupByDay';
import {layoutGraph} from '../lib/layoutGraph';
import {shortBranchName} from '../lib/modelProjection';

const PAGE_SIZE = 30;

/**
 * Trang Commits: lịch sử gom theo ngày, đồ thị nhánh một cột, lọc theo
 * layer, tải thêm bằng `nextBefore` (không cuộn vô hạn).
 */
export function CommitsPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const branchParam = params.branch !== undefined ? decodeURIComponent(params.branch) : null;

  const repoQuery = useRepo(owner, repo);
  const branchesQuery = useBranches(owner, repo, repoQuery.isSuccess);
  const [layer, setLayer] = useState('');

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const defaultBranch = repoQuery.data?.defaultBranch ?? 'main';
  const resolvedBranch = branchParam ?? defaultBranch;

  const commitsQuery = useCommits(
    owner,
    repo,
    {ref: resolvedBranch, layer: layer === '' ? undefined : layer, limit: PAGE_SIZE},
    branchesQuery.isSuccess,
  );

  const layersQuery = useLayers(owner, repo, resolvedBranch, branchesQuery.isSuccess);

  // Mọi hook gọi trước mọi early return (quy tắc React).
  const graphPages = commitsQuery.data?.pages;
  const graph = useMemo(
    () =>
      layoutGraph(
        (graphPages ?? []).flatMap(page => page.items).map(c => ({hash: c.hash, parents: c.parents})),
      ),
    [graphPages],
  );

  if (branchesQuery.isSuccess && branches.length === 0) {
    return <EmptyState title="Chưa có commit nào" description="Kho bản vẽ chưa có nhánh nào." />;
  }
  if (branchesQuery.isLoading) {
    return <LoadingState label="Đang tải nhánh…" />;
  }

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

  const commits = (commitsQuery.data?.pages ?? []).flatMap(page => page.items);
  const groups = groupByDay(commits);
  const hasMore = commitsQuery.hasNextPage;

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="commits" />
      <Box sx={{py: 3}}>
        <Box sx={{display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', mb: 3}}>
          <Heading as="h2" sx={{fontSize: 2}}>
            Commits · {shortBranchName(resolvedBranch)}
          </Heading>
          <Box sx={{flexGrow: 1}} />
          {layersQuery.data !== undefined && layersQuery.data.length > 0 ? (
            <LayerFilter layers={layersQuery.data} value={layer} onChange={setLayer} />
          ) : null}
        </Box>
        {commitsQuery.isLoading ? (
          <LoadingState label="Đang tải commits…" />
        ) : commitsQuery.isError ? (
          <ErrorState
            message="Không tải được lịch sử commit."
            onRetry={() => {
              void commitsQuery.refetch();
            }}
          />
        ) : commits.length === 0 ? (
          <EmptyState
            title={layer === '' ? 'Chưa có commit nào' : 'Không có commit nào đụng tới layer này'}
          />
        ) : (
          <Box>
            {groups.map(group => {
              const start = commits.findIndex(c => c.hash === group.commits[0]?.hash);
              const rows = group.commits.map((c, index) => ({
                hash: c.hash,
                parents: c.parents,
                row: (start === -1 ? 0 : start) + index,
              }));
              return (
                <Box key={group.key} sx={{mb: 3}}>
                  <Heading as="h3" sx={{fontSize: 1, color: 'fg.muted', mb: 1}}>
                    {group.label}
                  </Heading>
                  <Box sx={{display: 'flex', gap: 1, alignItems: 'stretch'}}>
                    <CommitGraphSlice rows={rows} lanes={graph.lanes} edges={graph.edges} maxLane={graph.maxLane} />
                    <Box sx={{flexGrow: 1, minWidth: 0}}>
                      {group.commits.map(commit => (
                        <CommitRow key={commit.hash} owner={data.owner.login} repo={data.name} commit={commit} />
                      ))}
                    </Box>
                  </Box>
                </Box>
              );
            })}
            {hasMore === true ? (
              <Button
                onClick={() => {
                  void commitsQuery.fetchNextPage();
                }}
                disabled={commitsQuery.isFetchingNextPage}
              >
                {commitsQuery.isFetchingNextPage ? 'Đang tải…' : 'Tải thêm'}
              </Button>
            ) : (
              <Box sx={{color: 'fg.muted', fontSize: 1, mt: 2, minHeight: `${ROW_HEIGHT}px`}}>
                Hết lịch sử ({commits.length} commit).
              </Box>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

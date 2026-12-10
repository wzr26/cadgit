import {useMemo, useState} from 'react';
import {Box, Heading, Text} from '@primer/react';
import {useNavigate, useParams} from 'react-router-dom';

import {ApiError, type Change, type DiffGeoJSON} from '../api/client';
import {useBranches, useCompareDiff, useCompareSummary, useLayers, useRepo} from '../api/queries';
import {ChangeList, type ChangeSelection} from '../components/ChangeList';
import {CommitRow} from '../components/CommitRow';
import {CommitGraphSlice} from '../components/CommitGraph';
import {DiffLegend} from '../components/DiffLegend';
import {DiffMap} from '../components/DiffMap';
import {RefPicker} from '../components/RefPicker';
import {RepoHeader} from '../components/RepoHeader';
import {RepoTabsBar} from '../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../components/states';
import {aheadBehindText} from '../lib/aheadBehind';
import {layoutGraph} from '../lib/layoutGraph';
import {splitUrlRange} from '../lib/parseRange';
import {shortBranchName} from '../lib/modelProjection';
import {hasPermissionAtLeast} from '../lib/permissions';
import {OpenPullForm} from '../components/OpenPullForm';

/**
 * Trang Compare (`base...head`, ba chấm = từ tổ tiên chung): hai ô chọn
 * vế, ahead/behind, danh sách commit, diff trên bản đồ + thay đổi. Hai
 * nhánh không liên quan (không tổ tiên chung) thì giải thích rõ.
 */
export function ComparePage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const urlRange = params.range !== undefined ? decodeURIComponent(params.range) : '';
  const navigate = useNavigate();

  const repoQuery = useRepo(owner, repo);
  const branchesQuery = useBranches(owner, repo, repoQuery.isSuccess);
  const [selection, setSelection] = useState<ChangeSelection>(null);

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const defaultBranch = repoQuery.data?.defaultBranch ?? 'main';
  const parsed = splitUrlRange(urlRange);
  // Vế mặc định khi thiếu: nhánh mặc định so với chính nó (trống, hợp lệ).
  const base = parsed?.base ?? defaultBranch;
  const head = parsed?.head ?? defaultBranch;
  const queryRange = `${base}...${head}`;

  const summaryQuery = useCompareSummary(owner, repo, queryRange, repoQuery.isSuccess);
  const diffQuery = useCompareDiff(owner, repo, queryRange, repoQuery.isSuccess);

  const summary = summaryQuery.data;
  const commits = useMemo(() => summary?.commits ?? [], [summary]);
  const layersOfHead = useLayers(owner, repo, head, repoQuery.isSuccess);
  const graph = useMemo(
    () => layoutGraph(commits.map(c => ({hash: c.hash, parents: c.parents}))),
    [summary],
  );
  const changes: Change[] = useMemo(() => summary?.changes ?? [], [summary]);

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

  function applyRange(range: string) {
    setSelection(null);
    navigate(`/${owner}/${repo}/compare/${range}`);
  }

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="branches" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
          So sánh {shortBranchName(base)}...{shortBranchName(head)}
        </Heading>
        <RefPicker
          key={queryRange}
          branches={branches}
          initialBase={base}
          initialHead={head}
          onApply={applyRange}
        />
        {summaryQuery.isLoading || diffQuery.isLoading ? (
          <Box sx={{mt: 3}}>
            <LoadingState label="Đang so sánh…" />
          </Box>
        ) : summaryQuery.isError || summary === undefined ? (
          <Box sx={{mt: 3}}>
            <ErrorState
              message="Không so sánh được (có thể sai tên nhánh hoặc hash)."
              onRetry={() => {
                void summaryQuery.refetch();
                void diffQuery.refetch();
              }}
            />
          </Box>
        ) : summary.mergeBase === null || summary.mergeBase === undefined ? (
          <Box sx={{mt: 3}}>
            <EmptyState
              title="Hai vế không liên quan"
              description="Không tìm thấy tổ tiên chung giữa hai vế nên không so sánh được."
            />
          </Box>
        ) : (
          <Box sx={{mt: 3}}>
            <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
              So từ tổ tiên chung <Text className="mono">{summary.mergeBase.slice(0, 8)}</Text>
              {' · '}
              {aheadBehindText(shortBranchName(head), shortBranchName(base), summary.ahead, summary.behind)}
            </Text>
            {commits.length > 0 && head !== base && hasPermissionAtLeast(data.myPermission, 'write') ? (
              <OpenPullForm
                key={queryRange}
                owner={data.owner.login}
                repo={data.name}
                base={base}
                head={head}
                defaultTitle={commits.length === 1 && commits[0] !== undefined ? firstLine(commits[0].message) : shortBranchName(head)}
              />
            ) : null}
            {commits.length > 0 ? (
              <Box sx={{mb: 3}}>
                <Heading as="h3" sx={{fontSize: 1, mb: 1}}>
                  Commits ({commits.length})
                </Heading>
                <Box sx={{display: 'flex', gap: 1, alignItems: 'stretch'}}>
                  <CommitGraphSlice
                    rows={commits.map((c, index) => ({hash: c.hash, parents: c.parents, row: index}))}
                    lanes={graph.lanes}
                    edges={graph.edges}
                    maxLane={graph.maxLane}
                  />
                  <Box sx={{flexGrow: 1, minWidth: 0}}>
                    {commits.map(commit => (
                      <CommitRow key={commit.hash} owner={data.owner.login} repo={data.name} commit={commit} />
                    ))}
                  </Box>
                </Box>
              </Box>
            ) : null}
            {diffQuery.data !== undefined ? (
              changes.length === 0 ? (
                <EmptyState
                  title="Không có thay đổi"
                  description={`Không có object nào khác nhau giữa ${shortBranchName(base)} và ${shortBranchName(head)}.`}
                />
              ) : (
                <Box>
                  <DiffLegend
                  present={diffKindsOf(diffQuery.data)}
                />
                <Box
                  sx={{
                    display: 'flex',
                    flexDirection: ['column', 'column', 'row'],
                    gap: 3,
                    alignItems: 'flex-start',
                  }}
                >
                  <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
                    <DiffMap diff={diffQuery.data} selection={selection} onSelectChange={setSelection} />
                  </Box>
                  <Box sx={{width: ['100%', '100%', '360px'], flexShrink: 0}}>
                    <Heading as="h3" sx={{fontSize: 1, mb: 2}}>
                      Thay đổi ({changes.length})
                    </Heading>
                    <ChangeList changes={changes} layers={layersOfHead.data ?? []} owner={data.owner.login} repo={data.name} selection={selection} onSelect={setSelection} />
                  </Box>
                </Box>
              </Box>
              )
            ) : null}
          </Box>
        )}
      </Box>
    </Box>
  );
}

function firstLine(message: string): string {
  return message.split('\n')[0] ?? '';
}

function diffKindsOf(diff: DiffGeoJSON) {
  const kinds = new Set<'added' | 'removed' | 'modifiedOld' | 'modifiedNew' | 'moved'>();
  if ((diff.added?.features ?? []).length > 0) kinds.add('added');
  if ((diff.removed?.features ?? []).length > 0) kinds.add('removed');
  if ((diff.modifiedOld?.features ?? []).length > 0) kinds.add('modifiedOld');
  if ((diff.modifiedNew?.features ?? []).length > 0) kinds.add('modifiedNew');
  if ((diff.moved?.features ?? []).length > 0) kinds.add('moved');
  return kinds;
}

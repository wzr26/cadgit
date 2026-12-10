import {useMemo, useState} from 'react';
import {Box, Heading, Text} from '@primer/react';
import {useParams, useSearchParams} from 'react-router-dom';

import {ApiError, type Change, type DiffGeoJSON} from '../../api/client';
import {useCompareDiff, useCompareSummary, useLayers, useMe, useRepo} from '../../api/queries';
import {usePull} from '../../api/pullQueries';
import {ChangeList, type ChangeSelection} from '../../components/ChangeList';
import {CommentBox} from '../../components/CommentBox';
import {CommentThread} from '../../components/CommentThread';
import {CommitGraphSlice} from '../../components/CommitGraph';
import {CommitRow} from '../../components/CommitRow';
import {DiffLegend} from '../../components/DiffLegend';
import {DiffMap} from '../../components/DiffMap';
import {ForeignLayersNotice, unionForeignLayers} from '../../components/ForeignLayersLabel';
import {MergeBox} from '../../components/MergeBox';
import {PullImpactBox} from '../../components/PullImpactBox';
import {PullStateBadge} from '../../components/PullStateBadge';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabs} from '../../components/RepoTabs';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {hasPermissionAtLeast} from '../../lib/permissions';
import {layoutGraph} from '../../lib/layoutGraph';
import {renderMarkdown} from '../../lib/markdown';

type PullTab = 'conversation' | 'commits' | 'changes';

function parseTab(value: string | null): PullTab {
  return value === 'commits' || value === 'changes' ? value : 'conversation';
}

/**
 * Trang chi tiết pull request (DESIGN_SYSTEM §7.2): tiêu đề, trạng thái, nhánh,
 * ba tab Conversation / Commits / Changes (chọn qua `?tab=`), khối merge.
 * Tab Conversation có mô tả, khối merge và luồng bình luận (P7-04).
 */
export function PullPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repoName = params.repo ?? '';
  const number = Number(params.number);
  const [search] = useSearchParams();
  const tab = parseTab(search.get('tab'));
  const [selection, setSelection] = useState<ChangeSelection>(null);

  const repoQuery = useRepo(owner, repoName);
  const validNumber = Number.isInteger(number) && number > 0;
  const pullQuery = usePull(owner, repoName, number, repoQuery.isSuccess && validNumber);
  const pull = pullQuery.data;
  const range = pull !== undefined ? `${pull.base}...${pull.head}` : '';
  const summaryQuery = useCompareSummary(owner, repoName, range, pull !== undefined);
  const diffQuery = useCompareDiff(
    owner,
    repoName,
    range,
    pull !== undefined && tab === 'changes' && pull.state !== 'merged',
  );
  const layersQuery = useLayers(owner, repoName, pull?.head ?? '', pull !== undefined && tab === 'changes');
  const meQuery = useMe();

  const commits = useMemo(() => summaryQuery.data?.commits ?? [], [summaryQuery.data]);
  const graph = useMemo(
    () => layoutGraph(commits.map(c => ({hash: c.hash, parents: c.parents}))),
    [commits],
  );

  if (!validNumber) return <NoAccessState title="Không tìm thấy pull request" />;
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

  if (pullQuery.isLoading) return <LoadingState label="Đang tải pull request…" />;
  if (pullQuery.isError || pull === undefined) {
    const error = pullQuery.error;
    if (error instanceof ApiError && error.status === 404) {
      return <NoAccessState title="Không tìm thấy pull request" />;
    }
    return (
      <ErrorState
        message="Không tải được pull request."
        onRetry={() => {
          void pullQuery.refetch();
        }}
      />
    );
  }

  const pullPath = `/${owner}/${repoName}/pull/${pull.number}`;
  const perm = data.myPermission;
  const canWrite = hasPermissionAtLeast(perm, 'write');
  const isAuthor = meQuery.data?.login !== undefined && meQuery.data.login === pull.author?.login;
  const canClose = hasPermissionAtLeast(perm, 'triage') || isAuthor;
  const ahead = pull.ahead ?? summaryQuery.data?.ahead;
  const changes = pull.changes;
  const diff = diffQuery.data;

  const tabs = [
    {id: 'conversation', label: 'Conversation', to: `${pullPath}?tab=conversation`, current: tab === 'conversation'},
    {
      id: 'commits',
      label: 'Commits',
      to: `${pullPath}?tab=commits`,
      count: summaryQuery.isSuccess ? commits.length : undefined,
      current: tab === 'commits',
    },
    {
      id: 'changes',
      label: 'Changes',
      to: `${pullPath}?tab=changes`,
      count: changes !== undefined ? changes.length : undefined,
      current: tab === 'changes',
    },
  ];

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="pulls" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 3, mb: 2, wordBreak: 'break-word'}}>
          {pull.title} <Text sx={{color: 'fg.muted', fontWeight: 'normal'}}>#{pull.number}</Text>
        </Heading>
        <Box sx={{display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', mb: 2}}>
          <PullStateBadge state={pull.state} />
          <Text sx={{fontSize: 1, color: 'fg.muted'}}>
            <strong>{pull.author?.login ?? pull.author?.name ?? 'không rõ'}</strong>
            {pull.state === 'merged' ? ' đã merge từ ' : ' muốn merge '}
            {pull.state !== 'merged' ? (ahead !== undefined ? `${ahead} commit từ ` : 'các commit từ ') : null}
            <span className="mono">{pull.head}</span> vào <span className="mono">{pull.base}</span>
          </Text>
        </Box>

        <Box sx={{mb: 3}}>
          <RepoTabs tabs={tabs} />
        </Box>

        {tab === 'conversation' ? (
          <Box>
            <ForeignLayersNotice layers={unionForeignLayers(commits)} />
            <MergeBox owner={owner} repo={repoName} pull={pull} canWrite={canWrite} canClose={canClose} />
            <PullImpactBox owner={owner} repo={repoName} number={pull.number} units={data.units} open={pull.state === 'open'} />
            <Box
              sx={{
                borderWidth: 1,
                borderStyle: 'solid',
                borderColor: 'border.default',
                borderRadius: 2,
                p: 3,
              }}
            >
              {pull.body && pull.body.trim().length > 0 ? (
                <Box sx={{fontSize: 1}}>{renderMarkdown(pull.body, 'pull-body')}</Box>
              ) : (
                <Text sx={{color: 'fg.muted', fontSize: 1}}>Không có mô tả.</Text>
              )}
            </Box>
            <Box sx={{mt: 4}}>
              <Heading as="h3" sx={{fontSize: 2, mb: 2}}>
                Bình luận
              </Heading>
              <CommentThread owner={owner} repo={repoName} number={pull.number} meLogin={meQuery.data?.login} />
              {meQuery.data !== undefined ? (
                <CommentBox owner={owner} repo={repoName} number={pull.number} />
              ) : (
                <Text sx={{color: 'fg.muted', fontSize: 1}}>Đăng nhập để bình luận.</Text>
              )}
            </Box>
          </Box>
        ) : null}

        {tab === 'commits' ? (
          summaryQuery.isLoading ? (
            <LoadingState label="Đang tải commit…" />
          ) : summaryQuery.isError || summaryQuery.data === undefined ? (
            <ErrorState
              message="Không tải được danh sách commit."
              onRetry={() => {
                void summaryQuery.refetch();
              }}
            />
          ) : commits.length === 0 ? (
            <EmptyState
              title="Không còn commit nào để hiện"
              description={
                pull.state === 'merged'
                  ? 'Nhánh đích đã chứa mọi commit của pull request này.'
                  : 'Nhánh nguồn không có commit nào mới so với nhánh đích.'
              }
            />
          ) : (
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
          )
        ) : null}

        {tab === 'changes' ? (
          <PullImpactBox owner={owner} repo={repoName} number={pull.number} units={data.units} open={pull.state === 'open'} />
        ) : null}

        {tab === 'changes' ? (
          pull.state === 'merged' ? (
            <EmptyState
              title="Không hiện thay đổi của pull request đã merge"
              description="Thay đổi đã nằm trên nhánh đích; xem lịch sử commit của nhánh đó."
            />
          ) : changes === undefined ? (
            <EmptyState title="Chưa có danh sách thay đổi" description="Máy chủ chưa tính được thay đổi của pull request này." />
          ) : changes.length === 0 ? (
            <EmptyState title="Không có thay đổi" description="Không có object nào khác nhau giữa hai nhánh." />
          ) : diffQuery.isError ? (
            <ErrorState
              message="Không tải được bản đồ thay đổi."
              onRetry={() => {
                void diffQuery.refetch();
              }}
            />
          ) : diff === undefined ? (
            <LoadingState label="Đang tải bản đồ thay đổi…" />
          ) : (
            <Box>
              <DiffLegend present={diffKindsOf(diff)} />
              <Box sx={{display: 'flex', flexDirection: ['column', 'column', 'row'], gap: 3, alignItems: 'flex-start'}}>
                <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
                  <DiffMap diff={diff} selection={selection} onSelectChange={setSelection} />
                </Box>
                <Box sx={{width: ['100%', '100%', '360px'], flexShrink: 0}}>
                  <Heading as="h3" sx={{fontSize: 1, mb: 2}}>
                    Thay đổi ({changes.length})
                  </Heading>
                  <ChangeList
                    changes={changes}
                    layers={layersQuery.data ?? []}
                    owner={data.owner.login}
                    repo={data.name}
                    selection={selection}
                    onSelect={setSelection}
                  />
                </Box>
              </Box>
            </Box>
          )
        ) : null}
      </Box>
    </Box>
  );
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

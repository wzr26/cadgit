import {useMemo, useState} from 'react';
import {Box, Button, FormControl, Heading, Label, Link, RelativeTime, Select, Text, Truncate} from '@primer/react';
import {CheckIcon, CopyIcon} from '@primer/octicons-react';
import {Link as RouterLink, useParams} from 'react-router-dom';

import {ApiError, type Change, type DiffGeoJSON} from '../api/client';
import {useCommitDetail, useCompareDiff, useCommitDiff, useLayers, useRepo} from '../api/queries';
import {ChangeList, type ChangeSelection} from '../components/ChangeList';
import {Avatar} from '../components/Avatar';
import {DiffLegend, LayerChangesSection} from '../components/DiffLegend';
import {DiffMap} from '../components/DiffMap';
import {ForeignLayersLabel} from '../components/ForeignLayersLabel';
import {RepoHeader} from '../components/RepoHeader';
import {RepoTabsBar} from '../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../components/states';
import {copyText} from '../lib/clipboard';

function useRepoLayerNames(
  repoData: {owner: {login: string}; name: string; defaultBranch: string},
  enabled: boolean,
) {
  const layers = useLayers(repoData.owner.login, repoData.name, repoData.defaultBranch, enabled);
  return layers.data ?? [];
}

/**
 * Trang commit: đầu trang (lời nhắn, tác giả, hash, cha, Merge), bản đồ
 * diff + chú giải, danh sách thay đổi nhóm theo layer, thay đổi layer.
 * Commit merge chọn được cha để so sánh (mặc định cha thứ nhất).
 */
export function CommitPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const hash = params.hash !== undefined ? decodeURIComponent(params.hash) : '';

  const repoQuery = useRepo(owner, repo);
  const detailQuery = useCommitDetail(owner, repo, hash, repoQuery.isSuccess);
  const [parentIndex, setParentIndex] = useState(0);
  const [selection, setSelection] = useState<ChangeSelection>(null);
  const [copied, setCopied] = useState(false);
  const repoLayerNames = useRepoLayerNames(
    repoQuery.data === undefined
      ? {owner: {login: owner}, name: repo, defaultBranch: 'main'}
      : repoQuery.data,
    repoQuery.isSuccess,
  );

  const detail = detailQuery.data;
  const parents = useMemo(() => detail?.parents ?? [], [detail]);
  const useSecondParent = parents.length === 2 && parentIndex === 1;
  const diffQuery = useCommitDiff(owner, repo, hash, detailQuery.isSuccess && !useSecondParent);
  const compareQuery = useCompareDiff(
    owner,
    repo,
    useSecondParent ? `${parents[1] ?? ''}...${hash}` : '',
    detailQuery.isSuccess && useSecondParent,
  );
  const diff = useSecondParent ? compareQuery.data : diffQuery.data;
  const diffLoading = useSecondParent ? compareQuery.isLoading : diffQuery.isLoading;
  const diffError = useSecondParent ? compareQuery.isError : diffQuery.isError;
  const refetchDiff = useSecondParent
    ? () => {
        void compareQuery.refetch();
      }
    : () => {
        void diffQuery.refetch();
      };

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
  const repoData = repoQuery.data;
  if (repoData === undefined) return <LoadingState label="Đang tải kho bản vẽ…" />;

  if (detailQuery.isLoading) return <LoadingState label="Đang tải commit…" />;
  if (detailQuery.isError || detail === undefined) {
    const error = detailQuery.error;
    if (error instanceof ApiError && error.status === 404) {
      return <NoAccessState title="Không tìm thấy commit" />;
    }
    return (
      <ErrorState
        message="Không tải được commit."
        onRetry={() => {
          void detailQuery.refetch();
        }}
      />
    );
  }

  const changes: Change[] = detail.changes ?? [];
  const presentKinds = diffKindsPresent(detail, diff);
  const isMerge = parents.length === 2;
  const detailHash = detail.hash;

  async function copyHash() {
    const ok = await copyText(detailHash);
    setCopied(ok);
    window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  return (
    <Box>
      <RepoHeader repo={repoData} />
      <RepoTabsBar repo={repoData} current="commits" />
      <Box sx={{py: 3}}>
        <Box sx={{mb: 2}}>
          <Heading as="h1" sx={{fontSize: 3}}>
            {detail.message}
          </Heading>
          <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mt: 1}}>
            <Avatar login={detail.author.login ?? detail.author.name} kind="user" size={20} />
            <Text sx={{fontWeight: '600', fontSize: 1}}>{detail.author.name}</Text>
            <RelativeTime datetime={detail.time} />
            {isMerge ? (
              <Label variant="done" size="small">
                Merge
              </Label>
            ) : null}
            <ForeignLayersLabel layers={detail.foreignLayers} />
          </Box>
          <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mt: 1, flexWrap: 'wrap'}}>
            <Text className="mono" sx={{fontSize: 1, color: 'fg.muted'}}>
              {detail.hash}
            </Text>
            <Button
              size="small"
              variant="invisible"
              leadingVisual={copied ? CheckIcon : CopyIcon}
              onClick={() => {
                void copyHash();
              }}
              aria-label={copied ? 'Đã sao chép hash' : 'Sao chép hash đầy đủ'}
            />
          </Box>
          <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mt: 1, flexWrap: 'wrap'}}>
            <Text sx={{color: 'fg.muted', fontSize: 1}}>
              {parents.length} commit cha:
            </Text>
            {parents.map((parent, index) => (
              <Link
                key={parent}
                as={RouterLink}
                to={`/${repoData.owner.login}/${repoData.name}/commit/${parent}`}
                className="mono"
                sx={{fontSize: 1}}
              >
                {parent.slice(0, 8)}
                {index === 0 ? ' (thứ nhất)' : ' (thứ hai)'}
              </Link>
            ))}
            {isMerge ? (
              <FormControl>
                <FormControl.Label visuallyHidden>So với cha</FormControl.Label>
                <Select
                  aria-label="So sánh với cha"
                  size="small"
                  value={String(parentIndex)}
                  onChange={e => {
                    setParentIndex(Number(e.target.value));
                    setSelection(null);
                  }}
                >
                  <Select.Option value="0">So với cha thứ nhất</Select.Option>
                  <Select.Option value="1">So với cha thứ hai</Select.Option>
                </Select>
              </FormControl>
            ) : null}
          </Box>
        </Box>
        {diffLoading ? (
          <LoadingState label="Đang tải diff…" />
        ) : diffError || diff === undefined ? (
          <ErrorState message="Không tải được diff." onRetry={refetchDiff} />
        ) : (
          <Box>
            <DiffLegend present={presentKinds} />
            <Box
              sx={{
                display: 'flex',
                flexDirection: ['column', 'column', 'row'],
                gap: 3,
                alignItems: 'flex-start',
              }}
            >
              <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
                <DiffMap diff={diff} selection={selection} onSelectChange={setSelection} />
              </Box>
              <Box sx={{width: ['100%', '100%', '360px'], flexShrink: 0}}>
                <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
                  Thay đổi ({changes.length})
                </Heading>
                <ChangeList
                  changes={changes}
                  layers={repoLayerNames}
                  owner={repoData.owner.login}
                  repo={repoData.name}
                  selection={selection}
                  onSelect={setSelection}
                />
                <LayerChangesSection
                  items={(detail.layerChanges ?? []).map(item => ({
                    layer: String(item.layer ?? ''),
                    change: String(item.change ?? ''),
                  }))}
                />
              </Box>
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  );
}

function diffKindsPresent(
  detail: {changes?: Change[]},
  diff: DiffGeoJSON | undefined,
): Set<'added' | 'removed' | 'modifiedOld' | 'modifiedNew' | 'moved'> {
  const kinds = new Set<'added' | 'removed' | 'modifiedOld' | 'modifiedNew' | 'moved'>();
  if (diff === undefined) {
    for (const change of detail.changes ?? []) {
      if (change.change === 'add') kinds.add('added');
      else if (change.change === 'delete') kinds.add('removed');
      else if (change.change === 'modify') {
        kinds.add('modifiedOld');
        kinds.add('modifiedNew');
      } else if (change.change === 'move') kinds.add('moved');
    }
    return kinds;
  }
  if ((diff.added?.features ?? []).length > 0) kinds.add('added');
  if ((diff.removed?.features ?? []).length > 0) kinds.add('removed');
  if ((diff.modifiedOld?.features ?? []).length > 0) kinds.add('modifiedOld');
  if ((diff.modifiedNew?.features ?? []).length > 0) kinds.add('modifiedNew');
  if ((diff.moved?.features ?? []).length > 0) kinds.add('moved');
  return kinds;
}

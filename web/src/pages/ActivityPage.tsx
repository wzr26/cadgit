import {GitCommitIcon, GitPullRequestIcon, KeyIcon, PeopleIcon, RepoIcon, TagIcon} from '@primer/octicons-react';
import {Box, Button, FormControl, Heading, Label, Link, RelativeTime, Select, Text} from '@primer/react';
import {Link as RouterLink, useParams} from 'react-router-dom';
import {useMemo, useState} from 'react';

import {ApiError, type EventItem} from '../api/client';
import {useRepo, useRepoEvents} from '../api/queries';
import {Avatar} from '../components/Avatar';
import {RepoHeader} from '../components/RepoHeader';
import {RepoTabsBar} from '../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../components/states';
import {feedSegments} from '../lib/feedText';
import {shortBranchName} from '../lib/modelProjection';

const EVENT_INFO: Record<string, {label: string; icon: typeof RepoIcon}> = {
  push: {label: 'Push', icon: GitCommitIcon},
  branch_create: {label: 'Tạo nhánh', icon: TagIcon},
  branch_delete: {label: 'Xóa nhánh', icon: TagIcon},
  permission_change: {label: 'Đổi quyền', icon: PeopleIcon},
  repo_update: {label: 'Đổi cấu hình', icon: RepoIcon},
  pull_open: {label: 'Mở pull request', icon: GitPullRequestIcon},
  pull_merge: {label: 'Gộp pull request', icon: GitPullRequestIcon},
};

function eventPresentation(type: string): {label: string; icon: typeof RepoIcon} {
  return EVENT_INFO[type] ?? {label: type, icon: KeyIcon};
}

/**
 * Nhật ký hoạt động của repo (`/:owner/:repo/activity`, mới nhất trước):
 * câu kiểu GitHub dùng chung bộ dựng câu với dashboard (P6-12), avatar,
 * thời gian tương đối (di chuột thấy giờ đầy đủ), lọc theo người và nhánh
 * trên các trang đã tải.
 */
export function ActivityPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';

  const repoQuery = useRepo(owner, repo);
  const eventsQuery = useRepoEvents(owner, repo, repoQuery.isSuccess);
  const [actorFilter, setActorFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');

  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);
  const actors = useMemo(
    () =>
      [...new Set(events.map(event => event.actor?.login ?? event.actor?.name ?? 'hệ thống'))].sort(),
    [events],
  );
  const branches = useMemo(
    () =>
      [...new Set(events.map(event => shortBranchName(event.ref ?? '')).filter(name => name !== ''))].sort(),
    [events],
  );
  const shown = useMemo(
    () =>
      events.filter(
        event =>
          (actorFilter === '' ||
            (event.actor?.login ?? event.actor?.name ?? 'hệ thống') === actorFilter) &&
          (branchFilter === '' || shortBranchName(event.ref ?? '') === branchFilter),
      ),
    [events, actorFilter, branchFilter],
  );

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

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="activity" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
          Activity
        </Heading>
        {eventsQuery.isLoading ? (
          <LoadingState label="Đang tải nhật ký…" />
        ) : eventsQuery.isError ? (
          <ErrorState
            message="Không tải được nhật ký hoạt động."
            onRetry={() => {
              void eventsQuery.refetch();
            }}
          />
        ) : events.length === 0 ? (
          <EmptyState title="Chưa có hoạt động nào" />
        ) : (
          <Box>
            <Box sx={{display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap'}}>
              <FormControl sx={{width: ['100%', '240px']}}>
                <FormControl.Label>Lọc theo người (trên trang đã tải)</FormControl.Label>
                <Select
                  aria-label="Lọc theo người"
                  value={actorFilter}
                  onChange={e => {
                    setActorFilter(e.target.value);
                  }}
                >
                  <Select.Option value="">Mọi người</Select.Option>
                  {actors.map(login => (
                    <Select.Option key={login} value={login}>
                      {login}
                    </Select.Option>
                  ))}
                </Select>
              </FormControl>
              <FormControl sx={{width: ['100%', '240px']}}>
                <FormControl.Label>Lọc theo nhánh (trên trang đã tải)</FormControl.Label>
                <Select
                  aria-label="Lọc theo nhánh"
                  value={branchFilter}
                  onChange={e => {
                    setBranchFilter(e.target.value);
                  }}
                  disabled={branches.length === 0}
                >
                  <Select.Option value="">Mọi nhánh</Select.Option>
                  {branches.map(name => (
                    <Select.Option key={name} value={name}>
                      {name}
                    </Select.Option>
                  ))}
                </Select>
              </FormControl>
              {actorFilter !== '' || branchFilter !== '' ? (
                <Button
                  variant="invisible"
                  size="small"
                  sx={{alignSelf: 'flex-end'}}
                  onClick={() => {
                    setActorFilter('');
                    setBranchFilter('');
                  }}
                >
                  Xóa lọc
                </Button>
              ) : null}
            </Box>
            {shown.length === 0 ? (
              <Text sx={{color: 'fg.muted', fontSize: 1}}>Không có sự kiện nào khớp bộ lọc trên trang đã tải.</Text>
            ) : (
              <Box
                as="ul"
                sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
              >
                {shown.map(event => (
                  <EventRow key={event.id} event={event} owner={data.owner.login} repo={data.name} />
                ))}
              </Box>
            )}
            <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mt: 2}}>
              Hết nhật ký ({shown.length}/{events.length} sự kiện).
            </Text>
          </Box>
        )}
      </Box>
    </Box>
  );
}

export function EventRow({event, owner, repo}: {event: EventItem; owner: string; repo: string}) {
  const presented = eventPresentation(event.type);
  const Icon = presented.icon;
  const asSiteAdmin = (event.data as Record<string, unknown> | undefined)?.asSiteAdmin === true;
  const segments = feedSegments({
    ...event,
    repo: {owner, name: repo, fullName: `${owner}/${repo}`},
  });
  return (
    <Box
      as="li"
      sx={{
        p: 2,
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        borderBottom: '1px solid var(--borderColor-default)',
        '&:last-child': {borderBottom: 0},
        flexWrap: 'wrap',
      }}
    >
      <Icon size={16} aria-hidden="true" />
      <Avatar login={event.actor?.login ?? event.actor?.name ?? 'he-thong'} kind="user" size={16} />
      <Text sx={{fontSize: 1, minWidth: 0}}>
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
      <Box sx={{flexGrow: 1}} />
      {asSiteAdmin ? (
        <Label variant="attention" size="small">
          với tư cách site admin
        </Label>
      ) : null}
      <Text sx={{color: 'fg.muted', fontSize: 1}} title={new Date(event.at).toLocaleString('vi-VN')}>
        <RelativeTime datetime={event.at} />
      </Text>
    </Box>
  );
}

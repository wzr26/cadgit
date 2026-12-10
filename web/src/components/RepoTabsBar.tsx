import {GearIcon, GitBranchIcon, GitPullRequestIcon, GlobeIcon, HistoryIcon, PulseIcon} from '@primer/octicons-react';

import type {Repo} from '../api/client';
import {useStats} from '../api/queries';
import {hasPermissionAtLeast} from '../lib/permissions';
import {RepoTabs} from './RepoTabs';

export type RepoTabId = 'drawing' | 'commits' | 'branches' | 'pulls' | 'activity' | 'settings';

/**
 * Thanh tab dùng chung mọi trang repo (P6-06, P6-09, P6-10): Bản vẽ, Commits
 * (kèm số commit của nhánh mặc định), Branches (kèm số nhánh), Activity;
 * Settings chỉ khi có quyền Maintain trở lên (lấy từ repo). Số đếm lấy từ
 * `GET /stats` (nhánh mặc định); chưa nạp được thì không hiện số giả.
 */
export function RepoTabsBar({repo, current}: {repo: Repo; current: RepoTabId}) {
  const base = `/${repo.owner.login}/${repo.name}`;
  const statsQuery = useStats(repo.owner.login, repo.name);
  const stats = statsQuery.isSuccess ? statsQuery.data : undefined;
  return (
    <RepoTabs
      tabs={[
        {id: 'drawing', label: 'Bản vẽ', icon: GlobeIcon, to: base, current: current === 'drawing'},
        {id: 'commits', label: 'Commits', icon: HistoryIcon, to: `${base}/commits/${repo.defaultBranch}`, count: stats?.commitCount, current: current === 'commits'},
        {id: 'branches', label: 'Branches', icon: GitBranchIcon, to: `${base}/branches`, count: stats?.branchCount, current: current === 'branches'},
        {id: 'pulls', label: 'Pull requests', icon: GitPullRequestIcon, to: `${base}/pulls`, current: current === 'pulls'},
        {id: 'activity', label: 'Activity', icon: PulseIcon, to: `${base}/activity`, current: current === 'activity'},
        ...(hasPermissionAtLeast(repo.myPermission, 'maintain')
          ? [{id: 'settings', label: 'Settings', icon: GearIcon, to: `${base}/settings`, current: current === 'settings'}]
          : []),
      ]}
    />
  );
}

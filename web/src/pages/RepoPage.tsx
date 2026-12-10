import {GitBranchIcon} from '@primer/octicons-react';
import {Box} from '@primer/react';
import {useParams} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useRepo} from '../api/queries';
import {DrawingTab} from '../components/DrawingTab';
import {RepoHeader} from '../components/RepoHeader';
import {RepoTabsBar} from '../components/RepoTabsBar';
import {ErrorState, LoadingState, NoAccessState} from '../components/states';

/**
 * Trang repo: danh tính + tab Bản vẽ (bản đồ). Route `/:owner/:repo` dùng
 * nhánh mặc định, `/:owner/:repo/tree/:branch` dùng nhánh chỉ định.
 */
export function RepoPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';
  const branchParam = params.branch !== undefined ? decodeURIComponent(params.branch) : null;
  const repoQuery = useRepo(owner, repo);

  if (repoQuery.isLoading) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (repoQuery.isError) {
    const error = repoQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return (
        <NoAccessState
          title="Không tìm thấy kho bản vẽ"
          hint={
            <>
              Kho bản vẽ <span className="mono">{owner}/{repo}</span> không tồn tại hoặc bạn không có quyền
              xem (kho bản vẽ private chỉ hiện với người có quyền Read).
            </>
          }
        />
      );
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
      <RepoTabsBar repo={data} current="drawing" />
      <Box sx={{py: 3}}>
        <DrawingTab
          owner={data.owner.login}
          repo={data}
          branchParam={branchParam}
          defaultBranch={data.defaultBranch}
          myPermission={data.myPermission ?? 'read'}
        />
      </Box>
    </Box>
  );
}

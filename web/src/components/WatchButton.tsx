import {BellFillIcon, BellIcon} from '@primer/octicons-react';
import {Button} from '@primer/react';

import {useSetSubscription, useSubscription} from '../api/commentQueries';
import {useAuth} from '../auth/AuthContext';

/**
 * Nút theo dõi kho bản vẽ (ở RepoHeader). Chỉ hiện khi đã đăng nhập; trạng thái lấy
 * từ máy chủ (người có quyền Write mặc định đang theo dõi). Không hiện khi chưa
 * biết trạng thái, để không giả vờ.
 */
export function WatchButton({owner, repo}: {owner: string; repo: string}) {
  const {me} = useAuth();
  const subscription = useSubscription(owner, repo, me !== null);
  const setSubscription = useSetSubscription(owner, repo);
  if (me === null || subscription.data === undefined) return null;
  const watching = subscription.data.subscribed;
  return (
    <Button
      size="small"
      aria-pressed={watching}
      leadingVisual={watching ? BellFillIcon : BellIcon}
      loading={setSubscription.isPending}
      disabled={setSubscription.isPending}
      title={watching ? 'Bấm để bỏ theo dõi kho bản vẽ này' : 'Bấm để nhận thông báo từ kho bản vẽ này'}
      onClick={() => {
        setSubscription.mutate(!watching);
      }}
    >
      {watching ? 'Đang theo dõi' : 'Theo dõi'}
    </Button>
  );
}

import {GitMergeIcon, GitPullRequestClosedIcon, GitPullRequestIcon} from '@primer/octicons-react';
import {Label} from '@primer/react';

import type {Pull} from '../api/client';

/**
 * Trạng thái PR: có biểu tượng và chữ (không chỉ dựa vào màu, DESIGN_SYSTEM §7.2).
 * Chữ theo github.com: "Open", "Closed", "Merged" được Việt hóa.
 */
export function PullStateBadge({state}: {state: Pull['state']}) {
  if (state === 'merged') {
    return (
      <Label variant="done" size="large" sx={{display: 'inline-flex', gap: 1, alignItems: 'center'}}>
        <GitMergeIcon aria-hidden="true" /> Đã merge
      </Label>
    );
  }
  if (state === 'closed') {
    return (
      <Label variant="danger" size="large" sx={{display: 'inline-flex', gap: 1, alignItems: 'center'}}>
        <GitPullRequestClosedIcon aria-hidden="true" /> Đã đóng
      </Label>
    );
  }
  return (
    <Label variant="success" size="large" sx={{display: 'inline-flex', gap: 1, alignItems: 'center'}}>
      <GitPullRequestIcon aria-hidden="true" /> Đang mở
    </Label>
  );
}

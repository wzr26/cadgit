import type {FeedEvent} from '../api/client';
import {shortBranchName} from './modelProjection';

/** Một đoạn trong câu sự kiện: chữ trơn hoặc liên kết. */
export interface FeedSegment {
  readonly text: string;
  readonly to?: string;
}

function shorten(hash: string): string {
  return hash.length > 8 ? hash.slice(0, 8) : hash;
}

/**
 * Dựng câu sự kiện kiểu GitHub bằng tiếng Việt, dùng chung cho dashboard
 * (P6-11) và trang Activity (P6-12).
 *
 * - push: "X đã push lên `head` trong `owner/repo`" (+ liên kết so sánh
 *   `cũ...mới` khi có; số commit và lời nhắn do P6-12 bổ sung từ `data`).
 * - tạo/xóa nhánh: "X đã tạo/xóa nhánh `nhánh` trong `owner/repo`".
 * - Loại khác: câu chung "X đã <loại> trong `owner/repo`" (không bịa chi tiết).
 */
export function feedSegments(event: {
  readonly type: string;
  readonly actor?: { readonly login?: string | null; readonly name?: string } | null;
  readonly ref?: string | null;
  readonly data?: Record<string, unknown> | null;
  readonly repo: { readonly owner: string; readonly name: string; readonly fullName?: string };
}): FeedSegment[] {
  const who = event.actor?.login ?? event.actor?.name ?? 'hệ thống';
  const repoTo = `/${event.repo.owner}/${event.repo.name}`;
  const repoName = `${event.repo.owner}/${event.repo.name}`;
  const branch = shortBranchName(event.ref ?? '');

  if (event.type === 'push') {
    const data = event.data ?? {};
    const count = typeof data.commitCount === 'number' ? data.commitCount : null;
    const capped = data.commitCountCapped === true;
    const headMessage = typeof data.headMessage === 'string' && data.headMessage !== '' ? data.headMessage : null;
    const segments: FeedSegment[] = [{text: `${who} đã push `}];
    if (count !== null) {
      segments.push({text: `${count}${capped ? '+' : ''} commit `});
    }
    segments.push({text: 'lên '});
    segments.push({text: branch === '' ? 'nhánh' : branch, to: `${repoTo}/commits/${encodeURIComponent(branch)}`});
    segments.push({text: ' trong '});
    segments.push({text: repoName, to: repoTo});
    const oldHash = data.old;
    const newHash = data.new;
    if (typeof oldHash === 'string' && typeof newHash === 'string' && oldHash !== '' && newHash !== '' && oldHash !== newHash) {
      segments.push({text: ' ('});
      segments.push({
        text: `${shorten(oldHash)}...${shorten(newHash)}`,
        to: `${repoTo}/compare/${encodeURIComponent(oldHash)}...${encodeURIComponent(newHash)}`,
      });
      segments.push({text: ')'});
    }
    if (headMessage !== null && typeof newHash === 'string' && newHash !== '') {
      segments.push({text: ': '});
      segments.push({text: headMessage, to: `${repoTo}/commit/${encodeURIComponent(newHash)}`});
    }
    return segments;
  }

  if (event.type === 'branch_create' || event.type === 'branch_delete') {
    const verb = event.type === 'branch_create' ? 'đã tạo nhánh' : 'đã xóa nhánh';
    return [
      {text: `${who} ${verb} `},
      {text: branch, to: `${repoTo}/branches`},
      {text: ' trong '},
      {text: repoName, to: repoTo},
    ];
  }

  if (event.type === 'permission_change') {
    const data = event.data ?? {};
    const permission = typeof data.permission === 'string' ? data.permission : null;
    const target = typeof data.target === 'string' ? data.target : null;
    const team = typeof data.team === 'string' ? data.team : null;
    if (permission !== null && (target !== null || team !== null)) {
      return [
        {text: `${who} đã cấp quyền `},
        {text: permission},
        {text: target !== null ? ` cho ${target}` : ` cho team ${team as string}`},
        {text: ' trong '},
        {text: repoName, to: repoTo},
      ];
    }
  }

  return [{text: `${who} đã ${event.type} trong `}, {text: repoName, to: repoTo}];
}

/** Câu chữ trơn (để test không cần render). */
export function feedText(event: Parameters<typeof feedSegments>[0]): string {
  return feedSegments(event)
    .map(segment => segment.text)
    .join('');
}

export type FeedEventLike = FeedEvent & {repo: {owner: string; name: string; fullName: string}};

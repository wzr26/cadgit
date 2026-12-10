import {screen, waitFor} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import type {NotificationItem} from './api/commentQueries';
import {CommentBox} from './components/CommentBox';
import {CommentThread} from './components/CommentThread';
import {NotificationsPage} from './pages/NotificationsPage';
import {describeNotification} from './lib/notificationText';
import {mockFetch, renderWithProviders, user} from './testing';

const EVIL = '<script>window.__xss = 1</script><img src=x onerror="window.__xss = 2">';
const COMMENTS = [
  {
    id: 1,
    body: EVIL,
    oid: null,
    author: {id: 2, name: 'Bob', login: 'bob'},
    createdAt: '2026-11-25T01:00:00.000Z',
    updatedAt: null,
    pullNumber: 1,
  },
  {
    id: 2,
    body: 'Dòng một\nDòng hai',
    oid: '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
    author: {id: 3, name: 'Chu', login: 'chu'},
    createdAt: '2026-11-25T02:00:00.000Z',
    updatedAt: '2026-11-25T03:00:00.000Z',
    pullNumber: 1,
  },
];

describe('CommentThread (P7-04)', () => {
  it('hiện nội dung HTML như văn bản thuần, không tạo phần tử script/img', async () => {
    mockFetch([{match: url => url.includes('/pulls/1/comments'), status: 200, body: COMMENTS}]);
    const {container} = renderWithProviders(
      <CommentThread owner="chu" repo="repo" number={1} meLogin="bob" />,
    );
    expect(await screen.findByText(EVIL)).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect((window as unknown as {__xss?: number}).__xss).toBeUndefined();
  });

  it('chỉ tác giả thấy nút Sửa/Xóa; có nhãn "đã sửa" và liên kết object', async () => {
    mockFetch([{match: url => url.includes('/pulls/1/comments'), status: 200, body: COMMENTS}]);
    renderWithProviders(<CommentThread owner="chu" repo="repo" number={1} meLogin="bob" />);
    await screen.findByText(EVIL);
    expect(screen.getAllByRole('button', {name: 'Sửa'})).toHaveLength(1);
    expect(screen.getAllByRole('button', {name: 'Xóa'})).toHaveLength(1);
    expect(screen.getByText('(đã sửa)')).toBeInTheDocument();
    expect(screen.getByRole('link', {name: /Object 3f2a9c10/})).toHaveAttribute(
      'href',
      '/chu/repo/object/3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
    );
  });

  it('chưa có bình luận thì báo rỗng; lỗi tải thì báo lỗi có nút thử lại', async () => {
    mockFetch([{match: url => url.includes('/pulls/1/comments'), status: 200, body: []}]);
    const first = renderWithProviders(<CommentThread owner="chu" repo="repo" number={1} meLogin={undefined} />);
    expect(await screen.findByText('Chưa có bình luận')).toBeInTheDocument();
    first.unmount();

    mockFetch([{match: url => url.includes('/pulls/1/comments'), status: 500, body: {error: {code: 'x', message: 'lỗi'}}}]);
    renderWithProviders(<CommentThread owner="chu" repo="repo" number={1} meLogin={undefined} />);
    expect(await screen.findByText('Không tải được bình luận.')).toBeInTheDocument();
  });
});

describe('CommentBox (P7-04)', () => {
  it('không gửi bình luận rỗng hoặc oid sai; gửi đúng thì POST và xóa ô nhập', async () => {
    const calls = mockFetch([
      {method: 'POST', match: url => url.includes('/pulls/1/comments'), status: 201, body: COMMENTS[0]},
    ]);
    renderWithProviders(<CommentBox owner="chu" repo="repo" number={1} />);

    await user.click(screen.getByRole('button', {name: 'Bình luận'}));
    expect(await screen.findByText('Bình luận không được để trống.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Bình luận'), 'Nội dung');
    await user.type(screen.getByLabelText(/Gắn vào object/), 'khong-phai-uuid');
    await user.click(screen.getByRole('button', {name: 'Bình luận'}));
    expect(await screen.findByText(/oid phải là mã UUID/)).toBeInTheDocument();
    expect(calls.filter(call => call.startsWith('POST'))).toHaveLength(0);

    await user.clear(screen.getByLabelText(/Gắn vào object/));
    await user.click(screen.getByRole('button', {name: 'Bình luận'}));
    await waitFor(() => {
      expect(calls.filter(call => call.startsWith('POST'))).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Bình luận')).toHaveValue('');
    });
  });

  it('giữ nguyên nội dung và hiện lỗi khi máy chủ từ chối', async () => {
    mockFetch([
      {
        method: 'POST',
        match: url => url.includes('/pulls/1/comments'),
        status: 403,
        body: {error: {code: 'email_not_verified', message: 'Email chưa xác thực.'}},
      },
    ]);
    renderWithProviders(<CommentBox owner="chu" repo="repo" number={1} />);
    await user.type(screen.getByLabelText('Bình luận'), 'Giữ lại');
    await user.click(screen.getByRole('button', {name: 'Bình luận'}));
    expect(await screen.findByText('Email chưa xác thực.')).toBeInTheDocument();
    expect(screen.getByLabelText('Bình luận')).toHaveValue('Giữ lại');
  });
});

function item(partial: Partial<NotificationItem>): NotificationItem {
  return {
    id: 1,
    kind: 'push',
    repo: {owner: 'chu', name: 'repo'},
    actor: {id: 2, name: 'Bob', login: 'bob'},
    data: {},
    createdAt: '2026-11-25T01:00:00.000Z',
    read: false,
    ...partial,
  };
}

describe('describeNotification (P7-04)', () => {
  it('diễn giải từng loại và có chữ dự phòng cho loại lạ', () => {
    expect(describeNotification(item({data: {branch: 'main', commitCount: 3, headMessage: 'sửa'}}))).toEqual({
      title: 'bob đã push 3 commit mới vào main',
      detail: 'sửa',
      to: '/chu/repo/commits/main',
    });
    expect(describeNotification(item({kind: 'pull_open', data: {number: 4, title: 'Thêm'}})).to).toBe('/chu/repo/pull/4');
    expect(describeNotification(item({kind: 'pull_merge', data: {number: 4}})).title).toBe('bob đã merge pull request #4');
    const comment = describeNotification(item({kind: 'pull_comment', data: {number: 4, title: 'T', excerpt: 'Xem'}}));
    expect(comment).toMatchObject({title: 'bob đã bình luận ở pull request #4: T', detail: 'Xem'});
    const unknown = describeNotification(item({kind: 'loai_moi', actor: null}));
    expect(unknown).toEqual({title: 'Có hoạt động mới ở chu/repo', detail: null, to: '/chu/repo'});
  });
});

describe('NotificationsPage (P7-04)', () => {
  it('hiện danh sách với trạng thái chữ "Chưa đọc"/"Đã đọc", đánh dấu tất cả đã đọc', async () => {
    const calls = mockFetch([
      {
        match: url => url.includes('/api/v1/notifications'),
        status: 200,
        body: {
          unreadCount: 1,
          items: [
            item({id: 2, kind: 'pull_open', data: {number: 1, title: 'PR'}}),
            item({id: 1, read: true, data: {branch: 'main', commitCount: 1, headMessage: ''}}),
          ],
        },
      },
      {method: 'POST', match: url => url.endsWith('/notifications/read'), status: 200, body: {unreadCount: 0}},
    ]);
    renderWithProviders(<NotificationsPage />, '/notifications');
    expect(await screen.findByText('bob đã mở pull request #1')).toBeInTheDocument();
    expect(screen.getByText('Chưa đọc')).toBeInTheDocument();
    expect(screen.getByText('Đã đọc')).toBeInTheDocument();
    await user.click(screen.getByRole('button', {name: 'Đánh dấu tất cả đã đọc'}));
    await waitFor(() => {
      expect(calls.some(call => call.startsWith('POST') && call.endsWith('/notifications/read'))).toBe(true);
    });
  });

  it('chưa có thông báo thì báo rỗng', async () => {
    mockFetch([{match: url => url.includes('/api/v1/notifications'), status: 200, body: {unreadCount: 0, items: []}}]);
    renderWithProviders(<NotificationsPage />, '/notifications');
    expect(await screen.findByText('Chưa có thông báo')).toBeInTheDocument();
  });
});

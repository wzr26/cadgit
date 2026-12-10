import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api, type Me} from './client';
import type {components} from './schema';

/**
 * Bình luận, theo dõi và thông báo (P7-04). Kiểu lấy từ `schema.d.ts` sinh từ
 * `spec/openapi.yaml` (P7-02a: trước đây viết tay, khớp nên đổi sang kiểu sinh ra).
 * `data` của thông báo phụ thuộc `kind`; loại lạ vẫn hiện được (P7-06 sẽ thêm loại mới).
 */

export type UserRefLike = components['schemas']['UserRef'];
export type PullComment = components['schemas']['PullComment'];
export type Subscription = components['schemas']['Subscription'];
export type NotificationItem = components['schemas']['Notification'];

function repoPath(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function key(owner: string, repo: string): [string, string] {
  return [owner.toLowerCase(), repo.toLowerCase()];
}

export function usePullComments(owner: string, repo: string, number: number, enabled = true) {
  return useQuery({
    queryKey: ['pull-comments', ...key(owner, repo), number],
    queryFn: () => api<PullComment[]>(`${repoPath(owner, repo)}/pulls/${number}/comments`),
    retry: false,
    enabled,
  });
}

export function useObjectComments(owner: string, repo: string, oid: string, enabled = true) {
  return useQuery({
    queryKey: ['object-comments', ...key(owner, repo), oid.toLowerCase()],
    queryFn: () => api<PullComment[]>(`${repoPath(owner, repo)}/objects/${encodeURIComponent(oid)}/comments`),
    retry: false,
    enabled,
  });
}

export function useCreateComment(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {body: string; oid?: string | null}) =>
      api<PullComment>(`${repoPath(owner, repo)}/pulls/${number}/comments`, {method: 'POST', body: input}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['pull-comments', ...key(owner, repo), number]});
      void queryClient.invalidateQueries({queryKey: ['object-comments', ...key(owner, repo)]});
    },
  });
}

export function useEditComment(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {id: number; body: string}) =>
      api<PullComment>(`${repoPath(owner, repo)}/pulls/${number}/comments/${input.id}`, {
        method: 'PATCH',
        body: {body: input.body},
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['pull-comments', ...key(owner, repo), number]});
      void queryClient.invalidateQueries({queryKey: ['object-comments', ...key(owner, repo)]});
    },
  });
}

export function useDeleteComment(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api<undefined>(`${repoPath(owner, repo)}/pulls/${number}/comments/${id}`, {method: 'DELETE'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['pull-comments', ...key(owner, repo), number]});
      void queryClient.invalidateQueries({queryKey: ['object-comments', ...key(owner, repo)]});
    },
  });
}

export function useSubscription(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: ['subscription', ...key(owner, repo)],
    queryFn: () => api<Subscription>(`${repoPath(owner, repo)}/subscription`),
    retry: false,
    enabled,
  });
}

/** Theo dõi (`subscribed = true`, PUT) hoặc bỏ theo dõi (DELETE). */
export function useSetSubscription(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (subscribed: boolean) =>
      api<Subscription>(`${repoPath(owner, repo)}/subscription`, {method: subscribed ? 'PUT' : 'DELETE'}),
    onSuccess: result => {
      queryClient.setQueryData(['subscription', ...key(owner, repo)], result);
    },
  });
}

export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<{unreadCount: number; items: NotificationItem[]}>('/notifications', {query: {limit: 50}}),
    retry: false,
    enabled,
  });
}

/** Số chưa đọc cho chấm số trên header; làm mới mỗi phút khi tab đang mở. */
export function useUnreadCount(me: Me | null) {
  return useQuery({
    queryKey: ['notifications-unread'],
    queryFn: () => api<{unreadCount: number}>('/notifications/unread-count'),
    retry: false,
    enabled: me !== null,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {ids: number[]} | {all: true}) =>
      api<{unreadCount: number}>('/notifications/read', {method: 'POST', body: input}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['notifications']});
      void queryClient.invalidateQueries({queryKey: ['notifications-unread']});
    },
  });
}

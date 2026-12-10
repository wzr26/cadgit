import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api} from './client';
import type {components} from './schema';

export type LayerSubscription = components['schemas']['LayerSubscription'];

function base(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/layer-subscriptions`;
}

function key(owner: string, repo: string) {
  return ['layer-subscriptions', owner.toLowerCase(), repo.toLowerCase()];
}

/** Các mẫu layer tôi đang theo dõi trong kho (chỉ gọi khi đã đăng nhập). */
export function useLayerSubscriptions(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: key(owner, repo),
    queryFn: () => api<LayerSubscription[]>(base(owner, repo)),
    retry: false,
    enabled,
  });
}

export function useWatchLayer(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pattern: string) =>
      api<LayerSubscription>(`${base(owner, repo)}/${encodeURIComponent(pattern)}`, {method: 'PUT'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: key(owner, repo)});
    },
  });
}

export function useUnwatchLayer(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pattern: string) =>
      api<void>(`${base(owner, repo)}/${encodeURIComponent(pattern)}`, {method: 'DELETE'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: key(owner, repo)});
    },
  });
}

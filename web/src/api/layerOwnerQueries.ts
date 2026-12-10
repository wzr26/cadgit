import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api} from './client';
import type {components} from './schema';

export type LayerOwnerRule = components['schemas']['LayerOwnerRule'];

/** Chủ nhập vào: người (login) hoặc team (slug của tổ chức sở hữu kho bản vẽ). */
export type LayerOwnerInput = {kind: 'user'; login: string} | {kind: 'team'; slug: string};

function base(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/layer-owners`;
}

function key(owner: string, repo: string) {
  return ['layer-owners', owner.toLowerCase(), repo.toLowerCase()];
}

export function useLayerOwners(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: key(owner, repo),
    queryFn: () => api<LayerOwnerRule[]>(base(owner, repo)),
    retry: false,
    enabled,
  });
}

export function useSetLayerOwners(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {pattern: string; owners: LayerOwnerInput[]}) =>
      api<LayerOwnerRule>(`${base(owner, repo)}/${encodeURIComponent(input.pattern)}`, {
        method: 'PUT',
        body: {owners: input.owners},
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: key(owner, repo)});
    },
  });
}

export function useDeleteLayerOwners(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pattern: string) =>
      api<void>(`${base(owner, repo)}/${encodeURIComponent(pattern)}`, {method: 'DELETE'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: key(owner, repo)});
    },
  });
}

import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api, type Pull} from './client';

export type PullFilter = 'open' | 'closed' | 'merged' | 'all';

export function usePulls(owner: string, repo: string, state: PullFilter, enabled = true) {
  return useQuery({
    queryKey: ['pulls', owner.toLowerCase(), repo.toLowerCase(), state],
    queryFn: () =>
      api<Pull[]>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`, {
        query: {state},
      }),
    retry: false,
    enabled,
  });
}

/** Chi tiết PR: có `changes` (danh sách thay đổi), `ahead`, `behind`, `mergeable`. */
export function usePull(owner: string, repo: string, number: number, enabled = true) {
  return useQuery({
    queryKey: ['pull', owner.toLowerCase(), repo.toLowerCase(), number],
    queryFn: () =>
      api<Pull>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}`,
      ),
    retry: false,
    enabled,
  });
}

export interface NewPullInput {
  title: string;
  body?: string;
  head: string;
  base: string;
}

export function useCreatePull(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewPullInput) =>
      api<Pull>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['pulls', owner.toLowerCase(), repo.toLowerCase()]});
    },
  });
}

export function usePatchPull(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {state: 'open' | 'closed'}) =>
      api<Pull>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}`,
        {method: 'PATCH', body: input},
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['pulls', owner.toLowerCase(), repo.toLowerCase()]});
      void queryClient.invalidateQueries({queryKey: ['pull', owner.toLowerCase(), repo.toLowerCase(), number]});
    },
  });
}

/**
 * Merge PR trên server. Thành công thì làm mới mọi dữ liệu kho (nhánh đích
 * đã đổi), để trang Commits và Bản vẽ không còn hiện số cũ.
 */
export function useMergePull(owner: string, repo: string, number: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<Pull>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}/merge`,
        {method: 'POST'},
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}

import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api} from './client';

/** Quy tắc ảnh hưởng (`spec/openapi.yaml` — ImpactRule). */
export interface ImpactRule {
  id: number;
  sourcePattern: string;
  targetPattern: string;
  /** Đơn vị bản vẽ (`units` của kho bản vẽ), không phải mét trên bản đồ nền. */
  distance: number;
  units: string;
  createdAt: string;
  updatedAt: string;
}

export interface ImpactRuleInput {
  sourcePattern: string;
  targetPattern: string;
  distance: number;
}

/** Một object phụ thuộc cần xem lại (ImpactFlag). */
export interface ImpactFlag {
  id: number;
  ruleId: number | null;
  targetOid: string;
  targetLayer: string | null;
  sourceOid: string;
  sourceLayer: string | null;
  sourceCommit: string;
  distance: number;
  state: 'open' | 'resolved';
  createdAt: string;
  resolvedCommit: string | null;
  resolvedAt: string | null;
  resolvedBy: {id: number; login: string | null} | null;
}

export interface ImpactFlagList {
  total: number;
  flags: ImpactFlag[];
}

export interface ImpactForecastItem {
  ruleId: number;
  sourceOid: string;
  sourceLayer: string;
  targetOid: string;
  targetLayer: string;
  distance: number;
}

export interface ImpactForecast {
  applicable: boolean;
  count: number;
  truncated: boolean;
  items: ImpactForecastItem[];
}

function base(owner: string, repo: string): string {
  return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function keyOf(owner: string, repo: string): string[] {
  return [owner.toLowerCase(), repo.toLowerCase()];
}

export function useImpactRules(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: ['impact-rules', ...keyOf(owner, repo)],
    queryFn: () => api<ImpactRule[]>(`${base(owner, repo)}/impact-rules`),
    retry: false,
    enabled,
  });
}

function invalidateImpact(queryClient: ReturnType<typeof useQueryClient>, owner: string, repo: string) {
  void queryClient.invalidateQueries({queryKey: ['impact-rules', ...keyOf(owner, repo)]});
  void queryClient.invalidateQueries({queryKey: ['impact-flags', ...keyOf(owner, repo)]});
}

export function useSaveImpactRule(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ImpactRuleInput & {id?: number}) =>
      input.id === undefined
        ? api<ImpactRule>(`${base(owner, repo)}/impact-rules`, {
            method: 'POST',
            body: {
              sourcePattern: input.sourcePattern,
              targetPattern: input.targetPattern,
              distance: input.distance,
            },
          })
        : api<ImpactRule>(`${base(owner, repo)}/impact-rules/${input.id}`, {
            method: 'PUT',
            body: {
              sourcePattern: input.sourcePattern,
              targetPattern: input.targetPattern,
              distance: input.distance,
            },
          }),
    onSuccess: () => {
      invalidateImpact(queryClient, owner, repo);
    },
  });
}

export function useDeleteImpactRule(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<unknown>(`${base(owner, repo)}/impact-rules/${id}`, {method: 'DELETE'}),
    onSuccess: () => {
      invalidateImpact(queryClient, owner, repo);
    },
  });
}

/** Cờ của một ref (cờ đang mở chỉ gồm object còn có mặt ở ref đó). */
export function useImpactFlags(
  owner: string,
  repo: string,
  ref: string,
  state: 'open' | 'resolved' | 'all' = 'open',
  enabled = true,
) {
  return useQuery({
    queryKey: ['impact-flags', ...keyOf(owner, repo), ref, state],
    queryFn: () =>
      api<ImpactFlagList>(`${base(owner, repo)}/impact-flags`, {query: {ref, state, limit: 5000}}),
    retry: false,
    enabled,
  });
}

export function useResolveImpactFlag(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      api<ImpactFlag>(`${base(owner, repo)}/impact-flags/${id}/resolve`, {method: 'POST'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['impact-flags', ...keyOf(owner, repo)]});
    },
  });
}

/** Dự báo ảnh hưởng nếu merge PR (tính khi mở trang, không lưu cờ). */
export function usePullImpact(owner: string, repo: string, number: number, enabled = true) {
  return useQuery({
    queryKey: ['pull-impact', ...keyOf(owner, repo), number],
    queryFn: () => api<ImpactForecast>(`${base(owner, repo)}/pulls/${number}/impact`),
    retry: false,
    enabled,
  });
}

import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api} from './client';
import type {BranchRule} from '../lib/branchProtection';

/** Quy tắc bảo vệ nhánh của repo (đọc được với quyền Read). */
export function useBranchProtections(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: ['branch-protection', owner.toLowerCase(), repo.toLowerCase()],
    queryFn: () =>
      api<BranchRule[]>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branch-protection`),
    retry: false,
    enabled,
  });
}

export interface SaveRuleInput {
  pattern: string;
  requirePullRequest: boolean;
  requiredApprovals: number;
}

/** Tạo hoặc sửa quy tắc (Admin). Mẫu nhánh được mã hóa trong đường dẫn. */
export function useSaveBranchProtection(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveRuleInput) =>
      api<BranchRule>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branch-protection/${encodeURIComponent(input.pattern)}`,
        {
          method: 'PUT',
          body: {requirePullRequest: input.requirePullRequest, requiredApprovals: input.requiredApprovals},
        },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['branch-protection', owner.toLowerCase(), repo.toLowerCase()]});
    },
  });
}

/** Bỏ quy tắc (Admin). */
export function useDeleteBranchProtection(owner: string, repo: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pattern: string) =>
      api<unknown>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branch-protection/${encodeURIComponent(pattern)}`,
        {method: 'DELETE'},
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['branch-protection', owner.toLowerCase(), repo.toLowerCase()]});
    },
  });
}

import {useInfiniteQuery, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';

import {api, ApiError, type AccessToken, type Account, type Branch, type CommitDetail, type CommitSummary, type Compare, type DiffGeoJSON, type EventItem, type FeatureCollection, type FeedEvent, type LayerSummary, type Me, type ObjectHistoryEntry, type Org, type OrgMember, type PermissionInfo, type Pull, type Repo, type RepoStats, type Team} from './client';

export const queryKeys = {
  me: ['me'] as const,
  repos: ['repos'] as const,
  orgs: ['orgs'] as const,
  repo: (owner: string, repo: string) => ['repo', owner.toLowerCase(), repo.toLowerCase()] as const,
  branches: (owner: string, repo: string) =>
    ['branches', owner.toLowerCase(), repo.toLowerCase()] as const,
  layers: (owner: string, repo: string, ref: string) =>
    ['layers', owner.toLowerCase(), repo.toLowerCase(), ref] as const,
  features: (owner: string, repo: string, ref: string) =>
    ['features', owner.toLowerCase(), repo.toLowerCase(), ref] as const,
};

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: () => api<Me>('/me'),
    retry: false,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {username: string; password: string}) =>
      api<Me>('/auth/login', {method: 'POST', body: input}),
    onSuccess: me => {
      queryClient.setQueryData(queryKeys.me, me);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<unknown>('/auth/logout', {method: 'POST'}),
    onSuccess: () => {
      queryClient.setQueryData(queryKeys.me, null);
      void queryClient.invalidateQueries();
    },
  });
}

export interface AuthConfig {
  signupMode: 'open' | 'closed';
  emailVerificationRequired: boolean;
  termsVersion: string;
  oauthProviders: string[];
}

export function useAuthConfig() {
  return useQuery({
    queryKey: ['auth-config'],
    queryFn: () => api<AuthConfig>('/auth/config'),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export interface SignupInput {
  login: string;
  email: string;
  password: string;
  acceptTerms: boolean;
  termsVersion: string;
}

export function useSignup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SignupInput) => api<Me>('/auth/signup', {method: 'POST', body: input}),
    onSuccess: me => {
      queryClient.setQueryData(queryKeys.me, me);
    },
  });
}

export function useVerifyEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api<unknown>('/auth/email/verify', {method: 'POST', body: {token}}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: queryKeys.me});
    },
  });
}

export function useResendEmail() {
  return useMutation({
    mutationFn: () => api<unknown>('/auth/email/resend', {method: 'POST'}),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (email: string) => api<{message: string}>('/auth/password/forgot', {method: 'POST', body: {email}}),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: (input: {token: string; password: string}) =>
      api<unknown>('/auth/password/reset', {method: 'POST', body: input}),
  });
}

export function useOAuthComplete() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {ticket: string; login: string; acceptTerms: boolean; termsVersion: string}) =>
      api<Me>('/auth/oauth/complete', {method: 'POST', body: input}),
    onSuccess: me => {
      queryClient.setQueryData(queryKeys.me, me);
    },
  });
}

export interface OAuthIdentity {
  provider: string;
  email: string | null;
  createdAt: string;
}

export function useIdentities(enabled = true) {
  return useQuery({
    queryKey: ['identities'],
    queryFn: () => api<OAuthIdentity[]>('/me/identities'),
    retry: false,
    enabled,
  });
}

export function useUnlinkIdentity() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (provider: string) => api<unknown>(`/me/identities/${encodeURIComponent(provider)}`, {method: 'DELETE'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['identities']});
    },
  });
}

export function useUpdateEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {email: string; password: string}) =>
      api<{message: string}>('/me/email', {method: 'PATCH', body: input}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: queryKeys.me});
    },
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {password?: string; confirmLogin?: string}) =>
      api<{message: string; deletedRepos: number}>('/me', {method: 'DELETE', body: input}),
    onSuccess: () => {
      queryClient.setQueryData(queryKeys.me, null);
      void queryClient.invalidateQueries();
    },
  });
}

/** Kiểm tra tên đăng nhập đã tồn tại chưa (`GET /users/:login`: 200 = trùng). */
export function useLoginAvailability(login: string, enabled = true) {
  return useQuery({
    queryKey: ['login-check', login.toLowerCase()],
    queryFn: async () => {
      try {
        await api<unknown>(`/users/${encodeURIComponent(login)}`);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return false;
        throw error;
      }
    },
    retry: false,
    enabled: enabled && login.trim().length > 0,
    staleTime: 30_000,
  });
}

export function useMyRepos() {
  return useQuery({
    queryKey: queryKeys.repos,
    queryFn: () => api<Repo[]>('/repos', {query: {limit: 200}}),
  });
}

/** Tài khoản theo login (người dùng hoặc tổ chức) cho trang hồ sơ `/:owner`. */
export function useAccount(login: string, enabled = true) {
  return useQuery({
    queryKey: ['account', login.toLowerCase()],
    queryFn: () => api<Account>(`/users/${encodeURIComponent(login)}`),
    retry: false,
    enabled: enabled && login.trim().length > 0,
  });
}

/** Repo của một chủ sở hữu mà người xem thấy được (trang hồ sơ). */
export function useOwnerRepos(owner: string, enabled = true) {
  return useQuery({
    queryKey: ['owner-repos', owner.toLowerCase()],
    queryFn: () => api<Repo[]>('/repos', {query: {owner, limit: 200}}),
    retry: false,
    enabled: enabled && owner.trim().length > 0,
  });
}

export interface FeedPage {
  items: FeedEvent[];
  nextBefore: number | null;
}

/** Luồng hoạt động cho dashboard (P6-11): mới nhất trước, "Tải thêm" bằng `before`. */
export function useFeed(enabled = true) {
  return useInfiniteQuery({
    queryKey: ['feed'],
    queryFn: async ({pageParam}: {pageParam?: number}): Promise<FeedPage> => {
      const items = await api<FeedEvent[]>('/me/events', {
        query: {before: pageParam, limit: 10},
      });
      return {items, nextBefore: items.length === 10 ? (items[items.length - 1]?.id ?? null) : null};
    },
    initialPageParam: undefined as number | undefined,
    getNextPageParam: last => last.nextBefore ?? undefined,
    retry: false,
    enabled,
  });
}

export function useMyOrgs() {
  return useQuery({
    queryKey: queryKeys.orgs,
    queryFn: () => api<Org[]>('/orgs'),
  });
}

export interface NewRepoInput {
  owner: string;
  name: string;
  description?: string;
  visibility: 'private' | 'public';
  units: string;
}

/** Tạo repo cá nhân hoặc của tổ chức (server kiểm tra quyền créer). */
export function useCreateRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewRepoInput) => {
      const {owner, ...body} = input;
      if (owner === '') {
        throw new Error('Thiếu chủ sở hữu.');
      }
      const me = queryClient.getQueryData<Me | null>(queryKeys.me);
      if (me !== null && me !== undefined && owner.toLowerCase() === me.login.toLowerCase()) {
        return api<Repo>('/repos', {method: 'POST', body});
      }
      return api<Repo>(`/orgs/${encodeURIComponent(owner)}/repos`, {method: 'POST', body});
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: queryKeys.repos});
    },
  });
}

export function useRepo(owner: string, repo: string) {
  return useQuery({
    queryKey: queryKeys.repo(owner, repo),
    queryFn: () => api<Repo>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`),
    retry: false,
  });
}

export function useBranches(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.branches(owner, repo),
    queryFn: () =>
      api<Branch[]>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches`),
    retry: false,
    enabled,
  });
}

/** Số liệu repo cho cột "Giới thiệu" của tab "Bản vẽ" (P6-10). */
export function useStats(owner: string, repo: string, ref?: string, enabled = true) {
  return useQuery({
    queryKey: ['stats', owner.toLowerCase(), repo.toLowerCase(), ref ?? ''],
    queryFn: () =>
      api<RepoStats>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/stats`,
        {query: {ref}},
      ),
    retry: false,
    enabled,
  });
}

export function useLayers(owner: string, repo: string, ref: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.layers(owner, repo, ref),
    queryFn: () =>
      api<LayerSummary[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/layers`,
        {query: {ref}},
      ),
    retry: false,
    enabled,
  });
}

export function useFeatures(owner: string, repo: string, ref: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.features(owner, repo, ref),
    queryFn: () =>
      api<FeatureCollection>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/features`,
        {query: {ref}},
      ),
    retry: false,
    enabled,
    staleTime: 60_000,
  });
}

export interface CommitsFilter {
  ref: string;
  layer?: string;
  limit?: number;
}

export function useCommits(owner: string, repo: string, filter: CommitsFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: ['commits', owner.toLowerCase(), repo.toLowerCase(), filter.ref, filter.layer ?? '', filter.limit ?? 30],
    queryFn: ({pageParam}: {pageParam?: string}) =>
      api<{items: CommitSummary[]; nextBefore: string | null}>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits`,
        {
          query: {
            ref: filter.ref,
            layer: filter.layer,
            limit: filter.limit ?? 30,
            before: pageParam,
          },
        },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: last => last.nextBefore ?? undefined,
    retry: false,
    enabled,
  });
}

export function useCommitDetail(owner: string, repo: string, hash: string, enabled = true) {
  return useQuery({
    queryKey: ['commit', owner.toLowerCase(), repo.toLowerCase(), hash.toLowerCase()],
    queryFn: () =>
      api<CommitDetail>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(hash)}`,
      ),
    retry: false,
    enabled,
  });
}

export function useCommitDiff(owner: string, repo: string, hash: string, enabled = true) {
  return useQuery({
    queryKey: ['commit-diff', owner.toLowerCase(), repo.toLowerCase(), hash.toLowerCase()],
    queryFn: () =>
      api<DiffGeoJSON>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(hash)}/diff`,
      ),
    retry: false,
    enabled,
    staleTime: 60_000,
  });
}

/** Diff so với cha thứ hai của commit merge (qua compare `P2...H`). */
export function useCompareDiff(owner: string, repo: string, range: string, enabled = true) {
  return useQuery({
    queryKey: ['compare-diff', owner.toLowerCase(), repo.toLowerCase(), range],
    queryFn: () =>
      api<DiffGeoJSON>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${encodeURIComponent(range)}`,
        {query: {format: 'geojson'}},
      ),
    retry: false,
    enabled,
    staleTime: 60_000,
  });
}

/** So sánh tóm tắt hai vế (commits, changes, ahead/behind, tổ tiên chung). */
export function useCompareSummary(owner: string, repo: string, range: string, enabled = true) {
  return useQuery({
    queryKey: ['compare', owner.toLowerCase(), repo.toLowerCase(), range],
    queryFn: () =>
      api<Compare>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${encodeURIComponent(range)}`,
        {query: {format: 'summary'}},
      ),
    retry: false,
    enabled,
    staleTime: 60_000,
  });
}

/** Lịch sử một object (mới nhất trước). */
export function useObjectHistory(owner: string, repo: string, oid: string, enabled = true) {
  return useQuery({
    queryKey: ['object-history', owner.toLowerCase(), repo.toLowerCase(), oid.toLowerCase()],
    queryFn: () =>
      api<ObjectHistoryEntry[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/objects/${encodeURIComponent(oid)}/history`,
      ),
    retry: false,
    enabled,
  });
}

export interface CreateOrgInput {
  login: string;
  displayName?: string;
  description?: string;
  defaultRepoPermission: string;
}

export function useOrg(org: string, enabled = true) {
  return useQuery({
    queryKey: ['org', org.toLowerCase()],
    queryFn: () => api<Org>(`/orgs/${encodeURIComponent(org)}`),
    retry: false,
    enabled,
  });
}

export function useCreateOrg() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateOrgInput) => api<Org>('/orgs', {method: 'POST', body: input}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: queryKeys.orgs});
    },
  });
}

export function useUpdateOrg() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; body: {displayName?: string; description?: string; defaultRepoPermission?: string}}) =>
      api<Org>(`/orgs/${encodeURIComponent(input.org)}`, {method: 'PATCH', body: input.body}),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({queryKey: ['org', variables.org.toLowerCase()]});
      void queryClient.invalidateQueries({queryKey: queryKeys.orgs});
    },
  });
}

export function useDeleteOrg() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; confirm: string}) =>
      api<unknown>(`/orgs/${encodeURIComponent(input.org)}`, {
        method: 'DELETE',
        query: {confirm: input.confirm},
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: queryKeys.orgs});
      void queryClient.invalidateQueries({queryKey: queryKeys.repos});
    },
  });
}

export function useOrgRepos(org: string, enabled = true) {
  return useQuery({
    queryKey: ['org-repos', org.toLowerCase()],
    queryFn: () => api<Repo[]>(`/orgs/${encodeURIComponent(org)}/repos`),
    retry: false,
    enabled,
  });
}

export function useOrgMembers(org: string, enabled = true) {
  return useQuery({
    queryKey: ['org-members', org.toLowerCase()],
    queryFn: () => api<OrgMember[]>(`/orgs/${encodeURIComponent(org)}/members`),
    retry: false,
    enabled,
  });
}

export function useAddOrgMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; login: string; role: string}) =>
      api<unknown>(`/orgs/${encodeURIComponent(input.org)}/members/${encodeURIComponent(input.login)}`, {
        method: 'PUT',
        body: {role: input.role},
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({queryKey: ['org-members', variables.org.toLowerCase()]});
    },
  });
}

export function useRemoveOrgMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; login: string}) =>
      api<unknown>(`/orgs/${encodeURIComponent(input.org)}/members/${encodeURIComponent(input.login)}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({queryKey: ['org-members', variables.org.toLowerCase()]});
      void queryClient.invalidateQueries({queryKey: ['org', variables.org.toLowerCase()]});
    },
  });
}

export function useTeams(org: string, enabled = true) {
  return useQuery({
    queryKey: ['teams', org.toLowerCase()],
    queryFn: () => api<Team[]>(`/orgs/${encodeURIComponent(org)}/teams`),
    retry: false,
    enabled,
  });
}

export function useTeam(org: string, slug: string, enabled = true) {
  return useQuery({
    queryKey: ['team', org.toLowerCase(), slug.toLowerCase()],
    queryFn: () => api<Team>(`/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(slug)}`),
    retry: false,
    enabled,
  });
}

export function useCreateTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; name: string; description?: string}) =>
      api<Team>(`/orgs/${encodeURIComponent(input.org)}/teams`, {method: 'POST', body: {name: input.name, description: input.description}}),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({queryKey: ['teams', variables.org.toLowerCase()]});
    },
  });
}

export function useDeleteTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; slug: string}) =>
      api<unknown>(`/orgs/${encodeURIComponent(input.org)}/teams/${encodeURIComponent(input.slug)}`, {
        method: 'DELETE',
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({queryKey: ['teams', variables.org.toLowerCase()]});
    },
  });
}

export function useTeamMembers(org: string, slug: string, enabled = true) {
  return useQuery({
    queryKey: ['team-members', org.toLowerCase(), slug.toLowerCase()],
    queryFn: () => api<Account[]>(`/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(slug)}/members`),
    retry: false,
    enabled,
  });
}

export function useAddTeamMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; slug: string; login: string}) =>
      api<unknown>(
        `/orgs/${encodeURIComponent(input.org)}/teams/${encodeURIComponent(input.slug)}/members/${encodeURIComponent(input.login)}`,
        {method: 'PUT'},
      ),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['team-members', variables.org.toLowerCase(), variables.slug.toLowerCase()],
      });
    },
  });
}

export function useRemoveTeamMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; slug: string; login: string}) =>
      api<unknown>(
        `/orgs/${encodeURIComponent(input.org)}/teams/${encodeURIComponent(input.slug)}/members/${encodeURIComponent(input.login)}`,
        {method: 'DELETE'},
      ),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['team-members', variables.org.toLowerCase(), variables.slug.toLowerCase()],
      });
    },
  });
}

export interface TeamRepoEntry {
  repo: Repo;
  permission: string;
}

export function useTeamRepos(org: string, slug: string, enabled = true) {
  return useQuery({
    queryKey: ['team-repos', org.toLowerCase(), slug.toLowerCase()],
    queryFn: () =>
      api<TeamRepoEntry[]>(`/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(slug)}/repos`),
    retry: false,
    enabled,
  });
}

export function useSetTeamRepoPermission() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {org: string; slug: string; owner: string; repo: string; permission: string}) =>
      api<unknown>(
        `/orgs/${encodeURIComponent(input.org)}/teams/${encodeURIComponent(input.slug)}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`,
        {method: 'PUT', body: {permission: input.permission}},
      ),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['team-repos', variables.org.toLowerCase(), variables.slug.toLowerCase()],
      });
    },
  });
}

export function useSearchUsers(query: string, enabled = true) {
  return useQuery({
    queryKey: ['users-search', query],
    queryFn: () => api<Account[]>('/users', {query: {q: query, limit: 10}}),
    retry: false,
    enabled: enabled && query.trim().length > 0,
    staleTime: 30_000,
  });
}

export function useMyPermission(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: ['permission', owner.toLowerCase(), repo.toLowerCase()],
    queryFn: () =>
      api<PermissionInfo>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/permission`),
    retry: false,
    enabled,
  });
}

export interface UpdateRepoInput {
  owner: string;
  repo: string;
  body: {name?: string; description?: string; visibility?: string; defaultBranch?: string};
}

export function useUpdateRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateRepoInput) =>
      api<Repo>(`/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`, {
        method: 'PATCH',
        body: input.body,
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['repo', variables.owner.toLowerCase(), variables.repo.toLowerCase()],
      });
      void queryClient.invalidateQueries({queryKey: queryKeys.repos});
    },
  });
}

export function useDeleteRepo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {owner: string; repo: string; confirm: string}) =>
      api<unknown>(`/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`, {
        method: 'DELETE',
        query: {confirm: input.confirm},
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: queryKeys.repos});
    },
  });
}

export interface CollaboratorEntry {
  user: Account;
  permission: string;
  outsideCollaborator?: boolean;
}

export function useCollaborators(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: ['collaborators', owner.toLowerCase(), repo.toLowerCase()],
    queryFn: () =>
      api<CollaboratorEntry[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/collaborators`,
      ),
    retry: false,
    enabled,
  });
}

export function useSetCollaborator() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {owner: string; repo: string; login: string; permission: string}) =>
      api<unknown>(
        `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/collaborators/${encodeURIComponent(input.login)}`,
        {method: 'PUT', body: {permission: input.permission}},
      ),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['collaborators', variables.owner.toLowerCase(), variables.repo.toLowerCase()],
      });
    },
  });
}

export function useRemoveCollaborator() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {owner: string; repo: string; login: string}) =>
      api<unknown>(
        `/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/collaborators/${encodeURIComponent(input.login)}`,
        {method: 'DELETE'},
      ),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['collaborators', variables.owner.toLowerCase(), variables.repo.toLowerCase()],
      });
    },
  });
}

export function useTokens(enabled = true) {
  return useQuery({
    queryKey: ['tokens'],
    queryFn: () => api<AccessToken[]>('/me/tokens'),
    retry: false,
    enabled,
  });
}

export function useCreateToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {name: string}) =>
      api<AccessToken & {token: string}>('/me/tokens', {method: 'POST', body: input}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['tokens']});
    },
  });
}

export function useRevokeToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {id: number}) => api<unknown>(`/me/tokens/${input.id}`, {method: 'DELETE'}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['tokens']});
    },
  });
}

export function useRepoEvents(owner: string, repo: string, enabled = true) {
  return useQuery({
    queryKey: ['events', owner.toLowerCase(), repo.toLowerCase()],
    queryFn: () =>
      api<EventItem[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/events`,
        {query: {limit: 100}},
      ),
    retry: false,
    enabled,
  });
}

export function useAllUsers(enabled = true) {
  return useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api<Account[]>('/users', {query: {limit: 100}}),
    retry: false,
    enabled,
  });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {login: string; displayName?: string; password: string; isSiteAdmin?: boolean}) =>
      api<Account>('/admin/users', {method: 'POST', body: input}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['admin-users']});
    },
  });
}

export function usePatchUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      login: string;
      body: {displayName?: string; password?: string; disabled?: boolean; isSiteAdmin?: boolean};
    }) => api<Account>(`/admin/users/${encodeURIComponent(input.login)}`, {method: 'PATCH', body: input.body}),
    onSuccess: () => {
      void queryClient.invalidateQueries({queryKey: ['admin-users']});
    },
  });
}

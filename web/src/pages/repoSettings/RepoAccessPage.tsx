import {useState} from 'react';
import {Box, Button, Flash, Heading, Label, Text} from '@primer/react';
import {Link as RouterLink, useParams} from 'react-router-dom';

import {ApiError, type Account} from '../../api/client';
import {
  useCollaborators,
  useMyPermission,
  useRemoveCollaborator,
  useRepo,
  useSetCollaborator,
  useSetTeamRepoPermission,
  useTeams,
  useTeamRepos,
} from '../../api/queries';
import {Avatar} from '../../components/Avatar';
import {RepoHeader} from '../../components/RepoHeader';
import {RepoTabsBar} from '../../components/RepoTabsBar';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {PermissionSelect, UserPicker} from '../../components/UserPicker';
import {hasPermissionAtLeast, PERMISSION_INFO, type RepoPermission} from '../../lib/permissions';

/**
 * Collaborators and teams (cần Admin): cộng tác viên trực tiếp (tìm + thêm
 * người có tài khoản, 5 mức quyền, dấu *outside), team của tổ chức có quyền
 * trên repo (đổi mức, gỡ). Server là hàng rào cuối.
 */
export function RepoAccessPage() {
  const params = useParams();
  const owner = params.owner ?? '';
  const repo = params.repo ?? '';

  const repoQuery = useRepo(owner, repo);
  const permissionQuery = useMyPermission(owner, repo, repoQuery.isSuccess);
  const collaboratorsQuery = useCollaborators(owner, repo, repoQuery.isSuccess);
  const [formError, setFormError] = useState<string | null>(null);

  const permission = permissionQuery.data?.permission ?? repoQuery.data?.myPermission ?? null;
  const isAdmin = hasPermissionAtLeast(permission, 'admin');
  const collaborators = collaboratorsQuery.data ?? [];
  const isOrgRepo = repoQuery.data?.owner.kind === 'org';

  if (repoQuery.isLoading) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (repoQuery.isError) {
    const error = repoQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) {
      return <NoAccessState title="Không tìm thấy kho bản vẽ" />;
    }
    return (
      <ErrorState
        message="Không tải được kho bản vẽ."
        onRetry={() => {
          void repoQuery.refetch();
        }}
      />
    );
  }
  const data = repoQuery.data;
  if (data === undefined) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (!isAdmin) {
    return (
      <Box>
        <RepoHeader repo={data} />
        <RepoTabsBar repo={data} current="settings" />
        <Box sx={{py: 3}}>
          <NoAccessState
            title="Không có quyền"
            hint={<>Trang cộng tác viên cần quyền Admin; quyền của bạn: {permission ?? 'không có'}.</>}
          />
        </Box>
      </Box>
    );
  }

  return (
    <Box>
      <RepoHeader repo={data} />
      <RepoTabsBar repo={data} current="settings" />
      <Box sx={{py: 3}}>
        <Heading as="h2" sx={{fontSize: 2, mb: 1}}>
          Collaborators and teams
        </Heading>
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mb: 3}}>
          {Object.entries(PERMISSION_INFO)
            .map(([level, info]) => `${info.label}: ${info.description}`)
            .join(' ')}
        </Text>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 3}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <CollaboratorSection
          owner={data.owner.login}
          repo={data.name}
          collaborators={collaborators}
          loading={collaboratorsQuery.isLoading}
          failed={collaboratorsQuery.isError}
          onRetry={() => {
            void collaboratorsQuery.refetch();
          }}
          onError={setFormError}
        />
        {isOrgRepo ? <TeamAccessSection owner={data.owner.login} repo={data.name} onError={setFormError} /> : null}
      </Box>
    </Box>
  );
}

function CollaboratorSection({
  owner,
  repo,
  collaborators,
  loading,
  failed,
  onRetry,
  onError,
}: {
  owner: string;
  repo: string;
  collaborators: Array<{user: Account; permission: string; outsideCollaborator?: boolean}>;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onError: (message: string | null) => void;
}) {
  const setMutation = useSetCollaborator();
  const removeMutation = useRemoveCollaborator();

  async function add(account: Account) {
    onError(null);
    try {
      await setMutation.mutateAsync({owner, repo, login: account.login, permission: 'read'});
    } catch (error) {
      onError(error instanceof ApiError ? error.message : 'Thêm cộng tác viên thất bại.');
    }
  }

  if (loading) return <LoadingState label="Đang tải cộng tác viên…" />;
  if (failed) {
    return (
      <ErrorState
        message="Không tải được danh sách cộng tác viên (cần Admin)."
        onRetry={onRetry}
      />
    );
  }
  return (
    <Box sx={{mb: 4}}>
      <Heading as="h3" sx={{fontSize: 1, mb: 2}}>
        Cộng tác viên ({collaborators.length})
      </Heading>
      <Box sx={{mb: 2, maxWidth: '480px'}}>
        <UserPicker mode="search" onPick={account => void add(account)} label="Thêm cộng tác viên" />
      </Box>
      {collaborators.length === 0 ? (
        <EmptyState title="Chưa có cộng tác viên nào" />
      ) : (
        <Box
          as="ul"
          sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
        >
          {collaborators.map(entry => (
            <Box
              as="li"
              key={entry.user.id}
              sx={{p: 2, display: 'flex', alignItems: 'center', gap: 2, borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}, flexWrap: 'wrap'}}
            >
              <Avatar login={entry.user.login} kind="user" size={20} />
              <Text sx={{fontWeight: '600'}}>{entry.user.login}</Text>
              {entry.outsideCollaborator === true ? (
                <Label variant="attention" size="small">
                  *outside
                </Label>
              ) : null}
              <Box sx={{flexGrow: 1}} />
              <PermissionSelect
                value={entry.permission as RepoPermission}
                onChange={permission => {
                  onError(null);
                  setMutation.mutate(
                    {owner, repo, login: entry.user.login, permission},
                    {onError: error => onError(error instanceof ApiError ? error.message : 'Đổi quyền thất bại.')},
                  );
                }}
                label={`Quyền của ${entry.user.login}`}
              />
              <Button
                size="small"
                variant="danger"
                disabled={removeMutation.isPending}
                onClick={() => {
                  onError(null);
                  removeMutation.mutate(
                    {owner, repo, login: entry.user.login},
                    {onError: error => onError(error instanceof ApiError ? error.message : 'Gỡ thất bại.')},
                  );
                }}
              >
                Gỡ
              </Button>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

function TeamAccessSection({owner, repo, onError}: {owner: string; repo: string; onError: (m: string | null) => void}) {
  const teamsQuery = useTeams(owner, true);
  const setPermission = useSetTeamRepoPermission();
  const teams = teamsQuery.data ?? [];

  if (teamsQuery.isLoading) return <LoadingState label="Đang tải team…" />;
  if (teamsQuery.isError) {
    return (
      <ErrorState
        message="Không tải được danh sách team."
        onRetry={() => {
          void teamsQuery.refetch();
        }}
      />
    );
  }
  return (
    <Box>
      <Heading as="h3" sx={{fontSize: 1, mb: 2}}>
        Team có quyền trên kho bản vẽ
      </Heading>
      {teams.length === 0 ? (
        <EmptyState title="Tổ chức chưa có team nào" />
      ) : (
        <Box>
          {teams.map(team => (
            <TeamRepoRow
              key={team.id}
              org={owner}
              slug={team.slug}
              name={team.name}
              repo={repo}
              onError={onError}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

function TeamRepoRow({
  org,
  slug,
  name,
  repo,
  onError,
}: {
  org: string;
  slug: string;
  name: string;
  repo: string;
  onError: (m: string | null) => void;
}) {
  const reposQuery = useTeamRepos(org, slug, true);
  const setPermission = useSetTeamRepoPermission();
  const entry = (reposQuery.data ?? []).find(
    item => item.repo.name.toLowerCase() === repo.toLowerCase(),
  );
  if (reposQuery.isLoading) return null;
  if (reposQuery.isError) {
    return (
      <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mb: 2}}>
        Không tải được quyền của team {name} trên kho bản vẽ này.
      </Text>
    );
  }
  if (entry === undefined) return null;
  return (
    <Box
      sx={{p: 2, display: 'flex', alignItems: 'center', gap: 2, border: 1, borderColor: 'border.default', borderRadius: 2, mb: 2, flexWrap: 'wrap'}}
    >
      <Text sx={{fontWeight: '600'}}>{name}</Text>
      <Text sx={{color: 'fg.muted', fontSize: 1}}>{slug}</Text>
      <Box sx={{flexGrow: 1}} />
      <PermissionSelect
        value={entry.permission as RepoPermission}
        onChange={permission => {
          onError(null);
          setPermission.mutate(
            {org, slug, owner: org, repo, permission},
            {onError: error => onError(error instanceof ApiError ? error.message : 'Đổi quyền thất bại.')},
          );
        }}
        label={`Quyền của team ${name} trên ${repo}`}
      />
    </Box>
  );
}

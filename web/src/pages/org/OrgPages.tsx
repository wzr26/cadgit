import {useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Flash, FormControl, Text, TextInput} from '@primer/react';
import {SearchIcon} from '@primer/octicons-react';
import {useNavigate, useParams} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useCreateOrg, useOrg, useOrgRepos} from '../../api/queries';
import {Breadcrumb} from '../../components/Breadcrumb';
import {RepoList} from '../../components/RepoList';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';
import {BasePermissionSelect} from '../../components/UserPicker';
import type {BasePermission} from '../../lib/permissions';
import {validateDescription} from '../../lib/validate';

const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function friendlyError(error: unknown): {field: 'login' | 'form'; message: string} {
  if (error instanceof ApiError) {
    if (error.status === 409) return {field: 'login', message: 'Tên tổ chức đã tồn tại.'};
    if (error.status === 422) return {field: 'form', message: error.message};
    if (error.code === 'network_error') return {field: 'form', message: error.message};
    return {field: 'form', message: error.message};
  }
  return {field: 'form', message: 'Tạo tổ chức thất bại. Hãy thử lại.'};
}

/** Trang tạo tổ chức (bất kỳ ai đăng nhập cũng tạo được). */
export function OrgNewPage() {
  const navigate = useNavigate();
  const createMutation = useCreateOrg();
  const [login, setLogin] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultPermission, setDefaultPermission] = useState<BasePermission>('read');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = login.trim();
    if (!LOGIN_PATTERN.test(trimmed)) {
      setLoginError('Tên đăng nhập: chữ/số, bắt đầu bằng chữ/số, tối đa 39 ký tự, gạch nối ở giữa.');
      return;
    }
    const badDescription = validateDescription(description);
    if (badDescription !== null) {
      setFormError(badDescription);
      return;
    }
    setLoginError(null);
    setFormError(null);
    try {
      const org = await createMutation.mutateAsync({
        login: trimmed,
        displayName: displayName.trim() === '' ? undefined : displayName.trim(),
        description: description.trim() === '' ? undefined : description.trim(),
        defaultRepoPermission: defaultPermission,
      });
      navigate(`/orgs/${org.login}`);
    } catch (error) {
      const friendly = friendlyError(error);
      if (friendly.field === 'login') setLoginError(friendly.message);
      else setFormError(friendly.message);
    }
  }

  return (
    <Box sx={{maxWidth: '640px'}}>
      <Breadcrumb items={[{label: 'Trang chủ', to: '/'}, {label: 'New organization'}]} />
      <Box
        as="form"
        onSubmit={e => {
          void onSubmit(e);
        }}
      >
        <Box as="h1" sx={{fontSize: 4, fontWeight: '600', mb: 1}}>
          Tạo tổ chức mới
        </Box>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 3}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <FormControl required id="org-login">
          <FormControl.Label>Tên đăng nhập tổ chức</FormControl.Label>
          <TextInput
            value={login}
            onChange={e => {
              setLogin(e.target.value);
              setLoginError(null);
            }}
            placeholder="mo-than-a"
            block
            validationStatus={loginError !== null ? 'error' : undefined}
            aria-describedby={loginError !== null ? 'org-login-error' : undefined}
          />
          {loginError !== null ? (
            <FormControl.Validation id="org-login-error" variant="error">
              {loginError}
            </FormControl.Validation>
          ) : (
            <FormControl.Caption>Dùng trong URL, không đổi được sau khi tạo.</FormControl.Caption>
          )}
        </FormControl>
        <Box sx={{mt: 3}}>
          <FormControl id="org-display">
            <FormControl.Label>Tên hiển thị (không bắt buộc)</FormControl.Label>
            <TextInput
              value={displayName}
              onChange={e => {
                setDisplayName(e.target.value);
              }}
              block
            />
          </FormControl>
        </Box>
        <Box sx={{mt: 3}}>
          <FormControl id="org-description">
            <FormControl.Label>Mô tả (không bắt buộc)</FormControl.Label>
            <TextInput
              value={description}
              onChange={e => {
                setDescription(e.target.value);
              }}
              block
            />
          </FormControl>
        </Box>
        <Box sx={{mt: 3}}>
          <BasePermissionSelect value={defaultPermission} onChange={setDefaultPermission} label="Quyền mặc định của kho bản vẽ" />
          <Box sx={{color: 'fg.muted', fontSize: 1, mt: 1}}>
            Thành viên mới tự động có quyền này trên mọi kho bản vẽ của tổ chức.
          </Box>
        </Box>
        <Button type="submit" variant="primary" disabled={createMutation.isPending} sx={{mt: 3}}>
          {createMutation.isPending ? 'Đang tạo…' : 'Tạo tổ chức'}
        </Button>
      </Box>
    </Box>
  );
}

/** Tab Repositories của tổ chức: lọc + nhãn Private/Public. */
export function OrgReposTab() {
  const params = useParams();
  const orgLogin = params.org ?? params.owner ?? '';
  return <OrgReposInner orgLogin={orgLogin} />;
}

function OrgReposInner({orgLogin}: {orgLogin: string}) {
  const reposQuery = useOrgRepos(orgLogin);
  const [filter, setFilter] = useState('');
  if (reposQuery.isLoading) return <LoadingState label="Đang tải kho bản vẽ…" />;
  if (reposQuery.isError || reposQuery.data === undefined) {
    return (
      <ErrorState
        message="Không tải được danh sách kho bản vẽ."
        onRetry={() => {
          void reposQuery.refetch();
        }}
      />
    );
  }
  const needle = filter.trim().toLowerCase();
  const repos = reposQuery.data.filter(repo =>
    needle === '' ? true : repo.name.toLowerCase().includes(needle),
  );
  return (
    <Box>
      <Box sx={{mb: 2, maxWidth: '400px'}}>
        <TextInput
          leadingVisual={SearchIcon}
          aria-label="Lọc kho bản vẽ theo tên"
          placeholder="Lọc theo tên…"
          value={filter}
          onChange={e => {
            setFilter(e.target.value);
          }}
          block
        />
      </Box>
      {repos.length === 0 && needle !== '' ? (
        <EmptyState title="Không tìm thấy kết quả nào" />
      ) : (
        <RepoList repos={repos} emptyTitle="Tổ chức chưa có kho bản vẽ nào" />
      )}
    </Box>
  );
}

export function OrgPage() {
  return <OrgReposTab />;
}

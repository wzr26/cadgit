import {useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Checkbox, Flash, FormControl, Heading, Label, Text, TextInput} from '@primer/react';

import {ApiError} from '../../api/client';
import {useAllUsers, useCreateUser, usePatchUser} from '../../api/queries';
import {useAuth} from '../../auth/AuthContext';
import {Avatar} from '../../components/Avatar';
import {Breadcrumb} from '../../components/Breadcrumb';
import {EmptyState, ErrorState, LoadingState, NoAccessState} from '../../components/states';

/**
 * Quản trị site (`/admin/users`, chỉ site admin — người khác thấy 404):
 * danh sách người dùng, tạo tài khoản (tối thiểu 10 ký tự mật khẩu),
 * khóa/mở khóa, đặt lại mật khẩu, gắn/gỡ site admin.
 */
export function AdminUsersPage() {
  const {me} = useAuth();
  const usersQuery = useAllUsers(me?.isSiteAdmin === true);
  const createMutation = useCreateUser();
  const patchMutation = usePatchUser();

  const [login, setLogin] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [makeAdmin, setMakeAdmin] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  if (me?.isSiteAdmin !== true) {
    return <NoAccessState title="Không tìm thấy trang" />;
  }

  const users = usersQuery.data ?? [];

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    const trimmed = login.trim();
    if (trimmed === '') {
      setFormError('Tên đăng nhập không được để trống.');
      return;
    }
    if (password.length < 10) {
      setFormError('Mật khẩu tối thiểu 10 ký tự.');
      return;
    }
    setFormError(null);
    try {
      await createMutation.mutateAsync({
        login: trimmed,
        displayName: displayName.trim() === '' ? undefined : displayName.trim(),
        password,
        isSiteAdmin: makeAdmin,
      });
      setLogin('');
      setDisplayName('');
      setPassword('');
      setMakeAdmin(false);
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Tạo tài khoản thất bại.');
    }
  }

  async function setDisabled(targetLogin: string, disabled: boolean) {
    setRowError(null);
    try {
      await patchMutation.mutateAsync({login: targetLogin, body: {disabled}});
    } catch (error) {
      setRowError(error instanceof ApiError ? error.message : 'Khóa/mở khóa thất bại.');
    }
  }

  async function setSiteAdmin(targetLogin: string, isSiteAdmin: boolean) {
    setRowError(null);
    try {
      await patchMutation.mutateAsync({login: targetLogin, body: {isSiteAdmin}});
    } catch (error) {
      setRowError(error instanceof ApiError ? error.message : 'Đổi quyền site admin thất bại.');
    }
  }

  async function resetPassword(targetLogin: string) {
    if (newPassword.length < 10) {
      setRowError('Mật khẩu mới tối thiểu 10 ký tự.');
      return;
    }
    setRowError(null);
    try {
      await patchMutation.mutateAsync({login: targetLogin, body: {password: newPassword}});
      setResetFor(null);
      setNewPassword('');
    } catch (error) {
      setRowError(error instanceof ApiError ? error.message : 'Đặt lại mật khẩu thất bại.');
    }
  }

  return (
    <Box>
      <Breadcrumb items={[{label: 'Trang chủ', to: '/'}, {label: 'Site admin'}]} />
      <Heading as="h1" sx={{fontSize: 4, fontWeight: '600', mb: 3}}>
        Người dùng
      </Heading>
      {rowError !== null ? (
        <Flash variant="danger" sx={{mb: 3, maxWidth: '720px'}} role="alert">
          {rowError}
        </Flash>
      ) : null}
      <Box
        sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3, maxWidth: '720px'}}
      >
        <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
          Tạo tài khoản
        </Heading>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 2}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <Box
          as="form"
          onSubmit={e => {
            void onCreate(e);
          }}
        >
          <Box sx={{display: 'flex', gap: 2, flexWrap: 'wrap'}}>
            <Box sx={{flexGrow: 1, minWidth: '160px'}}>
              <FormControl required id="new-user-login">
                <FormControl.Label>Tên đăng nhập</FormControl.Label>
                <TextInput
                  value={login}
                  onChange={e => {
                    setLogin(e.target.value);
                    setFormError(null);
                  }}
                  aria-label="Tên đăng nhập"
                  block
                />
              </FormControl>
            </Box>
            <Box sx={{flexGrow: 1, minWidth: '160px'}}>
              <FormControl>
                <FormControl.Label>Tên hiển thị</FormControl.Label>
                <TextInput
                  value={displayName}
                  onChange={e => {
                    setDisplayName(e.target.value);
                  }}
                  block
                />
              </FormControl>
            </Box>
            <Box sx={{flexGrow: 1, minWidth: '160px'}}>
              <FormControl required id="new-user-password">
                <FormControl.Label>Mật khẩu (tối thiểu 10 ký tự)</FormControl.Label>
                <TextInput
                  type="password"
                  value={password}
                  onChange={e => {
                    setPassword(e.target.value);
                    setFormError(null);
                  }}
                  aria-label="Mật khẩu (tối thiểu 10 ký tự)"
                  block
                />
              </FormControl>
            </Box>
          </Box>
          <Box sx={{display: 'flex', gap: 2, alignItems: 'center', mt: 2, flexWrap: 'wrap'}}>
            <FormControl>
              <Checkbox
                checked={makeAdmin}
                onChange={e => {
                  setMakeAdmin(e.target.checked);
                }}
              />
              <FormControl.Label>Site admin</FormControl.Label>
            </FormControl>
            <Button type="submit" variant="primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Đang tạo…' : 'Tạo tài khoản'}
            </Button>
          </Box>
        </Box>
      </Box>
      {usersQuery.isLoading ? (
        <LoadingState label="Đang tải người dùng…" />
      ) : usersQuery.isError ? (
        <ErrorState
          message="Không tải được danh sách người dùng."
          onRetry={() => {
            void usersQuery.refetch();
          }}
        />
      ) : users.length === 0 ? (
        <EmptyState title="Chưa có người dùng nào" />
      ) : (
        <Box
          as="ul"
          sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2, maxWidth: '720px'}}
        >
          {users.map(user => (
            <Box
              as="li"
              key={user.id}
              sx={{
                p: 2,
                borderBottom: '1px solid var(--borderColor-default)',
                '&:last-child': {borderBottom: 0},
              }}
            >
              <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap'}}>
                <Avatar login={user.login} kind="user" size={20} />
                <Text sx={{fontWeight: '600'}}>{user.login}</Text>
                {user.isSiteAdmin === true ? (
                  <Label variant="attention" size="small">
                    site admin
                  </Label>
                ) : null}
                {user.disabled === true ? (
                  <Label variant="danger" size="small">
                    đã khóa
                  </Label>
                ) : null}
                <Box sx={{flexGrow: 1}} />
                <Button
                  size="small"
                  variant={user.disabled === true ? 'primary' : 'danger'}
                  disabled={patchMutation.isPending}
                  onClick={() => {
                    void setDisabled(user.login, user.disabled !== true);
                  }}
                >
                  {user.disabled === true ? 'Mở khóa' : 'Khóa'}
                </Button>
                <Button
                  size="small"
                  variant="invisible"
                  disabled={patchMutation.isPending}
                  onClick={() => {
                    void setSiteAdmin(user.login, user.isSiteAdmin !== true);
                  }}
                >
                  {user.isSiteAdmin === true ? 'Gỡ site admin' : 'Gắn site admin'}
                </Button>
                <Button
                  size="small"
                  variant="invisible"
                  onClick={() => {
                    setResetFor(resetFor === user.login ? null : user.login);
                    setNewPassword('');
                    setRowError(null);
                  }}
                >
                  Đặt lại mật khẩu
                </Button>
              </Box>
              {resetFor === user.login ? (
                <Box sx={{display: 'flex', gap: 2, alignItems: 'flex-end', mt: 2, maxWidth: '480px'}}>
                  <Box sx={{flexGrow: 1}}>
                    <FormControl required id="reset-password">
                      <FormControl.Label>Mật khẩu mới (tối thiểu 10 ký tự)</FormControl.Label>
                      <TextInput
                        type="password"
                        value={newPassword}
                        onChange={e => {
                          setNewPassword(e.target.value);
                        }}
                        block
                      />
                    </FormControl>
                  </Box>
                  <Button
                    variant="primary"
                    disabled={patchMutation.isPending}
                    onClick={() => {
                      void resetPassword(user.login);
                    }}
                  >
                    Lưu
                  </Button>
                </Box>
              ) : null}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

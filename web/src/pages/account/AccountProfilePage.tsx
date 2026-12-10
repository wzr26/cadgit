import {useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Flash, FormControl, Heading, Label, Text, TextInput} from '@primer/react';
import {useNavigate} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useAuth} from '../../auth/AuthContext';
import {useDeleteAccount} from '../../api/queries';
import {ConfirmDialog} from '../../components/ConfirmDialog';
import {LoadingState} from '../../components/states';

/**
 * Hồ sơ (`/settings/profile`): thông tin chỉ đọc (tên đăng nhập không đổi
 * được — server không có endpoint đổi) + vùng nguy hiểm "Xóa tài khoản"
 * (gõ lại tên đăng nhập; 409 kèm danh sách tổ chức khi là Owner duy nhất).
 */
export function AccountProfilePage() {
  const {me, loading, logout} = useAuth();
  const navigate = useNavigate();
  const deleteMutation = useDeleteAccount();

  const [password, setPassword] = useState('');
  const [confirmLogin, setConfirmLogin] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const deleteTrigger = useRef<HTMLButtonElement | null>(null);

  if (loading) return <LoadingState label="Đang tải…" />;
  if (me === null) return null;

  async function onDelete(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    try {
      const result = await deleteMutation.mutateAsync({
        password: password === '' ? undefined : password,
        confirmLogin: confirmLogin.trim() === '' ? undefined : confirmLogin.trim(),
      });
      setConfirmOpen(false);
      await logout();
      navigate(`/login?deleted=${result.deletedRepos}`, {replace: true});
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setFormError(`${error.message} Hãy chuyển Owner cho người khác hoặc xóa tổ chức trước.`);
      } else if (error instanceof ApiError && error.status === 422) {
        setFormError(error.message);
      } else {
        setFormError(error instanceof ApiError ? error.message : 'Xóa tài khoản thất bại.');
      }
    }
  }

  return (
    <Box sx={{maxWidth: '640px'}}>
      <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
        Hồ sơ
      </Heading>
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
        <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mb: 2}}>
          <Text sx={{fontWeight: '600', fontSize: 2}}>{me.login}</Text>
          {me.isSiteAdmin === true ? (
            <Label variant="attention" size="small">
              site admin
            </Label>
          ) : null}
        </Box>
        {me.displayName !== undefined && me.displayName !== null && me.displayName !== '' ? (
          <Text sx={{display: 'block', mb: 1}}>{me.displayName}</Text>
        ) : null}
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block'}}>
          Tên đăng nhập không đổi được sau khi tạo.
        </Text>
      </Box>
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 1, color: 'danger.fg'}}>
          Vùng nguy hiểm
        </Heading>
        <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
          Xóa tài khoản, kho bản vẽ cá nhân và mọi quyền của bạn. Tên đăng nhập được giải phóng cho
          người khác dùng. Không hoàn tác được.
        </Text>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 2}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <Box
          as="form"
          onSubmit={e => {
            void onDelete(e);
          }}
        >
          <FormControl id="delete-password">
            <FormControl.Label>Mật khẩu hiện tại (bỏ trống nếu chỉ đăng nhập bằng Google/GitHub)</FormControl.Label>
            <TextInput
              type="password"
              value={password}
              onChange={e => {
                setPassword(e.target.value);
              }}
              autoComplete="current-password"
              aria-label="Mật khẩu hiện tại"
              block
            />
          </FormControl>
          <Box sx={{mt: 2}}>
            <FormControl id="delete-confirm">
              <FormControl.Label>Tên đăng nhập xác nhận (chỉ khi không có mật khẩu)</FormControl.Label>
              <TextInput
                value={confirmLogin}
                onChange={e => {
                  setConfirmLogin(e.target.value);
                }}
                placeholder={me.login}
                aria-label="Tên đăng nhập xác nhận"
                block
              />
            </FormControl>
          </Box>
          <Button
            type="button"
            variant="danger"
            ref={deleteTrigger}
            onClick={() => {
              setConfirmOpen(true);
            }}
            sx={{mt: 3}}
          >
            Xóa tài khoản {me.login}
          </Button>
        </Box>
      </Box>
      {confirmOpen ? (
        <ConfirmDialog
          title={`Xóa tài khoản ${me.login}?`}
          description="Mọi kho bản vẽ cá nhân bị xóa, tư cách tổ chức/team mất hết. Hành động không hoàn tác được."
          expected={me.login}
          confirmLabel="Xóa tài khoản"
          triggerRef={deleteTrigger}
          onConfirm={() => {
            const form = document.querySelector('form');
            if (form !== null) form.requestSubmit();
          }}
          onClose={() => {
            setConfirmOpen(false);
          }}
        />
      ) : null}
    </Box>
  );
}

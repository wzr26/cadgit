import {useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Flash, FormControl, Heading, Label, Text, TextInput} from '@primer/react';

import {ApiError} from '../../api/client';
import {useAuth} from '../../auth/AuthContext';
import {useResendEmail, useUpdateEmail} from '../../api/queries';
import {LoadingState} from '../../components/states';

/**
 * Email (`/settings/emails`): địa chỉ hiện tại + trạng thái xác thực, nút
 * gửi lại, đổi email (cần mật khẩu; địa chỉ mới phải xác thực trước khi có
 * hiệu lực).
 */
export function AccountEmailsPage() {
  const {me, loading} = useAuth();
  const resendMutation = useResendEmail();
  const updateMutation = useUpdateEmail();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) return <LoadingState label="Đang tải…" />;
  if (me === null) return null;

  const verified = me.emailVerified === true;

  async function resend() {
    setNotice(null);
    try {
      await resendMutation.mutateAsync();
      setNotice('Đã gửi mail xác thực. Hãy kiểm tra hộp thư.');
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : 'Gửi lại thất bại.');
    }
  }

  async function onChangeEmail(event: FormEvent) {
    event.preventDefault();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setFormError('Địa chỉ email chưa đúng.');
      return;
    }
    if (password === '') {
      setFormError('Hãy nhập mật khẩu hiện tại để đổi email.');
      return;
    }
    setFormError(null);
    setNotice(null);
    try {
      await updateMutation.mutateAsync({email: email.trim(), password});
      setEmail('');
      setPassword('');
      setNotice('Đã nhận. Mail xác thực đã gửi tới địa chỉ mới; địa chỉ cũ vẫn dùng tới khi bạn xác thực xong.');
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Đổi email thất bại.');
    }
  }

  return (
    <Box sx={{maxWidth: '640px'}}>
      <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
        Email
      </Heading>
      {notice !== null ? (
        <Flash variant="success" sx={{mb: 3}}>
          {notice}
        </Flash>
      ) : null}
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
        <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap'}}>
          <Text sx={{fontWeight: '600'}}>{me.email ?? '(chưa đặt email)'}</Text>
          {verified ? (
            <Label variant="success" size="small">
              đã xác thực
            </Label>
          ) : (
            <Label variant="attention" size="small">
              chưa xác thực
            </Label>
          )}
          <Box sx={{flexGrow: 1}} />
          {!verified && me.email !== null && me.email !== undefined && me.email !== '' ? (
            <Button
              size="small"
              disabled={resendMutation.isPending}
              onClick={() => {
                void resend();
              }}
            >
              {resendMutation.isPending ? 'Đang gửi…' : 'Gửi lại mail xác thực'}
            </Button>
          ) : null}
        </Box>
        {!verified ? (
          <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mt: 2}}>
            Chưa xác thực email thì chưa tạo kho bản vẽ/tổ chức và chưa đẩy commit được.
          </Text>
        ) : null}
      </Box>
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 2}}>
          Đổi email
        </Heading>
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 2}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <Box
          as="form"
          onSubmit={e => {
            void onChangeEmail(e);
          }}
        >
          <FormControl required id="change-email">
            <FormControl.Label>Email mới</FormControl.Label>
            <TextInput
              type="email"
              value={email}
              onChange={e => {
                setEmail(e.target.value);
              }}
              autoComplete="email"
              aria-label="Email mới"
              block
            />
          </FormControl>
          <Box sx={{mt: 2}}>
            <FormControl required id="change-email-password">
              <FormControl.Label>Mật khẩu hiện tại</FormControl.Label>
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
          </Box>
          <Button type="submit" variant="primary" disabled={updateMutation.isPending} sx={{mt: 3}}>
            {updateMutation.isPending ? 'Đang đổi…' : 'Đổi email'}
          </Button>
        </Box>
      </Box>
    </Box>
  );
}

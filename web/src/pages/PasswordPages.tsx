import {useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Flash, FormControl, Heading, Text, TextInput} from '@primer/react';
import {Link as RouterLink, useSearchParams} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useForgotPassword, useResetPassword} from '../api/queries';
import {scorePassword} from '../lib/passwordStrength';

/** Quên mật khẩu: luôn báo đã nhận (không lộ email tồn tại hay không). */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const forgotMutation = useForgotPassword();

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (email.trim() === '') return;
    setPending(true);
    try {
      await forgotMutation.mutateAsync(email.trim());
    } catch {
      // Quên mật khẩu luôn 202 ở server; lỗi mạng mới tới đây.
    } finally {
      setPending(false);
      setSent(true);
    }
  }

  return (
    <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
      <Heading as="h1" sx={{fontSize: 4, mb: 1, textAlign: 'center'}}>
        Quên mật khẩu
      </Heading>
      {sent ? (
        <Flash variant="success">
          Đã nhận yêu cầu. Nếu email tồn tại, bạn sẽ nhận được mail đặt lại mật khẩu trong ít phút.
        </Flash>
      ) : (
        <Box
          as="form"
          onSubmit={e => {
            void onSubmit(e);
          }}
          sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, bg: 'canvas.default'}}
        >
          <FormControl required id="forgot-email">
            <FormControl.Label>Email của tài khoản</FormControl.Label>
            <TextInput
              type="email"
              value={email}
              onChange={e => {
                setEmail(e.target.value);
              }}
              autoComplete="email"
              aria-label="Email của tài khoản"
              block
            />
          </FormControl>
          <Button type="submit" variant="primary" block disabled={pending} sx={{mt: 3}}>
            {pending ? 'Đang gửi…' : 'Gửi mail đặt lại'}
          </Button>
        </Box>
      )}
      <Text sx={{display: 'block', mt: 2, textAlign: 'center'}}>
        <RouterLink to="/login">Về đăng nhập</RouterLink>
      </Text>
    </Box>
  );
}

/** Đặt lại mật khẩu bằng mã một lần (xóa mã khỏi URL sau khi dùng). */
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const resetMutation = useResetPassword();
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const token = searchParams.get('token') ?? '';
  const strength = scorePassword(password);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) {
      setFormError('Mật khẩu tối thiểu 8 ký tự.');
      return;
    }
    setFormError(null);
    try {
      await resetMutation.mutateAsync({token, password});
      window.history.replaceState(null, '', '/password/reset');
      setDone(true);
    } catch (error) {
      window.history.replaceState(null, '', '/password/reset');
      if (error instanceof ApiError && error.status === 400) {
        setFormError('Mã sai, đã dùng hoặc hết hạn. Hãy yêu cầu mail mới.');
      } else if (error instanceof ApiError && error.status === 429) {
        setFormError(
          error.retryAfter !== null
            ? `Quá nhiều lượt thử. Hãy thử lại sau ${error.retryAfter} giây.`
            : 'Quá nhiều lượt thử. Hãy thử lại sau ít phút.',
        );
      } else {
        setFormError(error instanceof ApiError ? error.message : 'Đặt lại thất bại.');
      }
    }
  }

  if (token === '') {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <Heading as="h1" sx={{fontSize: 4, mb: 2, textAlign: 'center'}}>
          Đặt lại mật khẩu
        </Heading>
        <Flash variant="danger" role="alert">
          Thiếu mã đặt lại. Hãy bấm đúng đường dẫn trong mail.
        </Flash>
      </Box>
    );
  }
  if (done) {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <Heading as="h1" sx={{fontSize: 4, mb: 2, textAlign: 'center'}}>
          Đã đổi mật khẩu
        </Heading>
        <Flash variant="success">Mọi phiên đăng nhập cũ đã bị thu hồi. Hãy đăng nhập lại.</Flash>
        <Text sx={{display: 'block', mt: 2, textAlign: 'center'}}>
          <RouterLink to="/login">Đăng nhập</RouterLink>
        </Text>
      </Box>
    );
  }
  return (
    <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
      <Heading as="h1" sx={{fontSize: 4, mb: 1, textAlign: 'center'}}>
        Đặt lại mật khẩu
      </Heading>
      <Box
        as="form"
        onSubmit={e => {
          void onSubmit(e);
        }}
        sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, bg: 'canvas.default'}}
      >
        {formError !== null ? (
          <Flash variant="danger" sx={{mb: 3}} role="alert">
            {formError}
          </Flash>
        ) : null}
        <FormControl required id="reset-password">
          <FormControl.Label>Mật khẩu mới (tối thiểu 8 ký tự)</FormControl.Label>
          <TextInput
            type="password"
            value={password}
            onChange={e => {
              setPassword(e.target.value);
            }}
            autoComplete="new-password"
            aria-label="Mật khẩu mới (tối thiểu 8 ký tự)"
            block
          />
          {password.length > 0 ? (
            <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', mt: 1}} aria-live="polite">
              {strength.label}
            </Text>
          ) : null}
        </FormControl>
        <Button type="submit" variant="primary" block disabled={resetMutation.isPending} sx={{mt: 3}}>
          {resetMutation.isPending ? 'Đang đổi…' : 'Đổi mật khẩu'}
        </Button>
      </Box>
    </Box>
  );
}

import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Checkbox, Flash, FormControl, Heading, Text, TextInput} from '@primer/react';
import {Link as RouterLink, useNavigate} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useAuth} from '../auth/AuthContext';
import {useAuthConfig, useLoginAvailability, useSignup} from '../api/queries';
import {OAuthButtons, TermsLinks} from '../components/OAuthButtons';
import {EmptyState, LoadingState} from '../components/states';
import {scorePassword} from '../lib/passwordStrength';

const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function friendlySignupError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'Tên đăng nhập hoặc email đã được dùng.';
    if (error.status === 403) return 'Đăng ký đang đóng trên máy chủ này.';
    if (error.status === 429) {
      return error.retryAfter !== null
        ? `Quá nhiều lượt đăng ký. Hãy thử lại sau ${error.retryAfter} giây.`
        : 'Quá nhiều lượt đăng ký. Hãy thử lại sau ít phút.';
    }
    if (error.code === 'network_error') return error.message;
    return error.message;
  }
  return 'Đăng ký thất bại. Hãy thử lại.';
}

/**
 * Trang đăng ký (`/signup`): tên đăng nhập (báo trùng khi gõ, có độ trễ),
 * email, mật khẩu (thanh độ mạnh), đồng ý điều khoản, nút OAuth theo
 * `/auth/config`. `signupMode=closed` thì báo đóng.
 */
export function SignupPage() {
  const navigate = useNavigate();
  const {refresh} = useAuth();
  const configQuery = useAuthConfig();
  const signupMutation = useSignup();

  const [login, setLogin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Báo trùng khi ngừng gõ 500ms (không gọi khi tên sai định dạng).
  const [debouncedLogin, setDebouncedLogin] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedLogin(LOGIN_PATTERN.test(login.trim()) ? login.trim() : '');
    }, 500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [login]);
  const availabilityQuery = useLoginAvailability(debouncedLogin, debouncedLogin !== '');

  if (configQuery.isLoading) return <LoadingState label="Đang tải cấu hình…" />;
  if (configQuery.isError || configQuery.data === undefined) {
    return (
      <EmptyState
        title="Không tải được trang đăng ký"
        description="Hãy tải lại trang."
      />
    );
  }
  const config = configQuery.data;
  if (config.signupMode === 'closed') {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <Heading as="h1" sx={{fontSize: 4, mb: 2, textAlign: 'center'}}>
          Đăng ký đang đóng
        </Heading>
        <EmptyState
          title="Máy chủ này không mở đăng ký công khai"
          description="Hãy liên hệ site admin để được tạo tài khoản."
        />
      </Box>
    );
  }

  const strength = scorePassword(password);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = login.trim();
    if (!LOGIN_PATTERN.test(trimmed)) {
      setLoginError('Tên đăng nhập: chữ/số, bắt đầu bằng chữ/số, tối đa 39 ký tự, gạch nối ở giữa.');
      return;
    }
    if (availabilityQuery.data === true) {
      setLoginError('Tên đăng nhập đã được dùng.');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      setFormError('Địa chỉ email chưa đúng.');
      return;
    }
    if (password.length < 8) {
      setFormError('Mật khẩu tối thiểu 8 ký tự.');
      return;
    }
    if (!acceptTerms) {
      setFormError('Bạn cần đồng ý Điều khoản dịch vụ và Chính sách quyền riêng tư.');
      return;
    }
    setLoginError(null);
    setFormError(null);
    try {
      await signupMutation.mutateAsync({
        login: trimmed,
        email: email.trim(),
        password,
        acceptTerms: true,
        termsVersion: config.termsVersion,
      });
      await refresh();
      navigate('/');
    } catch (error) {
      setFormError(friendlySignupError(error));
    }
  }

  return (
    <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
      <Heading as="h1" sx={{fontSize: 4, mb: 1, textAlign: 'center'}}>
        Tạo tài khoản cadgit
      </Heading>
      <Text sx={{color: 'fg.muted', display: 'block', textAlign: 'center', mb: 3}}>
        Đã có tài khoản?{' '}
        <RouterLink to="/login">Đăng nhập</RouterLink>
      </Text>
      <OAuthButtons providers={config.oauthProviders} />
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
        <FormControl required id="signup-login">
          <FormControl.Label>Tên đăng nhập</FormControl.Label>
          <TextInput
            value={login}
            onChange={e => {
              setLogin(e.target.value);
              setLoginError(null);
            }}
            placeholder="ten-cua-ban"
            autoComplete="username"
            aria-label="Tên đăng nhập"
            block
            validationStatus={loginError !== null ? 'error' : undefined}
          />
          {loginError !== null ? (
            <FormControl.Validation variant="error">{loginError}</FormControl.Validation>
          ) : availabilityQuery.data === true ? (
            <FormControl.Validation variant="error">Tên đăng nhập đã được dùng.</FormControl.Validation>
          ) : availabilityQuery.data === false && debouncedLogin !== '' ? (
            <FormControl.Caption>Tên này còn trống.</FormControl.Caption>
          ) : (
            <FormControl.Caption>Dùng trong URL, không đổi được sau khi tạo.</FormControl.Caption>
          )}
        </FormControl>
        <Box sx={{mt: 3}}>
          <FormControl required id="signup-email">
            <FormControl.Label>Email</FormControl.Label>
            <TextInput
              type="email"
              value={email}
              onChange={e => {
                setEmail(e.target.value);
              }}
              autoComplete="email"
              aria-label="Email"
              block
            />
          </FormControl>
        </Box>
        <Box sx={{mt: 3}}>
          <FormControl required id="signup-password">
            <FormControl.Label>Mật khẩu (tối thiểu 8 ký tự)</FormControl.Label>
            <TextInput
              type="password"
              value={password}
              onChange={e => {
                setPassword(e.target.value);
              }}
              autoComplete="new-password"
              aria-label="Mật khẩu (tối thiểu 8 ký tự)"
              block
            />
            {password.length > 0 ? (
              <Box sx={{display: 'flex', alignItems: 'center', gap: 1, mt: 1}} aria-live="polite">
                {[1, 2, 3, 4].map(bar => (
                  <Box
                    key={bar}
                    aria-hidden="true"
                    sx={{
                      height: '6px',
                      flexGrow: 1,
                      borderRadius: 2,
                      bg:
                        bar <= strength.bars
                          ? strength.grade === 'manh'
                            ? 'success.emphasis'
                            : strength.grade === 'trung-binh'
                              ? 'attention.emphasis'
                              : 'danger.emphasis'
                          : 'neutral.muted',
                    }}
                  />
                ))}
                <Text sx={{fontSize: 1, color: 'fg.muted'}}>{strength.label}</Text>
              </Box>
            ) : null}
          </FormControl>
        </Box>
        <Box sx={{mt: 3}}>
          <FormControl>
            <Checkbox
              checked={acceptTerms}
              onChange={e => {
                setAcceptTerms(e.target.checked);
              }}
            />
            <FormControl.Label>
              Tôi đồng ý với <TermsLinks />
            </FormControl.Label>
          </FormControl>
        </Box>
        <Button type="submit" variant="primary" block disabled={signupMutation.isPending} sx={{mt: 3}}>
          {signupMutation.isPending ? 'Đang tạo…' : 'Tạo tài khoản'}
        </Button>
      </Box>
    </Box>
  );
}

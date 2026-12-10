import {useState} from 'react';
import type {FormEvent} from 'react';
import {Box, Button, Checkbox, Flash, FormControl, Heading, TextInput} from '@primer/react';
import {useNavigate, useSearchParams} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useAuth} from '../auth/AuthContext';
import {useAuthConfig, useLoginAvailability, useOAuthComplete} from '../api/queries';
import {TermsLinks} from '../components/OAuthButtons';
import {EmptyState, LoadingState} from '../components/states';

const LOGIN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/**
 * Hoàn tất đăng ký OAuth (`/signup/oauth?ticket=…`): chọn tên đăng nhập,
 * đồng ý điều khoản. Phiếu dùng một lần, hết hạn sau 10 phút.
 */
export function OAuthCompletePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const {refresh} = useAuth();
  const configQuery = useAuthConfig();
  const completeMutation = useOAuthComplete();

  const [login, setLogin] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const ticket = searchParams.get('ticket') ?? '';
  const availabilityQuery = useLoginAvailability(
    LOGIN_PATTERN.test(login.trim()) ? login.trim() : '',
    login.trim() !== '',
  );

  if (ticket === '') {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <EmptyState
          title="Thiếu phiếu đăng ký"
          description="Hãy bấm nút Tiếp tục với Google/GitHub từ trang đăng nhập."
        />
      </Box>
    );
  }
  if (configQuery.isLoading) return <LoadingState label="Đang tải…" />;
  if (configQuery.isError || configQuery.data === undefined) {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <EmptyState title="Không tải được trang" description="Hãy tải lại trang." />
      </Box>
    );
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = login.trim();
    if (!LOGIN_PATTERN.test(trimmed)) {
      setFormError('Tên đăng nhập: chữ/số, bắt đầu bằng chữ/số, tối đa 39 ký tự, gạch nối ở giữa.');
      return;
    }
    if (availabilityQuery.data === true) {
      setFormError('Tên đăng nhập đã được dùng.');
      return;
    }
    if (!acceptTerms) {
      setFormError('Bạn cần đồng ý Điều khoản dịch vụ và Chính sách quyền riêng tư.');
      return;
    }
    setFormError(null);
    try {
      await completeMutation.mutateAsync({
        ticket,
        login: trimmed,
        acceptTerms: true,
        termsVersion: configQuery.data?.termsVersion ?? '1',
      });
      await refresh();
      navigate('/');
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        setFormError('Phiếu sai, đã dùng hoặc hết hạn. Hãy đăng nhập OAuth lại từ đầu.');
      } else if (error instanceof ApiError && error.status === 409) {
        setFormError('Tên đăng nhập đã được dùng.');
      } else {
        setFormError(error instanceof ApiError ? error.message : 'Hoàn tất thất bại.');
      }
    }
  }

  return (
    <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
      <Heading as="h1" sx={{fontSize: 4, mb: 1, textAlign: 'center'}}>
        Chọn tên đăng nhập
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
        <FormControl required id="oauth-login">
          <FormControl.Label>Tên đăng nhập</FormControl.Label>
          <TextInput
            value={login}
            onChange={e => {
              setLogin(e.target.value);
              setFormError(null);
            }}
            autoComplete="username"
            aria-label="Tên đăng nhập"
            block
          />
          {availabilityQuery.data === true ? (
            <FormControl.Validation variant="error">Tên đăng nhập đã được dùng.</FormControl.Validation>
          ) : (
            <FormControl.Caption>Dùng trong URL, không đổi được sau khi tạo.</FormControl.Caption>
          )}
        </FormControl>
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
        <Button type="submit" variant="primary" block disabled={completeMutation.isPending} sx={{mt: 3}}>
          {completeMutation.isPending ? 'Đang tạo…' : 'Hoàn tất đăng ký'}
        </Button>
      </Box>
    </Box>
  );
}

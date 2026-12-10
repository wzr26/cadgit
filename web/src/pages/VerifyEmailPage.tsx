import {useEffect, useState} from 'react';
import {Box, Button, Flash, Heading, Text} from '@primer/react';
import {Link as RouterLink, useSearchParams} from 'react-router-dom';

import {useVerifyEmail} from '../api/queries';
import {EmptyState, LoadingState} from '../components/states';

/**
 * Xác thực email (`/verify-email?token=…`): dùng mã một lần rồi XÓA KHỎI
 * THANH ĐỊA CHỈ (`history.replaceState`, bẫy P6-08 — không để mã lọt vào
 * log hay công cụ phân tích).
 */
export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const verifyMutation = useVerifyEmail();
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  const token = searchParams.get('token') ?? '';

  useEffect(() => {
    if (token === '' || done || failed) return;
    verifyMutation.mutate(token, {
      onSuccess: () => {
        window.history.replaceState(null, '', '/verify-email');
        setDone(true);
      },
      onError: () => {
        window.history.replaceState(null, '', '/verify-email');
        setFailed(true);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (token === '') {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <EmptyState
          title="Thiếu mã xác thực"
          description="Hãy bấm đúng đường dẫn trong mail cadgit gửi cho bạn."
        />
      </Box>
    );
  }
  if (failed) {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <Heading as="h1" sx={{fontSize: 4, mb: 2, textAlign: 'center'}}>
          Xác thực email
        </Heading>
        <Flash variant="danger" role="alert">
          Mã sai, đã dùng hoặc hết hạn. Hãy gửi lại mail xác thực từ trang cài đặt email.
        </Flash>
        <Text sx={{display: 'block', mt: 2, textAlign: 'center'}}>
          <RouterLink to="/settings/emails">Tới cài đặt email</RouterLink>
        </Text>
      </Box>
    );
  }
  if (done) {
    return (
      <Box sx={{maxWidth: '480px', mx: 'auto', mt: 6}}>
        <Heading as="h1" sx={{fontSize: 4, mb: 2, textAlign: 'center'}}>
          Đã xác thực email
        </Heading>
        <Flash variant="success">Địa chỉ email của bạn đã được xác thực. Giờ bạn tạo kho bản vẽ được rồi.</Flash>
        <Text sx={{display: 'block', mt: 2, textAlign: 'center'}}>
          <RouterLink to="/new">Tạo kho bản vẽ mới</RouterLink>
        </Text>
      </Box>
    );
  }
  return <LoadingState label="Đang xác thực…" />;
}

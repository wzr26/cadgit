import {useState} from 'react';
import {Box, Button, Flash, Heading, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {ApiError} from '../../api/client';
import {useAuth} from '../../auth/AuthContext';
import {useForgotPassword} from '../../api/queries';
import {LoadingState} from '../../components/states';

/**
 * Mật khẩu và bảo mật (`/settings/security`): server không có endpoint đổi
 * mật khẩu trực tiếp khi đã đăng nhập, nên trang gửi mail đặt lại tới chính
 * email của tài khoản (không nút giả "đổi mật khẩu" gọi API không tồn tại).
 */
export function AccountSecurityPage() {
  const {me, loading} = useAuth();
  const forgotMutation = useForgotPassword();
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) return <LoadingState label="Đang tải…" />;
  if (me === null) return null;

  const email = me.email ?? '';

  async function sendReset() {
    setNotice(null);
    try {
      await forgotMutation.mutateAsync(email);
      setNotice('Đã gửi mail đặt lại mật khẩu. Đổi xong thì mọi phiên cũ bị thu hồi.');
    } catch {
      setNotice('Đã gửi yêu cầu. Nếu email tồn tại, bạn sẽ nhận được mail trong ít phút.');
    }
  }

  return (
    <Box sx={{maxWidth: '640px'}}>
      <Heading as="h2" sx={{fontSize: 2, mb: 2}}>
        Mật khẩu và bảo mật
      </Heading>
      {notice !== null ? (
        <Flash variant="success" sx={{mb: 3}}>
          {notice}
        </Flash>
      ) : null}
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 1}}>
          Đổi mật khẩu
        </Heading>
        {email === '' ? (
          <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
            Tài khoản chưa đặt email nên không gửi được mail đặt lại. Hãy đặt email trước ở{' '}
            <RouterLink to="/settings/emails">cài đặt email</RouterLink>.
          </Text>
        ) : (
          <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
            Mail đặt lại sẽ gửi tới <Text sx={{fontWeight: '600'}}>{email}</Text>.
          </Text>
        )}
        <Button disabled={email === '' || forgotMutation.isPending} onClick={() => void sendReset()}>
          {forgotMutation.isPending ? 'Đang gửi…' : 'Gửi mail đặt lại mật khẩu'}
        </Button>
      </Box>
      <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3}}>
        <Heading as="h3" sx={{fontSize: 1, mb: 1}}>
          Access tokens
        </Heading>
        <Text sx={{fontSize: 1, display: 'block', mb: 2}}>
          Token cho plugin AutoCAD và CLI được quản lý riêng.
        </Text>
        <Button as={RouterLink} to="/settings/tokens">
          Quản lý tokens
        </Button>
      </Box>
    </Box>
  );
}

import {MarkGithubIcon} from '@primer/octicons-react';
import {Box, Button, Link} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

/**
 * Nút đăng nhập OAuth (chỉ hiện nhà cung cấp có trong `/auth/config`).
 * Dùng biểu tượng + câu chữ chuẩn của từng nhà cung cấp cho nút đăng nhập
 * (cho phép theo Bẫy P6-08; không dùng trang trí chỗ khác).
 */
export function OAuthButtons({providers}: {providers: string[]}) {
  if (providers.length === 0) return null;
  return (
    <Box>
      {providers.includes('google') ? (
        <Button
          as="a"
          href="/api/v1/auth/oauth/google/start"
          leadingVisual={() => (
            <Box
              as="span"
              aria-hidden="true"
              sx={{fontWeight: 'bold', fontSize: 2, lineHeight: 1}}
            >
              G
            </Box>
          )}
          block
          sx={{mb: 2}}
        >
          Tiếp tục với Google
        </Button>
      ) : null}
      {providers.includes('github') ? (
        <Button
          as="a"
          href="/api/v1/auth/oauth/github/start"
          leadingVisual={MarkGithubIcon}
          block
          sx={{mb: 2}}
        >
          Tiếp tục với GitHub
        </Button>
      ) : null}
    </Box>
  );
}

/** Liên kết điều khoản (văn bản thật từ P8-04). */
export function TermsLinks() {
  return (
    <>
      <Link as={RouterLink} to="/terms">
        Điều khoản dịch vụ
      </Link>
      {' và '}
      <Link as={RouterLink} to="/privacy">
        Chính sách quyền riêng tư
      </Link>
    </>
  );
}

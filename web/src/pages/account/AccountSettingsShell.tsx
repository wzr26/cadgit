import {Box, Heading} from '@primer/react';
import {Link, Outlet, useLocation} from 'react-router-dom';

import {Breadcrumb} from '../../components/Breadcrumb';

const TABS = [
  {to: '/settings/profile', label: 'Hồ sơ', match: '/settings/profile'},
  {to: '/settings/emails', label: 'Email', match: '/settings/emails'},
  {to: '/settings/security', label: 'Mật khẩu và bảo mật', match: '/settings/security'},
  {to: '/settings/connections', label: 'Liên kết ngoài', match: '/settings/connections'},
  {to: '/settings/tokens', label: 'Tokens', match: '/settings/tokens'},
];

/**
 * Khung cài đặt tài khoản (kiểu sidebar của github.com, rút gọn thành hàng
 * tab trên di động): hồ sơ, email, mật khẩu, liên kết ngoài, tokens.
 */
export function AccountSettingsShell() {
  const location = useLocation();
  return (
    <Box>
      <Breadcrumb items={[{label: 'Trang chủ', to: '/'}, {label: 'Cài đặt tài khoản'}]} />
      <Heading as="h1" sx={{fontSize: 4, fontWeight: '600', mb: 3}}>
        Cài đặt tài khoản
      </Heading>
      <Box
        sx={{
          display: 'flex',
          flexDirection: ['column', 'column', 'row'],
          gap: 3,
          alignItems: 'flex-start',
        }}
      >
        <Box
          as="nav"
          aria-label="Cài đặt tài khoản"
          sx={{width: ['100%', '100%', '220px'], flexShrink: 0}}
        >
          <Box
            as="ul"
            sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
          >
            {TABS.map(tab => {
              const current = location.pathname === tab.match;
              return (
                <Box
                  as="li"
                  key={tab.to}
                  sx={{
                    borderBottom: '1px solid var(--borderColor-default)',
                    '&:last-child': {borderBottom: 0},
                    bg: current ? 'accent.subtle' : undefined,
                  }}
                >
                  <Link
                    to={tab.to}
                    aria-current={current ? 'page' : undefined}
                    style={{
                      display: 'block',
                      padding: '8px 12px',
                      fontWeight: current ? 600 : 400,
                      textDecoration: 'none',
                    }}
                  >
                    {tab.label}
                  </Link>
                </Box>
              );
            })}
          </Box>
        </Box>
        <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}

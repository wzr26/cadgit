import {BellIcon} from '@primer/octicons-react';
import {Box, IconButton} from '@primer/react';
import {useNavigate} from 'react-router-dom';

import {useUnreadCount} from '../api/commentQueries';
import {useAuth} from '../auth/AuthContext';

/**
 * Chuông thông báo trên header: liên kết tới `/notifications`, kèm số chưa đọc
 * bằng chữ số (không chỉ bằng chấm màu). Chỉ hiện khi đã đăng nhập.
 */
export function NotificationBell() {
  const {me} = useAuth();
  const navigate = useNavigate();
  const unread = useUnreadCount(me);
  if (me === null) return null;
  const count = unread.data?.unreadCount ?? 0;
  const label = count > 0 ? `Thông báo: ${count} chưa đọc` : 'Thông báo';
  return (
    <Box sx={{position: 'relative', display: 'inline-flex'}}>
      <IconButton
        icon={BellIcon}
        aria-label={label}
        variant="invisible"
        sx={{color: 'header.text'}}
        onClick={() => {
          navigate('/notifications');
        }}
      />
      {count > 0 ? (
        <Box
          aria-hidden="true"
          sx={{
            position: 'absolute',
            top: 0,
            right: 0,
            minWidth: '16px',
            height: '16px',
            px: '4px',
            borderRadius: '8px',
            bg: 'accent.emphasis',
            color: 'fg.onEmphasis',
            fontSize: '10px',
            fontWeight: '600',
            lineHeight: '16px',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          {count > 99 ? '99+' : count}
        </Box>
      ) : null}
    </Box>
  );
}

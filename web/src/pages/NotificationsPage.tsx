import {Box, Button, Heading, Link, RelativeTime, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {useMarkNotificationsRead, useNotifications, type NotificationItem} from '../api/commentQueries';
import {Avatar} from '../components/Avatar';
import {EmptyState, ErrorState, LoadingState} from '../components/states';
import {describeNotification} from '../lib/notificationText';

function NotificationRow({item, onOpen}: {item: NotificationItem; onOpen: (item: NotificationItem) => void}) {
  const view = describeNotification(item);
  return (
    <Box
      as="li"
      sx={{
        listStyle: 'none',
        display: 'flex',
        gap: 2,
        alignItems: 'flex-start',
        p: 3,
        borderBottom: 1,
        borderColor: 'border.default',
        bg: item.read ? 'transparent' : 'accent.subtle',
        '&:last-child': {borderBottom: 0},
      }}
    >
      <Avatar login={item.actor?.login ?? item.actor?.name ?? item.repo.owner} kind="user" size={24} />
      <Box sx={{flexGrow: 1, minWidth: 0}}>
        <Text sx={{fontSize: 0, color: 'fg.muted', display: 'block'}}>
          {item.repo.owner}/{item.repo.name}
        </Text>
        <Link
          as={RouterLink}
          to={view.to}
          onClick={() => {
            onOpen(item);
          }}
          sx={{fontWeight: item.read ? 'normal' : '600', overflowWrap: 'anywhere'}}
        >
          {view.title}
        </Link>
        {view.detail !== null ? (
          <Text sx={{display: 'block', fontSize: 1, color: 'fg.muted', overflowWrap: 'anywhere'}}>{view.detail}</Text>
        ) : null}
      </Box>
      <Box sx={{display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 1, flexShrink: 0}}>
        <Text sx={{fontSize: 0, color: 'fg.muted'}} title={new Date(item.createdAt).toLocaleString('vi-VN')}>
          <RelativeTime datetime={item.createdAt} />
        </Text>
        <Text sx={{fontSize: 0, fontWeight: '600', color: item.read ? 'fg.muted' : 'accent.fg'}}>
          {item.read ? 'Đã đọc' : 'Chưa đọc'}
        </Text>
      </Box>
    </Box>
  );
}

/** Trang `/notifications`: thông báo của tôi, mới nhất trước, đánh dấu đã đọc từng cái hoặc tất cả. */
export function NotificationsPage() {
  const query = useNotifications();
  const mark = useMarkNotificationsRead();

  if (query.isLoading) return <LoadingState label="Đang tải thông báo…" />;
  if (query.isError || query.data === undefined) {
    return (
      <ErrorState
        message="Không tải được thông báo."
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const {items, unreadCount} = query.data;

  return (
    <Box sx={{maxWidth: '900px'}}>
      <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: 3}}>
        <Heading as="h1" sx={{fontSize: 4}}>
          Thông báo
        </Heading>
        <Text sx={{color: 'fg.muted'}}>{unreadCount} chưa đọc</Text>
        <Box sx={{flexGrow: 1}} />
        <Button
          disabled={unreadCount === 0 || mark.isPending}
          loading={mark.isPending}
          onClick={() => {
            mark.mutate({all: true});
          }}
        >
          Đánh dấu tất cả đã đọc
        </Button>
      </Box>
      {mark.isError ? (
        <Text role="alert" sx={{color: 'danger.fg', display: 'block', mb: 2}}>
          Không đánh dấu được. Hãy thử lại.
        </Text>
      ) : null}
      {items.length === 0 ? (
        <EmptyState
          title="Chưa có thông báo"
          description="Thông báo xuất hiện khi kho bản vẽ bạn theo dõi có push mới, pull request, bình luận hoặc layer bạn theo dõi thay đổi."
        />
      ) : (
        <Box
          as="ul"
          aria-label="Danh sách thông báo"
          sx={{m: 0, p: 0, borderWidth: 1, borderStyle: 'solid', borderColor: 'border.default', borderRadius: 2}}
        >
          {items.map(item => (
            <NotificationRow
              key={item.id}
              item={item}
              onOpen={target => {
                if (!target.read) mark.mutate({ids: [target.id]});
              }}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

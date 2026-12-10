import {AlertIcon, SearchIcon} from '@primer/octicons-react';
import {Box, Button, Flash, Heading, Link, Spinner, Text} from '@primer/react';
import type {ReactNode} from 'react';

/** Trạng thái đang tải: spinner + nhãn, giữ gần nội dung (DESIGN_SYSTEM.md §9). */
export function LoadingState({label}: {label: string}) {
  return (
    <Box sx={{display: 'flex', alignItems: 'center', gap: 2, py: 4, justifyContent: 'center'}}>
      <Spinner size="medium" aria-label={label} />
      <Text sx={{color: 'fg.muted'}}>{label}</Text>
    </Box>
  );
}

export interface EmptyAction {
  label: string;
  href: string;
}

/** Trạng thái rỗng: tiêu đề + mô tả + hành động chính nếu có (không nút giả). */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: EmptyAction;
}) {
  return (
    <Box
      sx={{
        border: 1,
        borderColor: 'border.default',
        borderRadius: 2,
        bg: 'canvas.subtle',
        p: 5,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 2,
      }}
    >
      <SearchIcon size="medium" aria-hidden="true" />
      <Heading as="h2" sx={{fontSize: 3}}>
        {title}
      </Heading>
      {description !== undefined ? <Text sx={{color: 'fg.muted'}}>{description}</Text> : null}
      {action !== undefined ? (
        <Button as="a" href={action.href} variant="primary">
          {action.label}
        </Button>
      ) : null}
    </Box>
  );
}

export function NoResultsState({query}: {query: string}) {
  return (
    <EmptyState
      title="Không tìm thấy kết quả nào"
      description={`Không có mục nào khớp với "${query}".`}
    />
  );
}

/** Trạng thái lỗi: Flash + nút Thử lại (DESIGN_SYSTEM.md §9). */
export function ErrorState({message, onRetry}: {message: string; onRetry?: () => void}) {
  return (
    <Box sx={{py: 3}}>
      <Flash variant="danger">
        <AlertIcon aria-hidden="true" /> {message}
      </Flash>
      {onRetry !== undefined ? (
        <Box sx={{mt: 2}}>
          <Button onClick={onRetry}>Thử lại</Button>
        </Box>
      ) : null}
    </Box>
  );
}

/** Không có quyền / không tồn tại: repo private trả 404 (không phải 403). */
export function NoAccessState({title, hint}: {title: string; hint?: ReactNode}) {
  return (
    <Box
      sx={{
        border: 1,
        borderColor: 'border.default',
        borderRadius: 2,
        bg: 'canvas.subtle',
        p: 5,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 2,
      }}
    >
      <AlertIcon size="medium" aria-hidden="true" />
      <Heading as="h2" sx={{fontSize: 3}}>
        {title}
      </Heading>
      <Text sx={{color: 'fg.muted'}}>
        {hint ?? (
          <>
            Trang này không tồn tại hoặc bạn không có quyền xem.{' '}
            <Link href="/login">Đăng nhập</Link> bằng tài khoản khác rồi thử lại.
          </>
        )}
      </Text>
    </Box>
  );
}

export function PageHeading({title, description}: {title: string; description?: string}) {
  return (
    <Box sx={{mb: 3}}>
      <Heading as="h1" sx={{fontSize: 4, fontWeight: '600'}}>
        {title}
      </Heading>
      {description !== undefined ? (
        <Text sx={{color: 'fg.muted'}}>{description}</Text>
      ) : null}
    </Box>
  );
}

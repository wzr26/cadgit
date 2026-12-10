import {Box, Heading, Link, RelativeTime, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {useObjectComments} from '../api/commentQueries';
import {CommentBody} from './CommentThread';
import {ErrorState, LoadingState} from './states';

/**
 * Bình luận gắn một object (từ mọi pull request của kho), hiện ở trang lịch sử
 * object. Không có bình luận thì không hiện gì (không chiếm chỗ).
 */
export function ObjectComments({owner, repo, oid}: {owner: string; repo: string; oid: string}) {
  const query = useObjectComments(owner, repo, oid);
  if (query.isLoading) return <LoadingState label="Đang tải bình luận…" />;
  if (query.isError) {
    return (
      <ErrorState
        message="Không tải được bình luận của object."
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  const comments = query.data ?? [];
  if (comments.length === 0) return null;
  return (
    <Box sx={{mt: 4}}>
      <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
        Bình luận về object này ({comments.length})
      </Heading>
      <Box as="ul" aria-label="Bình luận về object" sx={{m: 0, p: 0}}>
        {comments.map(comment => (
          <Box
            as="li"
            key={comment.id}
            sx={{
              listStyle: 'none',
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: 'border.default',
              borderRadius: 2,
              p: 3,
              mb: 2,
            }}
          >
            <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', mb: 1}}>
              <strong>{comment.author.login ?? comment.author.name}</strong> ở{' '}
              <Link as={RouterLink} to={`/${owner}/${repo}/pull/${comment.pullNumber ?? ''}`}>
                pull request #{comment.pullNumber}
                {comment.pullTitle ? `: ${comment.pullTitle}` : ''}
              </Link>{' '}
              <RelativeTime datetime={comment.createdAt} />
            </Text>
            <CommentBody text={comment.body} />
          </Box>
        ))}
      </Box>
    </Box>
  );
}

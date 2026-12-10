import {useState} from 'react';
import {Box, Button, Flash, Link, RelativeTime, Text, Textarea} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {ApiError} from '../api/client';
import {
  useDeleteComment,
  useEditComment,
  usePullComments,
  type PullComment,
} from '../api/commentQueries';
import {Avatar} from './Avatar';
import {EmptyState, ErrorState, LoadingState} from './states';

/**
 * Nội dung bình luận: luôn là văn bản thuần. React tự thoát ký tự, nên
 * `<script>` hay `<img onerror>` hiện nguyên chữ; không dùng `dangerouslySetInnerHTML`.
 */
export function CommentBody({text}: {text: string}) {
  return <Box sx={{fontSize: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{text}</Box>;
}

function CommentItem({
  owner,
  repo,
  number,
  comment,
  mine,
}: {
  owner: string;
  repo: string;
  number: number;
  comment: PullComment;
  mine: boolean;
}) {
  const edit = useEditComment(owner, repo, number);
  const remove = useDeleteComment(owner, repo, number);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const authorName = comment.author.login ?? comment.author.name;
  const failure = edit.error ?? remove.error;

  return (
    <Box
      as="li"
      sx={{
        listStyle: 'none',
        borderWidth: 1,
        borderStyle: 'solid',
        borderColor: 'border.default',
        borderRadius: 2,
        mb: 3,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          flexWrap: 'wrap',
          px: 3,
          py: 2,
          bg: 'canvas.subtle',
          borderBottom: 1,
          borderColor: 'border.default',
          fontSize: 1,
        }}
      >
        <Avatar login={authorName} kind="user" size={20} />
        <Text sx={{fontWeight: '600'}}>{authorName}</Text>
        <Text sx={{color: 'fg.muted'}}>
          đã bình luận <RelativeTime datetime={comment.createdAt} />
        </Text>
        {comment.updatedAt ? <Text sx={{color: 'fg.muted'}}>(đã sửa)</Text> : null}
        {comment.oid != null ? (
          <Link
            as={RouterLink}
            to={`/${owner}/${repo}/object/${comment.oid}`}
            className="mono"
            sx={{fontSize: 0}}
            aria-label={`Object ${comment.oid}`}
          >
            object {comment.oid.slice(0, 8)}
          </Link>
        ) : null}
        <Box sx={{flexGrow: 1}} />
        {mine && !editing && !confirmDelete ? (
          <Box sx={{display: 'flex', gap: 1}}>
            <Button
              size="small"
              onClick={() => {
                setDraft(comment.body);
                setEditing(true);
              }}
            >
              Sửa
            </Button>
            <Button
              size="small"
              variant="danger"
              onClick={() => {
                setConfirmDelete(true);
              }}
            >
              Xóa
            </Button>
          </Box>
        ) : null}
      </Box>
      <Box sx={{p: 3}}>
        {editing ? (
          <Box
            as="form"
            aria-label="Sửa bình luận"
            onSubmit={(event: React.FormEvent) => {
              event.preventDefault();
              if (draft.trim().length === 0) return;
              edit.mutate(
                {id: comment.id, body: draft},
                {
                  onSuccess: () => {
                    setEditing(false);
                  },
                },
              );
            }}
          >
            <Textarea
              block
              rows={4}
              aria-label="Nội dung bình luận"
              value={draft}
              maxLength={20000}
              onChange={event => {
                setDraft(event.target.value);
              }}
            />
            <Box sx={{display: 'flex', gap: 2, mt: 2}}>
              <Button type="submit" variant="primary" size="small" loading={edit.isPending} disabled={edit.isPending || draft.trim().length === 0}>
                Lưu
              </Button>
              <Button
                type="button"
                size="small"
                disabled={edit.isPending}
                onClick={() => {
                  setEditing(false);
                }}
              >
                Hủy
              </Button>
            </Box>
          </Box>
        ) : (
          <CommentBody text={comment.body} />
        )}
        {confirmDelete ? (
          <Box sx={{display: 'flex', gap: 2, alignItems: 'center', mt: 2, flexWrap: 'wrap'}}>
            <Text sx={{fontSize: 1}}>Xóa bình luận này? Không hoàn tác được.</Text>
            <Button
              size="small"
              variant="danger"
              loading={remove.isPending}
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(comment.id, {
                  onError: () => {
                    setConfirmDelete(false);
                  },
                });
              }}
            >
              Xác nhận xóa
            </Button>
            <Button
              size="small"
              disabled={remove.isPending}
              onClick={() => {
                setConfirmDelete(false);
              }}
            >
              Hủy
            </Button>
          </Box>
        ) : null}
        {failure !== null ? (
          <Flash variant="danger" sx={{mt: 2}} role="alert">
            {failure instanceof ApiError ? failure.message : 'Thao tác không thành công. Hãy thử lại.'}
          </Flash>
        ) : null}
      </Box>
    </Box>
  );
}

/** Luồng bình luận của một pull request (tab Conversation). */
export function CommentThread({
  owner,
  repo,
  number,
  meLogin,
}: {
  owner: string;
  repo: string;
  number: number;
  meLogin: string | undefined;
}) {
  const commentsQuery = usePullComments(owner, repo, number);
  if (commentsQuery.isLoading) return <LoadingState label="Đang tải bình luận…" />;
  if (commentsQuery.isError || commentsQuery.data === undefined) {
    return (
      <ErrorState
        message="Không tải được bình luận."
        onRetry={() => {
          void commentsQuery.refetch();
        }}
      />
    );
  }
  const comments = commentsQuery.data;
  if (comments.length === 0) {
    return <EmptyState title="Chưa có bình luận" description="Hãy là người đầu tiên bình luận ở pull request này." />;
  }
  return (
    <Box as="ul" aria-label="Bình luận" sx={{m: 0, p: 0}}>
      {comments.map(comment => (
        <CommentItem
          key={comment.id}
          owner={owner}
          repo={repo}
          number={number}
          comment={comment}
          mine={meLogin !== undefined && meLogin === comment.author.login}
        />
      ))}
    </Box>
  );
}

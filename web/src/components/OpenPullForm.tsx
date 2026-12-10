import {useState} from 'react';
import {GitPullRequestIcon} from '@primer/octicons-react';
import {Box, Button, Flash, FormControl, Heading, Textarea, TextInput} from '@primer/react';
import {useNavigate} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useCreatePull} from '../api/pullQueries';

/**
 * Form mở pull request từ trang so sánh (DESIGN_SYSTEM §7.1, github.com
 * "Create pull request"). Chỉ hiện khi có quyền Write; giữ nguyên nội dung khi
 * lỗi; nút bị khóa trong lúc gửi để không tạo trùng.
 */
export function OpenPullForm({
  owner,
  repo,
  base,
  head,
  defaultTitle,
}: {
  owner: string;
  repo: string;
  base: string;
  head: string;
  defaultTitle: string;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const create = useCreatePull(owner, repo);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (create.isPending) return;
    if (title.trim().length === 0) {
      setTitleError('Thiếu tiêu đề.');
      return;
    }
    setTitleError(null);
    create.mutate(
      {title: title.trim(), body: body.trim().length > 0 ? body : undefined, head, base},
      {
        onSuccess: pull => {
          navigate(`/${owner}/${repo}/pull/${pull.number}`);
        },
      },
    );
  }

  if (!open) {
    return (
      <Box sx={{mb: 3}}>
        <Button
          variant="primary"
          leadingVisual={GitPullRequestIcon}
          onClick={() => {
            setOpen(true);
          }}
        >
          Tạo pull request
        </Button>
      </Box>
    );
  }

  return (
    <Box
      as="form"
      onSubmit={submit}
      aria-labelledby="open-pull-heading"
      sx={{borderWidth: 1, borderStyle: 'solid', borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}
    >
      <Heading as="h3" id="open-pull-heading" sx={{fontSize: 2, mb: 3}}>
        Mở pull request: {head} vào {base}
      </Heading>
      {create.isError ? (
        <Flash variant="danger" sx={{mb: 3}} role="alert">
          {create.error instanceof ApiError ? create.error.message : 'Không tạo được pull request. Hãy thử lại.'}
        </Flash>
      ) : null}
      <FormControl required id="pull-title">
        <FormControl.Label>Tiêu đề</FormControl.Label>
        <TextInput
          block
          value={title}
          onChange={event => {
            setTitle(event.target.value);
          }}
          aria-invalid={titleError !== null}
        />
        {titleError !== null ? (
          <FormControl.Validation id="pull-title-error" variant="error">
            {titleError}
          </FormControl.Validation>
        ) : null}
      </FormControl>
      <FormControl id="pull-body" sx={{mt: 3}}>
        <FormControl.Label>Mô tả (không bắt buộc)</FormControl.Label>
        <Textarea
          block
          rows={5}
          value={body}
          onChange={event => {
            setBody(event.target.value);
          }}
        />
      </FormControl>
      <Box sx={{mt: 3, display: 'flex', gap: 2}}>
        <Button type="submit" variant="primary" loading={create.isPending} disabled={create.isPending}>
          Tạo pull request
        </Button>
        <Button
          type="button"
          disabled={create.isPending}
          onClick={() => {
            setOpen(false);
          }}
        >
          Hủy
        </Button>
      </Box>
    </Box>
  );
}

import {useState} from 'react';
import {Box, Button, Flash, FormControl, Textarea, TextInput} from '@primer/react';

import {ApiError} from '../api/client';
import {useCreateComment} from '../api/commentQueries';

const OID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const MAX_LENGTH = 20000;

/**
 * Ô soạn bình luận của pull request: văn bản thuần (không HTML, không Markdown),
 * có thể gắn vào một object bằng `oid`. Giữ nguyên nội dung khi gửi lỗi.
 */
export function CommentBox({owner, repo, number}: {owner: string; repo: string; number: number}) {
  const create = useCreateComment(owner, repo, number);
  const [body, setBody] = useState('');
  const [oid, setOid] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const text = body.trim();
    const attached = oid.trim();
    if (text.length === 0) {
      setError('Bình luận không được để trống.');
      return;
    }
    if (body.length > MAX_LENGTH) {
      setError(`Bình luận tối đa ${MAX_LENGTH} ký tự.`);
      return;
    }
    if (attached !== '' && !OID_PATTERN.test(attached)) {
      setError('oid phải là mã UUID của object (ví dụ 3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f).');
      return;
    }
    setError(null);
    create.mutate(
      {body, oid: attached === '' ? null : attached.toLowerCase()},
      {
        onSuccess: () => {
          setBody('');
          setOid('');
        },
        onError: err => {
          setError(err instanceof ApiError ? err.message : 'Không gửi được bình luận. Hãy thử lại.');
        },
      },
    );
  }

  return (
    <Box as="form" onSubmit={submit} aria-label="Viết bình luận" sx={{mt: 3}}>
      <FormControl id="comment-body">
        <FormControl.Label>Bình luận</FormControl.Label>
        <Textarea
          block
          rows={4}
          value={body}
          maxLength={MAX_LENGTH}
          placeholder="Viết bình luận (văn bản thuần)"
          onChange={event => {
            setBody(event.target.value);
          }}
        />
      </FormControl>
      <FormControl id="comment-oid" sx={{mt: 2}}>
        <FormControl.Label>Gắn vào object (oid, không bắt buộc)</FormControl.Label>
        <TextInput
          block
          className="mono"
          value={oid}
          onChange={event => {
            setOid(event.target.value);
          }}
        />
      </FormControl>
      {error !== null ? (
        <Flash variant="danger" sx={{mt: 2}} role="alert">
          {error}
        </Flash>
      ) : null}
      <Box sx={{mt: 2}}>
        <Button type="submit" variant="primary" loading={create.isPending} disabled={create.isPending}>
          Bình luận
        </Button>
      </Box>
    </Box>
  );
}

import {GitCommitIcon} from '@primer/octicons-react';
import {Box, RelativeTime, Text, Truncate} from '@primer/react';

import type {CommitSummary} from '../api/client';
import {Avatar} from './Avatar';

/**
 * Thanh commit mới nhất của nhánh: tác giả, lời nhắn, hash 8 ký tự, thời
 * gian tương đối. Chưa liên kết (trang commit thuộc P6-03).
 */
export function LatestCommitBar({commit}: {commit: CommitSummary}) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        rowGap: 1,
        columnGap: 2,
        border: 1,
        borderColor: 'border.default',
        borderRadius: 2,
        bg: 'canvas.subtle',
        px: 3,
        py: 2,
      }}
    >
      <GitCommitIcon size={16} aria-hidden="true" />
      <Avatar login={commit.author.login ?? commit.author.name} kind="user" size={16} />
      <Text sx={{fontWeight: '600'}}>{commit.author.name}</Text>
      <Truncate title={commit.message} sx={{maxWidth: ['200px', '400px', '600px']}}>
        <Text>{commit.message}</Text>
      </Truncate>
      <Box sx={{flexGrow: 1}} />
      <Text className="mono" sx={{fontSize: 1, color: 'fg.muted'}}>
        {commit.hash.slice(0, 8)}
      </Text>
      <RelativeTime datetime={commit.time} />
    </Box>
  );
}

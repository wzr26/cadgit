import {Box, Link, RelativeTime, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import type {Pull} from '../api/client';
import {PullStateBadge} from './PullStateBadge';

/** Một dòng trong danh sách PR (kiểu github.com: trạng thái, tiêu đề, số, nhánh, tác giả, thời gian). */
export function PullRow({owner, repo, pull}: {owner: string; repo: string; pull: Pull}) {
  const author = pull.author?.login ?? pull.author?.name ?? 'không rõ';
  return (
    <Box
      as="li"
      sx={{
        display: 'flex',
        gap: 2,
        py: 3,
        px: 3,
        borderBottomWidth: 1,
        borderBottomStyle: 'solid',
        borderColor: 'border.muted',
        alignItems: 'flex-start',
      }}
    >
      <Box sx={{pt: '2px'}}>
        <PullStateBadge state={pull.state} />
      </Box>
      <Box sx={{minWidth: 0, flexGrow: 1}}>
        <Box sx={{display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'baseline'}}>
          <Link as={RouterLink} to={`/${owner}/${repo}/pull/${pull.number}`} sx={{fontWeight: 'bold', fontSize: 2}}>
            {pull.title}
          </Link>
          <Text sx={{color: 'fg.muted', fontSize: 1}}>#{pull.number}</Text>
        </Box>
        <Text as="p" sx={{color: 'fg.muted', fontSize: 1, mt: 1, mb: 0}}>
          <span className="mono">{pull.head}</span> → <span className="mono">{pull.base}</span>
          {' · '}
          mở bởi {author}
          {pull.createdAt !== undefined ? (
            <>
              {' · '}
              <RelativeTime date={new Date(pull.createdAt)} />
            </>
          ) : null}
        </Text>
      </Box>
    </Box>
  );
}

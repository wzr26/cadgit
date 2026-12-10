import {Box, Label, Link, RelativeTime, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import type {Repo} from '../api/client';
import {EmptyState} from './states';

/**
 * Danh sách repo kiểu GitHub: tên, nhãn Private/Public, mô tả, đơn vị,
 * thời gian tạo ("Tạo …" — API chưa có thời gian cập nhật nên không bịa).
 */
export function RepoList({repos, emptyTitle}: {repos: Repo[]; emptyTitle?: string}) {
  if (repos.length === 0) {
    return <EmptyState title={emptyTitle ?? 'Chưa có kho bản vẽ nào'} />;
  }
  return (
    <Box
      as="ul"
      sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
    >
      {repos.map(repo => (
        <Box
          as="li"
          key={repo.id}
          sx={{
            p: 3,
            borderBottom: '1px solid var(--borderColor-default)',
            '&:last-child': {borderBottom: 0},
          }}
        >
          <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap'}}>
            <Link as={RouterLink} to={`/${repo.owner.login}/${repo.name}`} sx={{fontWeight: '600'}}>
              {repo.name}
            </Link>
            <Label variant={repo.visibility === 'private' ? 'accent' : 'success'} size="small">
              {repo.visibility === 'private' ? 'Private' : 'Public'}
            </Label>
          </Box>
          {repo.description !== undefined && repo.description !== null && repo.description !== '' ? (
            <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block', mt: 1}}>{repo.description}</Text>
          ) : null}
          <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mt: 1, flexWrap: 'wrap'}}>
            <Text sx={{color: 'fg.muted', fontSize: 1}}>Đơn vị: {repo.units}</Text>
            {repo.createdAt !== undefined ? (
              <Text sx={{color: 'fg.muted', fontSize: 1}}>
                Tạo <RelativeTime datetime={repo.createdAt} />
              </Text>
            ) : null}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

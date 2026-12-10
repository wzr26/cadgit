import {LockIcon} from '@primer/octicons-react';
import {Box, Heading, Label, Link} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import type {Repo} from '../api/client';
import {Avatar} from './Avatar';
import {WatchButton} from './WatchButton';

/**
 * Danh tính repo (DESIGN_SYSTEM.md §4.1, kiểu GitHub): avatar chủ sở hữu,
 * owner / tên, nhãn Private/Public, mô tả nếu có. Chỉ hiện nút mà người
 * dùng có quyền dùng (P6-01 chưa có nút hành động nào ở đây; nút Clone thuộc
 * tab Bản vẽ ở P6-02). Không kèm breadcrumb: tiêu đề đã là ngữ cảnh.
 */
export function RepoHeader({repo}: {repo: Repo}) {
  const ownerLogin = repo.owner.login;
  return (
    <Box sx={{mb: 2}}>
      <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap'}}>
        <Avatar login={ownerLogin} kind={repo.owner.kind === 'org' ? 'org' : 'user'} size={24} />
        <Heading as="h1" sx={{fontSize: 4, fontWeight: '600', display: 'flex', gap: 1}}>
          {repo.owner.kind === 'org' ? (
            <Link as={RouterLink} to={`/orgs/${ownerLogin}`}>
              {ownerLogin}
            </Link>
          ) : (
            <Box as="span" sx={{color: 'accent.fg'}}>
              {ownerLogin}
            </Box>
          )}
          <span aria-hidden="true">/</span>
          <Link as={RouterLink} to={`/${ownerLogin}/${repo.name}`}>
            <strong>{repo.name}</strong>
          </Link>
        </Heading>
        <Label variant={repo.visibility === 'private' ? 'accent' : 'success'}>
          {repo.visibility === 'private' ? (
            <>
              <LockIcon size={12} aria-hidden="true" /> Private
            </>
          ) : (
            'Public'
          )}
        </Label>
        <Box sx={{flexGrow: 1}} />
        <WatchButton owner={ownerLogin} repo={repo.name} />
      </Box>
      {repo.description !== null && repo.description !== undefined && repo.description !== '' ? (
        <Box sx={{color: 'fg.muted', mt: 1}}>{repo.description}</Box>
      ) : null}
    </Box>
  );
}

import {CheckIcon, CopyIcon} from '@primer/octicons-react';
import {Box, Button, ButtonGroup, IconButton, Label, Link, RelativeTime, Text, Truncate} from '@primer/react';
import {useState} from 'react';
import {Link as RouterLink} from 'react-router-dom';

import type {CommitSummary} from '../api/client';
import {copyText} from '../lib/clipboard';
import {Avatar} from './Avatar';
import {ROW_HEIGHT} from './CommitGraph';
import {ForeignLayersLabel} from './ForeignLayersLabel';

/**
 * Một dòng commit kiểu GitHub: avatar tác giả, lời nhắn (liên kết), tác giả
 * (kèm "push bởi …" khi người push khác tác giả), thời gian, số thay đổi
 * (merge ghi "so với cha thứ nhất"), nhóm nút mã ngắn (liên kết) + sao chép
 * + "Xem bản vẽ ở commit này".
 */
export function CommitRow({
  owner,
  repo,
  commit,
}: {
  owner: string;
  repo: string;
  commit: CommitSummary;
}) {
  const [copied, setCopied] = useState(false);
  const isMerge = commit.parents.length === 2;
  const pushedBy = commit.pushedBy?.login ?? commit.pushedBy?.name ?? null;
  const pushedByOther = pushedBy !== null && pushedBy !== (commit.author.login ?? commit.author.name);

  async function copyHash() {
    const ok = await copyText(commit.hash);
    setCopied(ok);
    window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  return (
    <Box sx={{display: 'flex', alignItems: 'center', gap: 2, height: `${ROW_HEIGHT}px`, minWidth: 0}}>
      <Avatar login={commit.author.login ?? commit.author.name} kind="user" size={20} />
      <Box sx={{minWidth: 0, flexGrow: 1}}>
        <Box sx={{display: 'flex', alignItems: 'center', gap: 2, minWidth: 0}}>
          <Truncate title={commit.message} sx={{fontWeight: '600', fontSize: 1, maxWidth: '100%'}}>
            <Link as={RouterLink} to={`/${owner}/${repo}/commit/${commit.hash}`}>
              {commit.message}
            </Link>
          </Truncate>
          {isMerge ? (
            <Label variant="done" size="small">
              Merge
            </Label>
          ) : null}
          <ForeignLayersLabel layers={commit.foreignLayers} />
        </Box>
        <Text sx={{color: 'fg.muted', fontSize: 1, display: 'block'}}>
          {commit.author.name}
          {pushedByOther ? ` (push bởi ${pushedBy as string})` : null} ·{' '}
          <RelativeTime datetime={commit.time} />
          {commit.changeCount !== undefined && commit.changeCount !== null
            ? isMerge
              ? ` · so với cha thứ nhất: ${commit.changeCount} thay đổi`
              : ` · ${commit.changeCount} thay đổi`
            : null}
        </Text>
      </Box>
      <ButtonGroup sx={{flexShrink: 0}}>
        <Button
          as={RouterLink}
          to={`/${owner}/${repo}/commit/${commit.hash}`}
          size="small"
          variant="invisible"
          className="mono"
          sx={{fontSize: 1}}
        >
          {commit.hash.slice(0, 8)}
        </Button>
        <IconButton
          size="small"
          variant="invisible"
          icon={copied ? CheckIcon : CopyIcon}
          onClick={() => {
            void copyHash();
          }}
          aria-label={copied ? 'Đã sao chép hash' : `Sao chép hash ${commit.hash.slice(0, 8)}`}
        />
        <Button
          as={RouterLink}
          to={`/${owner}/${repo}/tree/${commit.hash}`}
          size="small"
          variant="invisible"
          aria-label={`Xem bản vẽ ở commit ${commit.hash.slice(0, 8)}`}
        >
          Xem bản vẽ
        </Button>
      </ButtonGroup>
    </Box>
  );
}

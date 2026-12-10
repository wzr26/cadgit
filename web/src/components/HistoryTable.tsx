import {Box, Link, RelativeTime, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import type {ObjectHistoryEntry} from '../api/client';
import {changePresentation} from '../lib/diffStyle';
import {Avatar} from './Avatar';
import {ForeignLayersLabel} from './ForeignLayersLabel';

/**
 * Bảng lịch sử object: commit (liên kết), tác giả, thời gian, loại thay đổi
 * (biểu tượng + nhãn chữ), layer. Dòng là nút để chọn xem hình phiên bản.
 */
export function HistoryTable({
  owner,
  repo,
  entries,
  selectedHash,
  onSelect,
}: {
  owner: string;
  repo: string;
  entries: ObjectHistoryEntry[];
  selectedHash: string | null;
  onSelect: (hash: string | null) => void;
}) {
  return (
    <Box
      as="ul"
      sx={{listStyle: 'none', m: 0, p: 0, border: 1, borderColor: 'border.default', borderRadius: 2}}
    >
      {entries.map(entry => {
        const presented = changePresentation(entry.change as 'add' | 'delete' | 'modify' | 'move');
        const Icon = presented.icon;
        const selected = selectedHash === entry.commit.hash;
        return (
          <Box
            as="li"
            key={entry.commit.hash}
            sx={{
              borderBottom: '1px solid var(--borderColor-default)',
              '&:last-child': {borderBottom: 0},
              bg: selected ? 'accent.subtle' : undefined,
              p: 2,
            }}
          >
            <Box
              as="button"
              type="button"
              onClick={() => {
                onSelect(selected ? null : entry.commit.hash);
              }}
              aria-current={selected ? 'true' : undefined}
              sx={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                bg: 'transparent',
                border: 0,
                color: 'fg.default',
                font: 'inherit',
                cursor: 'pointer',
                p: 0,
                borderRadius: 2,
                '&:focus-visible': {outline: '2px solid var(--fgColor-accent)', outlineOffset: '2px'},
              }}
            >
              <Box sx={{display: 'flex', alignItems: 'center', gap: 2}}>
                <Icon size={16} aria-hidden="true" />
                <Text sx={{fontWeight: '600', fontSize: 1}}>{presented.label}</Text>
                <Text sx={{fontSize: 1}}>{entry.commit.message}</Text>
              </Box>
            </Box>
            <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mt: 1}}>
              <Avatar login={entry.commit.author.login ?? entry.commit.author.name} kind="user" size={16} />
              <Text sx={{color: 'fg.muted', fontSize: 1}}>
                {entry.commit.author.name} · <RelativeTime datetime={entry.commit.time} />
                {entry.layer !== undefined && entry.layer !== null && entry.layer !== ''
                  ? ` · layer ${entry.layer}`
                  : null}
              </Text>
              <ForeignLayersLabel layers={entry.commit.foreignLayers} />
              <Box sx={{flexGrow: 1}} />
              <Link
                as={RouterLink}
                to={`/${owner}/${repo}/commit/${entry.commit.hash}`}
                sx={{fontSize: 1, flexShrink: 0}}
              >
                Xem commit
              </Link>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

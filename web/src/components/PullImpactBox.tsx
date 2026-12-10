import {AlertIcon} from '@primer/octicons-react';
import {Box, Heading, Link, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {usePullImpact} from '../api/impactQueries';
import {formatDistance, shortOid} from './ImpactFlagsPanel';

const SHOWN = 20;

/**
 * Khối "Ảnh hưởng theo không gian" của pull request (P7-07): dự báo tính từ
 * thay đổi giữa merge base và head khi mở trang. Chưa lưu cờ nào; cờ chỉ được
 * ghi khi merge vào nhánh mặc định. Không hiện khi PR không thuộc phạm vi hay
 * không có object nào bị ảnh hưởng.
 */
export function PullImpactBox({
  owner,
  repo,
  number,
  units,
  open,
}: {
  owner: string;
  repo: string;
  number: number;
  units: string;
  open: boolean;
}) {
  const query = usePullImpact(owner, repo, number, open);
  const data = query.data;
  if (!open || query.isLoading || query.isError || data === undefined) return null;
  if (!data.applicable || data.count === 0) return null;

  const shown = data.items.slice(0, SHOWN);
  const more = data.count - shown.length;
  return (
    <Box
      as="section"
      aria-label="Ảnh hưởng theo không gian"
      sx={{borderWidth: 1, borderStyle: 'solid', borderColor: 'attention.muted', borderRadius: 2, mb: 3}}
    >
      <Box sx={{display: 'flex', alignItems: 'center', gap: 2, p: 3, bg: 'attention.subtle', borderBottom: 1, borderColor: 'border.default'}}>
        <Box sx={{color: 'attention.fg', display: 'flex'}}>
          <AlertIcon aria-hidden="true" />
        </Box>
        <Heading as="h3" sx={{fontSize: 1}}>
          Ảnh hưởng theo không gian
        </Heading>
        <Text sx={{fontSize: 1}}>
          Merge pull request này sẽ làm <strong>{data.count}</strong> object cần xem lại.
        </Text>
      </Box>
      <Box as="ul" sx={{listStyle: 'none', m: 0, p: 0}}>
        {shown.map(item => (
          <Box
            as="li"
            key={`${item.targetOid}-${item.sourceOid}`}
            sx={{display: 'flex', gap: 2, p: 2, flexWrap: 'wrap', fontSize: 1, borderBottom: 1, borderColor: 'border.muted', '&:last-child': {borderBottom: 0}}}
          >
            <Link as={RouterLink} to={`/${owner}/${repo}/object/${item.targetOid}`} className="mono">
              {shortOid(item.targetOid)}
            </Link>
            <Text sx={{color: 'fg.muted'}}>{item.targetLayer}</Text>
            <Text>
              gần{' '}
              <Link as={RouterLink} to={`/${owner}/${repo}/object/${item.sourceOid}`} className="mono">
                {shortOid(item.sourceOid)}
              </Link>{' '}
              ({item.sourceLayer}), cách {formatDistance(item.distance)} {units}
            </Text>
          </Box>
        ))}
      </Box>
      {more > 0 ? (
        <Box sx={{p: 2, fontSize: 1, color: 'fg.muted'}}>
          {data.truncated ? `Và ít nhất ${more} object khác.` : `Và ${more} object khác.`}
        </Box>
      ) : null}
    </Box>
  );
}

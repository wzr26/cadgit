import {AlertIcon, CheckIcon, LocationIcon} from '@primer/octicons-react';
import {Box, Button, Heading, Link, Select, Text} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';

import {ApiError} from '../api/client';
import {useResolveImpactFlag, type ImpactFlag} from '../api/impactQueries';

/** Rút gọn oid để hiện (đủ phân biệt, bấm vào để mở lịch sử đầy đủ). */
export function shortOid(oid: string): string {
  return `${oid.slice(0, 8)}…${oid.slice(-4)}`;
}

/** Số hiển thị gọn của khoảng cách (tối đa 3 chữ số thập phân, bỏ số 0 thừa). */
export function formatDistance(value: number): string {
  return String(Number(value.toFixed(3)));
}

/**
 * Danh sách object "Cần xem lại" (P7-07): mỗi dòng có biểu tượng cảnh báo và chữ
 * (không chỉ màu), link tới object nguồn và commit gây ra, nút "Đã xem" cho
 * người có quyền Write. Lọc theo layer của object phụ thuộc.
 */
export function ImpactFlagsPanel({
  owner,
  repo,
  units,
  flags,
  layerNames,
  layerFilter,
  onLayerFilter,
  canWrite,
  onShowOnMap,
}: {
  owner: string;
  repo: string;
  units: string;
  flags: readonly ImpactFlag[];
  /** Tên hiển thị theo KEY layer (nếu có). */
  layerNames: ReadonlyMap<string, string>;
  layerFilter: string;
  onLayerFilter: (key: string) => void;
  canWrite: boolean;
  onShowOnMap: (oid: string) => void;
}) {
  const resolve = useResolveImpactFlag(owner, repo);
  const layerKeys = [...new Set(flags.map(flag => flag.targetLayer ?? ''))].sort();
  const shown = layerFilter === '' ? flags : flags.filter(flag => (flag.targetLayer ?? '') === layerFilter);
  const error = resolve.error;
  const nameOf = (key: string | null): string => (key === null ? 'không rõ' : (layerNames.get(key) ?? key));

  return (
    <Box
      as="section"
      aria-label="Object cần xem lại"
      sx={{borderWidth: 1, borderStyle: 'solid', borderColor: 'attention.muted', borderRadius: 2, mb: 3}}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          p: 2,
          bg: 'attention.subtle',
          borderBottom: 1,
          borderColor: 'border.default',
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{color: 'attention.fg', display: 'flex'}}>
          <AlertIcon aria-hidden="true" />
        </Box>
        <Heading as="h2" sx={{fontSize: 1}}>
          Cần xem lại · {flags.length} object
        </Heading>
        <Text sx={{color: 'fg.muted', fontSize: 1}}>
          Thực địa đổi gần các object này (khoảng cách tính theo đơn vị bản vẽ: {units}).
        </Text>
        <Box sx={{flexGrow: 1}} />
        {layerKeys.length > 1 ? (
          <Select
            aria-label="Lọc theo layer của object cần xem lại"
            value={layerFilter}
            onChange={event => {
              onLayerFilter(event.target.value);
            }}
          >
            <Select.Option value="">Mọi layer</Select.Option>
            {layerKeys.map(key => (
              <Select.Option key={key} value={key}>
                {nameOf(key === '' ? null : key)}
              </Select.Option>
            ))}
          </Select>
        ) : null}
      </Box>
      {error !== null ? (
        <Box role="alert" sx={{p: 2, color: 'danger.fg', fontSize: 1}}>
          {error instanceof ApiError ? error.message : 'Không đánh dấu được là đã xem.'}
        </Box>
      ) : null}
      {shown.length === 0 ? (
        <Box sx={{p: 3, color: 'fg.muted', fontSize: 1}}>Không có object nào ở layer này.</Box>
      ) : (
        <Box as="ul" sx={{listStyle: 'none', m: 0, p: 0, maxHeight: '320px', overflowY: 'auto'}}>
          {shown.map(flag => (
            <Box
              as="li"
              key={flag.id}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 2,
                p: 2,
                borderBottom: 1,
                borderColor: 'border.muted',
                flexWrap: 'wrap',
                fontSize: 1,
                '&:last-child': {borderBottom: 0},
              }}
            >
              <Button
                size="small"
                variant="invisible"
                leadingVisual={LocationIcon}
                aria-label={`Xem object ${flag.targetOid.slice(0, 8)} trên bản đồ`}
                onClick={() => {
                  onShowOnMap(flag.targetOid);
                }}
              >
                <span className="mono">{shortOid(flag.targetOid)}</span>
              </Button>
              <Text sx={{color: 'fg.muted'}}>{nameOf(flag.targetLayer)}</Text>
              <Text>
                do{' '}
                <Link as={RouterLink} to={`/${owner}/${repo}/object/${flag.sourceOid}`} className="mono">
                  {shortOid(flag.sourceOid)}
                </Link>{' '}
                ({nameOf(flag.sourceLayer)}) ở commit{' '}
                <Link as={RouterLink} to={`/${owner}/${repo}/commit/${flag.sourceCommit}`} className="mono">
                  {flag.sourceCommit.slice(0, 8)}
                </Link>
                , cách {formatDistance(flag.distance)} {units}
              </Text>
              <Box sx={{flexGrow: 1}} />
              {canWrite ? (
                <Button
                  size="small"
                  leadingVisual={CheckIcon}
                  disabled={resolve.isPending}
                  onClick={() => {
                    resolve.mutate(flag.id);
                  }}
                >
                  Đã xem
                </Button>
              ) : null}
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

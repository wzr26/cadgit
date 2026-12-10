import {CheckIcon, CopyIcon, XIcon} from '@primer/octicons-react';
import {Box, Button, Heading, IconButton, Link, Text} from '@primer/react';
import {useEffect, useRef, useState} from 'react';
import {Link as RouterLink} from 'react-router-dom';

import {copyText} from '../lib/clipboard';
import type {SelectedObject} from './MapView';

/**
 * Panel thông tin object được bấm: kiểu, layer, oid rút gọn (nút sao chép),
 * thuộc tính. Đóng bằng nút hoặc Escape. Nút "Lịch sử" thuộc P6-04.
 */
export function ObjectPanel({
  info,
  owner,
  repo,
  onClose,
}: {
  info: SelectedObject;
  owner: string;
  repo: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // Panel nằm dưới bản đồ: cuộn tối thiểu để thấy khi vừa chọn.
  // Tôn trọng prefers-reduced-motion (DESIGN_SYSTEM.md §11).
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    boxRef.current?.scrollIntoView({block: 'nearest', behavior: reduced ? 'auto' : 'smooth'});
  }, [info.oid]);

  async function copyOid() {
    const ok = await copyText(info.oid);
    setCopied(ok);
    window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  return (
    <Box
      ref={boxRef}
      role="dialog"
      aria-label={`Thông tin object ${info.oid.slice(0, 8)}`}
      sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mt: 3, bg: 'canvas.default'}}
    >
      <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mb: 2}}>
        <Heading as="h3" sx={{fontSize: 2}}>
          {info.entityType} · {info.layerName}
        </Heading>
        <Box sx={{flexGrow: 1}} />
        <IconButton icon={XIcon} aria-label="Đóng panel thông tin" variant="invisible" onClick={onClose} />
      </Box>
      <Box sx={{display: 'flex', alignItems: 'center', gap: 2, mb: 2}}>
        <Text className="mono" sx={{fontSize: 1}}>
          {info.oid.slice(0, 8)}…{info.oid.slice(-4)}
        </Text>
        <Button
          size="small"
          leadingVisual={copied ? CheckIcon : CopyIcon}
          onClick={() => {
            void copyOid();
          }}
          aria-live="polite"
        >
          {copied ? 'Đã sao chép' : 'Sao chép oid'}
        </Button>
        <Link as={RouterLink} to={`/${owner}/${repo}/object/${info.oid}`} sx={{fontSize: 1, flexShrink: 0}}>
          Lịch sử object
        </Link>
      </Box>
      <Box
        as="dl"
        sx={{m: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 12px', fontSize: 1}}
      >
        <Text as="dt" sx={{color: 'fg.muted'}}>
          Màu
        </Text>
        <Text as="dd" sx={{m: 0, display: 'flex', alignItems: 'center', gap: 1}}>
          <Box
            aria-hidden="true"
            sx={{width: 12, height: 12, borderRadius: '50%', border: 1, borderColor: 'border.default', bg: info.color}}
          />
          {info.colorRaw === 'bylayer' || info.colorRaw === 'byblock' ? (
            <>
              {info.colorRaw} ({info.color})
            </>
          ) : (
            info.colorRaw
          )}
        </Text>
        <Text as="dt" sx={{color: 'fg.muted'}}>
          Linetype
        </Text>
        <Text as="dd" sx={{m: 0}}>
          {info.linetypeRaw}
        </Text>
        <Text as="dt" sx={{color: 'fg.muted'}}>
          Lineweight
        </Text>
        <Text as="dd" sx={{m: 0}}>
          {info.lineweight}
        </Text>
      </Box>
    </Box>
  );
}

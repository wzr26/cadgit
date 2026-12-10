import {SearchIcon} from '@primer/octicons-react';
import {Box, Button, Text, TextInput} from '@primer/react';
import {useEffect, useMemo, useRef, useState} from 'react';

import {searchObjects, type ObjectRow} from '../lib/objectList';

/**
 * Ô tìm object theo oid (P6-15): nhận đủ hoặc phần đầu oid, ít nhất 4 ký tự.
 * Một kết quả thì chọn + zoom ngay; nhiều kết quả thì liệt kê để chọn.
 */
export function ObjectSearch({
  rows,
  onPick,
}: {
  rows: readonly ObjectRow[];
  onPick: (row: ObjectRow) => void;
}) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchObjects(rows, query), [rows, query]);
  const lastAuto = useRef<string | null>(null);
  const firstOption = useRef<HTMLButtonElement | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (trimmed.length < 4 || results.length !== 1) {
      lastAuto.current = null;
      return;
    }
    const row = results[0];
    if (row === undefined) return;
    const key = trimmed.toLowerCase() + '\u0000' + row.oid;
    if (lastAuto.current === key) return;
    lastAuto.current = key;
    onPick(row);
  }, [trimmed, results, onPick]);

  return (
    <Box role="search" aria-label="Tìm oid trong bản vẽ">
      <TextInput
        leadingVisual={SearchIcon}
        aria-label="Tìm object theo oid"
        placeholder="Tìm oid… (ít nhất 4 ký tự)"
        value={query}
        onChange={event => {
          setQuery(event.target.value);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter' && results.length > 0) {
            event.preventDefault();
            const row = results[0];
            if (row !== undefined) onPick(row);
          } else if (event.key === 'ArrowDown' && results.length > 0) {
            event.preventDefault();
            firstOption.current?.focus();
          }
        }}
        sx={{width: '100%'}}
      />
      {trimmed.length > 0 && trimmed.length < 4 ? (
        <Text sx={{display: 'block', fontSize: 1, color: 'fg.muted', mt: 1}}>
          Nhập ít nhất 4 ký tự.
        </Text>
      ) : null}
      {trimmed.length >= 4 && results.length === 0 ? (
        <Text sx={{display: 'block', fontSize: 1, color: 'fg.muted', mt: 1}}>
          Không có oid bắt đầu bằng “{trimmed}”.
        </Text>
      ) : null}
      {results.length > 0 ? (
        <Box
          as="ul"
          role="listbox"
          aria-label="Kết quả tìm oid"
          sx={{listStyle: 'none', m: 0, p: 0, mt: 1, border: 1, borderColor: 'border.default', borderRadius: 2}}
        >
          {results.map((row, index) => (
            <Box
              as="li"
              key={row.oid}
              role="none"
              sx={{borderBottom: '1px solid var(--borderColor-default)', '&:last-child': {borderBottom: 0}}}
            >
              <Button
                role="option"
                aria-selected={false}
                ref={index === 0 ? firstOption : undefined}
                variant="invisible"
                onClick={() => {
                  onPick(row);
                }}
                sx={{
                  width: '100%',
                  justifyContent: 'flex-start',
                  fontWeight: 'normal',
                  fontSize: 1,
                  borderRadius: 0,
                  '&:hover': {bg: 'canvas.subtle'},
                  '&:focus-visible': {
                    outline: '2px solid var(--fgColor-accent)',
                    outlineOffset: '-2px',
                  },
                }}
              >
                <Text sx={{fontWeight: '600'}}>{row.entityType}</Text>
                <Text className="mono" sx={{color: 'fg.muted'}}>
                  {row.oidShort}
                </Text>
                <Box sx={{flexGrow: 1}} />
                <Text sx={{color: 'fg.muted', fontSize: 1}}>{row.layerName}</Text>
              </Button>
            </Box>
          ))}
        </Box>
      ) : null}
      {results.length === 1 && trimmed.length >= 4 ? (
        <Text sx={{display: 'block', fontSize: 1, color: 'fg.muted', mt: 1}}>
          Đã chọn và zoom tới object.
        </Text>
      ) : null}
    </Box>
  );
}

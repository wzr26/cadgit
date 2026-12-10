import {
  ChevronDownIcon,
  ChevronRightIcon,
  CircleIcon,
  DashIcon,
  FileIcon,
  LocationIcon,
  TypographyIcon,
} from '@primer/octicons-react';
import {Box, Text} from '@primer/react';
import {useEffect, useMemo, useRef, useState} from 'react';

import type {LayerSummary} from '../api/client';
import {layerDisplayColor} from '../lib/layerColor';
import {
  OBJECT_PAGE_SIZE,
  groupObjectRows,
  type LayerGroup,
  type ObjectRow,
} from '../lib/objectList';

type Item =
  | {kind: 'layer'; key: string; group: LayerGroup}
  | {kind: 'object'; key: string; groupKey: string; row: ObjectRow}
  | {kind: 'more'; key: string; group: LayerGroup; remaining: number};

function typeIcon(type: string) {
  switch (type) {
    case 'Line':
    case 'LWPolyline':
    case 'Polyline2d':
    case 'Polyline3d':
      return DashIcon;
    case 'Circle':
    case 'Arc':
    case 'Ellipse':
      return CircleIcon;
    case 'Text':
    case 'MText':
      return TypographyIcon;
    case 'Point':
      return LocationIcon;
    default:
      return FileIcon;
  }
}

/**
 * Cây object theo layer kiểu danh sách file GitHub (P6-15): mở/đóng từng
 * layer, mỗi dòng có biểu tượng kiểu + kiểu + oid rút gọn. Layer dài được
 * phân trang `OBJECT_PAGE_SIZE` dòng/lần nên 24.000 object không dựng hết DOM.
 *
 * Rê chuột hoặc focus một dòng thì báo `onHover(oid)` để bản đồ tô sáng hai
 * chiều; bấm/Enter chọn object (cha gọi zoom). Tab vào cây, mũi tên lên/xuống,
 * trái/phải mở/đóng layer, Enter/Space chọn.
 */
export function ObjectTree({
  rows,
  layers,
  dark,
  hoveredOid,
  selectedOid,
  onHover,
  onPick,
}: {
  rows: readonly ObjectRow[];
  layers: readonly LayerSummary[];
  dark: boolean;
  hoveredOid: string | null;
  selectedOid: string | null;
  onHover: (oid: string | null) => void;
  onPick: (row: ObjectRow) => void;
}) {
  const groups = useMemo(() => groupObjectRows(rows), [rows]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [visibleCount, setVisibleCount] = useState<Record<string, number>>({});
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const initialized = useRef(false);
  const itemRefs = useRef(new Map<string, HTMLElement>());

  // Mở layer nhiều object nhất lần đầu để thấy ngay danh sách có nội dung.
  useEffect(() => {
    if (initialized.current || groups.length === 0) return;
    initialized.current = true;
    const first = groups[0];
    if (first !== undefined) setExpanded(new Set([first.key]));
  }, [groups]);

  const items = useMemo(() => {
    const result: Item[] = [];
    for (const group of groups) {
      result.push({kind: 'layer', key: `layer:${group.key}`, group});
      if (!expanded.has(group.key)) continue;
      const shown = Math.min(group.objects.length, visibleCount[group.key] ?? OBJECT_PAGE_SIZE);
      for (let index = 0; index < shown; index++) {
        const row = group.objects[index];
        if (row === undefined) continue;
        result.push({kind: 'object', key: `obj:${group.key}:${row.oid}`, groupKey: group.key, row});
      }
      const remaining = group.objects.length - shown;
      if (remaining > 0) {
        result.push({kind: 'more', key: `more:${group.key}`, group, remaining});
      }
    }
    return result;
  }, [groups, expanded, visibleCount]);

  // Chọn mục đầu tiên khi cây vừa có dữ liệu hoặc mục đang focus bị đóng.
  useEffect(() => {
    if (items.length === 0) {
      setActiveKey(null);
      return;
    }
    if (activeKey === null || !items.some(item => item.key === activeKey)) {
      setActiveKey(items[0]?.key ?? null);
    }
  }, [items, activeKey]);

  function focusItem(key: string | undefined): void {
    if (key === undefined) return;
    setActiveKey(key);
    itemRefs.current.get(key)?.focus();
  }

  function toggleLayer(key: string): void {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function showMore(group: LayerGroup): void {
    setVisibleCount(previous => ({
      ...previous,
      [group.key]: (previous[group.key] ?? OBJECT_PAGE_SIZE) + OBJECT_PAGE_SIZE,
    }));
  }

  function activate(item: Item): void {
    if (item.kind === 'layer') toggleLayer(item.group.key);
    else if (item.kind === 'more') showMore(item.group);
    else onPick(item.row);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const current = items.findIndex(item => item.key === activeKey);
    const item = current >= 0 ? items[current] : undefined;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusItem(items[Math.min(items.length - 1, current + 1)]?.key ?? items[0]?.key);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusItem(items[Math.max(0, current - 1)]?.key);
        break;
      case 'Home':
        event.preventDefault();
        focusItem(items[0]?.key);
        break;
      case 'End':
        event.preventDefault();
        focusItem(items[items.length - 1]?.key);
        break;
      case 'ArrowRight':
        if (item?.kind === 'layer' && !expanded.has(item.group.key)) {
          event.preventDefault();
          toggleLayer(item.group.key);
        }
        break;
      case 'ArrowLeft':
        if (item?.kind === 'layer' && expanded.has(item.group.key)) {
          event.preventDefault();
          toggleLayer(item.group.key);
        } else if (item?.kind === 'object') {
          event.preventDefault();
          focusItem(`layer:${item.groupKey}`);
        }
        break;
      case 'Enter':
      case ' ':
        if (item !== undefined) {
          event.preventDefault();
          activate(item);
        }
        break;
      default:
        break;
    }
  }

  function rowProps(item: Item) {
    return {
      tabIndex: activeKey === item.key ? 0 : -1,
      ref: (element: HTMLDivElement | null) => {
        if (element === null) itemRefs.current.delete(item.key);
        else itemRefs.current.set(item.key, element);
      },
      onFocus: () => {
        setActiveKey(item.key);
        if (item.kind === 'object') onHover(item.row.oid);
      },
      onBlur: () => {
        if (item.kind === 'object') onHover(null);
      },
    };
  }

  if (groups.length === 0) {
    return <Text sx={{display: 'block', fontSize: 1, color: 'fg.muted'}}>Chưa có object nào.</Text>;
  }

  return (
    <Box
      role="tree"
      aria-label="Danh sách object theo layer"
      onKeyDown={onKeyDown}
      sx={{
        maxHeight: 520,
        overflowY: 'auto',
        border: 1,
        borderColor: 'border.default',
        borderRadius: 2,
        bg: 'canvas.default',
      }}
    >
      {items.map(item => {
        if (item.kind === 'layer') {
          const isExpanded = expanded.has(item.group.key);
          const layer = layers.find(entry => entry.key === item.group.key);
          return (
            <Box key={item.key}>
              <Box
                role="treeitem"
                aria-level={1}
                aria-expanded={isExpanded}
                {...rowProps(item)}
                onClick={() => toggleLayer(item.group.key)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  px: 2,
                  py: 1,
                  cursor: 'pointer',
                  fontWeight: '600',
                  fontSize: 1,
                  bg: 'canvas.subtle',
                  borderBottom: '1px solid var(--borderColor-default)',
                  '&:hover': {bg: 'canvas.inset'},
                  '&:focus-visible': {
                    outline: '2px solid var(--fgColor-accent)',
                    outlineOffset: '-2px',
                  },
                }}
              >
                {isExpanded ? (
                  <ChevronDownIcon size={14} aria-hidden="true" />
                ) : (
                  <ChevronRightIcon size={14} aria-hidden="true" />
                )}
                <Box
                  aria-hidden="true"
                  sx={{
                    width: 12,
                    height: 12,
                    borderRadius: '3px',
                    flexShrink: 0,
                    bg: layerDisplayColor(
                      {key: item.group.key, props: (layer?.props ?? {}) as {color?: unknown}},
                      {dark},
                    ),
                  }}
                />
                <Text sx={{fontWeight: '600'}}>{item.group.name}</Text>
                <Box sx={{flexGrow: 1}} />
                <Text sx={{color: 'fg.muted', fontSize: 1}}>{item.group.objectCount} object</Text>
              </Box>
            </Box>
          );
        }

        if (item.kind === 'more') {
          return (
            <Box
              key={item.key}
              role="treeitem"
              aria-level={2}
              {...rowProps(item)}
              onClick={() => showMore(item.group)}
              sx={{
                pl: 5,
                pr: 2,
                py: 1,
                fontSize: 1,
                color: 'accent.fg',
                cursor: 'pointer',
                borderBottom: '1px solid var(--borderColor-muted)',
                '&:hover': {bg: 'canvas.subtle'},
                '&:focus-visible': {
                  outline: '2px solid var(--fgColor-accent)',
                  outlineOffset: '-2px',
                },
              }}
            >
              Hiện thêm {Math.min(OBJECT_PAGE_SIZE, item.remaining)} object (còn {item.remaining})
            </Box>
          );
        }

        const Icon = typeIcon(item.row.entityType);
        const hovered = hoveredOid === item.row.oid;
        const selected = selectedOid === item.row.oid;
        return (
          <Box
            key={item.key}
            role="treeitem"
            aria-level={2}
            aria-selected={selected}
            {...rowProps(item)}
            onMouseEnter={() => onHover(item.row.oid)}
            onMouseLeave={() => onHover(null)}
            onClick={() => onPick(item.row)}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              pl: 5,
              pr: 2,
              py: 1,
              cursor: 'pointer',
              fontSize: 1,
              bg: selected ? 'accent.subtle' : hovered ? 'canvas.subtle' : 'transparent',
              boxShadow: selected ? 'inset 2px 0 0 var(--fgColor-accent)' : undefined,
              borderBottom: '1px solid var(--borderColor-muted)',
              '&:hover': {bg: 'canvas.subtle'},
              '&:focus-visible': {
                outline: '2px solid var(--fgColor-accent)',
                outlineOffset: '-2px',
              },
            }}
          >
            <Icon size={14} aria-hidden="true" />
            <Text sx={{fontWeight: '600', flexShrink: 0}}>{item.row.entityType}</Text>
            <Text className="mono" sx={{color: 'fg.muted'}}>
              {item.row.oidShort}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

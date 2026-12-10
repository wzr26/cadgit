import {Box, Heading, Text} from '@primer/react';

import {DIFF_STYLE, type DiffKind} from '../lib/diffStyle';

const ORDER: DiffKind[] = ['added', 'modifiedNew', 'modifiedOld', 'moved', 'removed'];

/**
 * Chú giải màu diff: màu + kiểu nét + biểu tượng + nhãn chữ (không chỉ
 * dựa vào màu, DESIGN_SYSTEM.md §7.3).
 */
export function DiffLegend({present}: {present: ReadonlySet<DiffKind>}) {
  const kinds = ORDER.filter(kind => present.has(kind));
  if (kinds.length === 0) return null;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 3,
        border: 1,
        borderColor: 'border.default',
        borderRadius: 2,
        px: 3,
        py: 2,
        mb: 3,
      }}
      aria-label="Chú giải màu diff"
    >
      {kinds.map(kind => {
        const style = DIFF_STYLE[kind];
        const Icon = style.icon;
        return (
          <Box key={kind} sx={{display: 'flex', alignItems: 'center', gap: 1}}>
            <Box
              aria-hidden="true"
              sx={{
                width: 24,
                borderTopWidth: 3,
                borderTopStyle: style.dash !== undefined ? 'dashed' : 'solid',
                borderTopColor: style.stroke,
              }}
            />
            <Icon size={16} aria-hidden="true" />
            <Text sx={{fontSize: 1}}>{style.label}</Text>
          </Box>
        );
      })}
    </Box>
  );
}

export function LayerChangesSection({items}: {items: Array<{layer: string; change: string}>}) {
  if (items.length === 0) return null;
  return (
    <Box sx={{mt: 3}}>
      <Heading as="h3" sx={{fontSize: 1, mb: 1}}>
        Thay đổi thuộc tính layer ({items.length})
      </Heading>
      <Box as="ul" sx={{m: 0, pl: 3, fontSize: 1}}>
        {items.map(item => (
          <li key={item.layer}>
            <Text sx={{fontWeight: '600'}}>{item.layer}</Text>
            <Text sx={{color: 'fg.muted'}}> — {item.change === 'add' ? 'thêm layer' : 'đổi thuộc tính'}</Text>
          </li>
        ))}
      </Box>
    </Box>
  );
}

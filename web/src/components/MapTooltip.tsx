import {Box, Text} from '@primer/react';

/** Thông tin tối thiểu để vẽ chú thích nổi trên bản đồ. */
export interface HoverInfo {
  oid: string;
  entityType: string;
  layerName: string;
  /** Trạng thái diff (Thêm, Sửa, Xóa…) — chỉ bản đồ diff mới có. */
  status?: string;
}

/**
 * Chú thích nổi khi rê chuột (P6-15): kiểu entity, layer, 8 ký tự đầu của
 * oid; bản đồ diff thêm trạng thái. `pointer-events: none` để không chặn
 * thao tác bản đồ; vị trí kẹp trong khung để không tràn mép.
 */
export function MapTooltip({
  info,
  x,
  y,
  containerWidth,
  containerHeight,
}: {
  info: HoverInfo;
  x: number;
  y: number;
  containerWidth?: number;
  containerHeight?: number;
}) {
  const width = 216;
  const left = Math.max(4, Math.min(x + 12, (containerWidth ?? width + 8) - width - 4));
  const above = containerHeight !== undefined && y > containerHeight - 76;
  const top = above ? Math.max(4, y - 56) : y + 12;

  return (
    <Box
      role="tooltip"
      sx={{
        position: 'absolute',
        left,
        top,
        width,
        zIndex: 20,
        pointerEvents: 'none',
        p: 2,
        borderRadius: 2,
        border: 1,
        borderColor: 'border.default',
        bg: 'neutral.emphasis',
        color: 'fg.onEmphasis',
      }}
    >
      <Text sx={{display: 'block', fontWeight: '600', fontSize: 1}}>
        {info.entityType} · {info.layerName}
      </Text>
      <Text className="mono" sx={{display: 'block', fontSize: 1}}>
        {info.oid.slice(0, 8)}
      </Text>
      {info.status !== undefined ? (
        <Text sx={{display: 'block', fontSize: 1}}>{info.status}</Text>
      ) : null}
    </Box>
  );
}

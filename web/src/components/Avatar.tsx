import {Box} from '@primer/react';

export const AVATAR_SIZES = [16, 20, 24, 32, 48] as const;
export type AvatarSize = (typeof AVATAR_SIZES)[number];

/**
 * Bảng màu identicon: cặp (nền nhạt, nét đậm) lấy từ token của theme
 * Primer, giống GitHub dùng màu khác nhau cho mỗi người. Không mã màu thô.
 */
const PALETTE: Array<{bg: string; fg: string}> = [
  {bg: 'accent.subtle', fg: 'accent.fg'},
  {bg: 'success.subtle', fg: 'success.fg'},
  {bg: 'attention.subtle', fg: 'attention.fg'},
  {bg: 'danger.subtle', fg: 'danger.fg'},
  {bg: 'done.subtle', fg: 'done.fg'},
  {bg: 'sponsors.subtle', fg: 'sponsors.fg'},
];

/** Băm FNV-1a 32 bit của tên đăng nhập (tất định, không mật mã). */
export function hashLogin(login: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < login.length; index++) {
    hash ^= login.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Ô lưới 5x5 đối xứng trái-phải: 15 bit từ băm (5 hàng x 3 cột). */
export function identiconCells(login: string): boolean[] {
  const normalized = login.toLowerCase();
  const cells: boolean[] = [];
  let bits = hashLogin(`cadgit:${normalized}:cells`);
  for (let row = 0; row < 5; row++) {
    const left: boolean[] = [];
    for (let col = 0; col < 3; col++) {
      left.push((bits & 1) === 1);
      bits >>>= 1;
      if (row === 4 && col === 2) break;
      if (bits === 0) bits = hashLogin(`cadgit:${normalized}:${row}:${col}`);
    }
    cells.push(...left, ...left.slice(0, 2).reverse());
  }
  return cells;
}

export function avatarPalette(login: string): {bg: string; fg: string} {
  const pick = PALETTE[hashLogin(login.toLowerCase()) % PALETTE.length];
  if (pick === undefined) throw new Error('bang mau avatar rong');
  return pick;
}

/**
 * Avatar tạo tất định từ tên đăng nhập (identicon lưới 5x5 đối xứng,
 * không gọi dịch vụ ngoài). Người dùng: hình tròn; tổ chức: khung vuông
 * bo góc, giống GitHub.
 */
export function Avatar({
  login,
  kind,
  size = 20,
}: {
  login: string;
  kind: 'user' | 'org';
  size?: AvatarSize;
}) {
  const {bg, fg} = avatarPalette(login);
  const cells = identiconCells(login);
  const rects: React.ReactNode[] = [];
  cells.forEach((filled, index) => {
    if (!filled) return;
    const row = Math.floor(index / 5);
    const col = index % 5;
    rects.push(<rect key={index} x={col} y={row} width={1} height={1} />);
  });
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: kind === 'user' ? '50%' : '6px',
        bg,
        color: fg,
        overflow: 'hidden',
        display: 'inline-flex',
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 5 5"
        shapeRendering="crispEdges"
        fill="currentColor"
        role="img"
        aria-label={login}
        style={{display: 'block'}}
      >
        {rects}
      </svg>
    </Box>
  );
}

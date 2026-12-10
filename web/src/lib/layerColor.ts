import {ACI7_ON_DARK, ACI7_ON_LIGHT, aciToCss} from './aciPalette';

/**
 * Màu hiển thị của layer trên bản đồ, bảng layer và chú giải (P6-13).
 *
 * - Layer có màu thật (`aci:N`, `rgb:R,G,B`) dùng đúng màu đó, chỉ tăng/giảm
 *   độ sáng vừa đủ để đạt tương phản 3:1 với nền sáng/tối hiện tại. Đây là
 *   ngoại lệ có lý do của quy tắc "không mã màu thô": màu là dữ liệu bản vẽ
 *   (AutoCAD), không phải màu trang trí của giao diện.
 * - `aci:7` là màu mặc định của AutoCAD: đen trên nền sáng, trắng trên nền tối.
 * - Layer không đặt màu (`bylayer`, `byblock`, thiếu trường) lấy từ bảng 16
 *   màu phân loại, gán theo khóa layer bằng băm ổn định (cùng layer luôn cùng
 *   màu giữa các lần tải và giữa các trang).
 *
 * `LAYER_COLOR_TOKENS` vẫn là token Primer cho các chip không phải layer
 * (ví dụ "Kiểu object"), không dùng cho dữ liệu bản vẽ nữa.
 */

export const LAYER_COLOR_TOKENS = [
  'accent.fg',
  'success.fg',
  'attention.fg',
  'danger.fg',
  'done.fg',
  'sponsors.fg',
] as const;

/** Bảng 16 màu cho layer không đặt màu (đủ để 70 layer không dồn một màu). */
export const LAYER_FALLBACK_PALETTE = [
  '#0969da',
  '#1a7f37',
  '#9a6700',
  '#cf222e',
  '#8250df',
  '#bf3989',
  '#0550ae',
  '#116329',
  '#7d4e00',
  '#a40e26',
  '#6639ba',
  '#a6336f',
  '#218bff',
  '#2da44e',
  '#bf8700',
  '#e5534b',
] as const;

/** Tương phản tối thiểu của nét vẽ với nền (WCAG cho đồ hoạ không phải chữ). */
export const MIN_CONTRAST = 3;

/** `accent.fg` -> `--fgColor-accent` (quy ước đặt tên của Primer). */
export function tokenToCssVar(token: string): string | null {
  const dot = token.indexOf('.');
  if (dot === -1) return null;
  const head = token.slice(0, dot);
  const tail = token.slice(dot + 1);
  if (head === '' || tail !== 'fg') return null;
  return `--fgColor-${head}`;
}

export type CssVarReader = (name: string) => string | null;

/** Đọc CSS var thật của trang (chỉ chạy trong trình duyệt). */
export function browserCssVar(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === '' ? null : value;
}

type Rgb = readonly [number, number, number];

function parseHex(color: string): Rgb | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(color.trim());
  if (match === null || match[1] === undefined) return null;
  const value = match[1];
  return [
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  ];
}

function toHex(rgb: Rgb): string {
  return `#${rgb
    .map(channel => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** Độ sáng tương đối WCAG (0 = đen, 1 = trắng). Sai định dạng thì null. */
export function relativeLuminance(color: string): number | null {
  const rgb = parseHex(color);
  if (rgb === null) return null;
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

/** Tỉ lệ tương phản WCAG giữa hai màu hex; sai định dạng thì trả 0. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la === null || lb === null) return 0;
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function mix(color: Rgb, target: Rgb, amount: number): Rgb {
  return [
    color[0] + (target[0] - color[0]) * amount,
    color[1] + (target[1] - color[1]) * amount,
    color[2] + (target[2] - color[2]) * amount,
  ];
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

/**
 * Giữ nguyên màu nếu đủ tương phản; nếu không thì kéo dần về trắng (nền tối)
 * hoặc về đen (nền sáng) từng bước 4% cho tới khi đạt `MIN_CONTRAST`.
 * Không đổi hue nhiều hơn mức cần thiết.
 */
export function ensureContrast(color: string, background: string): string {
  const rgb = parseHex(color);
  if (rgb === null) return color;
  const normal = toHex(rgb);
  if (contrastRatio(normal, background) >= MIN_CONTRAST) return normal;
  const backgroundLuminance = relativeLuminance(background);
  if (backgroundLuminance === null) return normal;
  const target = backgroundLuminance < 0.5 ? WHITE : BLACK;
  for (let step = 1; step <= 25; step += 1) {
    const candidate = toHex(mix(rgb, target, step * 0.04));
    if (contrastRatio(candidate, background) >= MIN_CONTRAST) return candidate;
  }
  return toHex(target);
}

/** Băm FNV-1a 32 bit: ổn định giữa các lần chạy, không phụ thuộc thứ tự mảng. */
export function stableHash(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** Chỉ số trong bảng màu phân loại, suy từ khóa layer. */
export function paletteIndex(key: string, size: number): number {
  if (size <= 0) return 0;
  return stableHash(key) % size;
}

export interface LayerColorInput {
  readonly key: string;
  readonly props?: {readonly color?: unknown} | null;
}

export interface LayerColorOptions {
  readonly dark?: boolean;
  readonly getVar?: CssVarReader;
  /** Nền để tính tương phản; mặc định đọc `--bgColor-default` của theme. */
  readonly background?: string;
}

/** Nền hiện tại: ưu tiên biến theme, không đọc được thì theo chế độ sáng/tối. */
export function layerBackground(options: LayerColorOptions = {}): string {
  if (options.background !== undefined) return options.background;
  const getVar = options.getVar ?? browserCssVar;
  return getVar('--bgColor-default') ?? (options.dark === true ? '#0d1117' : '#ffffff');
}

function specColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.startsWith('aci:')) {
    const index = Number(raw.slice(4));
    if (!Number.isInteger(index)) return null;
    return aciToCss(index);
  }
  if (raw.startsWith('rgb:')) {
    const parts = raw.slice(4).split(',');
    if (parts.length !== 3) return null;
    const nums = parts.map(part => Number(part));
    if (nums.some(value => !Number.isInteger(value) || value < 0 || value > 255)) return null;
    return toHex([nums[0] as number, nums[1] as number, nums[2] as number]);
  }
  return null;
}

/**
 * Màu CSS của một layer. Luôn trả màu hex cụ thể (không trả tên token) để
 * bảng layer, chú giải và bản đồ dùng đúng một giá trị.
 */
export function layerDisplayColor(layer: LayerColorInput, options: LayerColorOptions = {}): string {
  const background = layerBackground(options);
  const raw = layer.props?.color;
  // aci:7 = trắng, màu mặc định của AutoCAD; trên nền sáng vẽ đen như AutoCAD.
  if (raw === 'aci:7') return options.dark === true ? ACI7_ON_DARK : ACI7_ON_LIGHT;
  const direct = specColor(raw);
  if (direct !== null) return ensureContrast(direct, background);
  const base =
    LAYER_FALLBACK_PALETTE[paletteIndex(layer.key, LAYER_FALLBACK_PALETTE.length)] ??
    LAYER_FALLBACK_PALETTE[0];
  return ensureContrast(base, background);
}

import {Fill, Stroke, Style} from 'ol/style';

import {ACI7_ON_DARK, ACI7_ON_LIGHT, FALLBACK_STROKE, aciToCss} from './aciPalette';

/**
 * Phân giải màu hiển thị từ spec (`bylayer`, `aci:N`, `rgb:R,G,B`).
 *
 * - `bylayer`/`byblock` lấy màu layer (v1 không có block nên `byblock`
 *   cũng lấy màu layer, ghi rõ ở đây).
 * - `aci:7` (trắng) hiển thị trắng trên nền tối, đen trên nền sáng, đúng
 *   cách AutoCAD làm.
 * - Không giải được thì trả màu dự phòng (không im lặng bỏ qua).
 */
export function resolveColor(
  spec: string,
  layerSpec: string,
  options?: {dark?: boolean},
): string {
  const dark = options?.dark ?? false;
  const direct = resolveSingle(spec, dark);
  if (direct !== null) return direct;
  if (spec === 'bylayer' || spec === 'byblock') {
    const fromLayer = resolveSingle(layerSpec, dark);
    if (fromLayer !== null) return fromLayer;
  }
  return FALLBACK_STROKE;
}

function resolveSingle(spec: string, dark: boolean): string | null {
  if (spec === 'bylayer' || spec === 'byblock') return null;
  if (spec === 'aci:7') return dark ? ACI7_ON_DARK : ACI7_ON_LIGHT;
  if (spec.startsWith('aci:')) {
    const index = Number(spec.slice(4));
    return aciToCss(index);
  }
  if (spec.startsWith('rgb:')) {
    const parts = spec.slice(4).split(',');
    if (parts.length !== 3) return null;
    const nums = parts.map(part => Number(part));
    if (nums.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const [r, g, b] = nums as [number, number, number];
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  return null;
}

function toHex(n: number): string {
  return n.toString(16).padStart(2, '0').toUpperCase();
}

/** Phân giải linetype entity (gặp `bylayer` thì lấy của layer). */
export function resolveLinetype(entity: string, layer: string): string {
  if (entity === 'bylayer' || entity === 'byblock') return layer.toLowerCase();
  return entity.toLowerCase();
}

/**
 * Quy đổi linetype sang nét đứt ở mức đơn giản. Tên lạ thì liền nét
 * (không bịa kiểu nét mới).
 */
export function linetypeToDash(linetype: string): number[] | undefined {
  switch (linetype.toLowerCase()) {
    case 'continuous':
    case 'solid':
    case 'bylayer':
    case 'byblock':
      return undefined;
    case 'dashed':
    case 'dash':
    case 'hidden':
      return [8, 5];
    case 'dotted':
    case 'dot':
      return [2, 4];
    case 'dashdot':
      return [12, 4, 3, 4];
    case 'center':
      return [16, 4, 4, 4];
    default:
      return undefined;
  }
}

export interface FeatureStyleOptions {
  stroke: string;
  dash?: number[];
  closed: boolean;
  width?: number;
  selected?: boolean;
  opacity?: number;
}

const styleCache = new Map<string, Style[]>();

/**
 * Vẽ đường có viền tương phản kép: lõi giữ màu layer, viền trắng và tối giúp
 * tách nét khỏi nền sáng/tối ở mọi mức zoom. Style được cache theo tham số.
 */
export function makeFeatureStyle(options: FeatureStyleOptions): Style[] {
  const base = options.width ?? 2.5;
  const width = options.selected === true ? Math.max(base, 4.5) : base;
  const key = [
    options.stroke,
    options.dash === undefined ? '' : options.dash.join(','),
    options.closed ? 'c' : 'o',
    String(width),
    options.selected === true ? 's' : '',
    String(options.opacity ?? 1),
  ].join('|');
  const cached = styleCache.get(key);
  if (cached !== undefined) return cached;

  const opacity = Math.max(0, Math.min(1, options.opacity ?? 1));
  const alphaColor = (color: string): string => {
    if (color.startsWith('rgba(')) {
      const values = color.slice(5, -1).split(',');
      return `rgba(${values[0]},${values[1]},${values[2]},${Number(values[3] ?? 1) * opacity})`;
    }
    if (color.startsWith('rgb(')) return color.replace(/^rgb\((.*)\)$/, `rgba($1,${opacity})`);
    if (/^#[0-9a-f]{6}$/i.test(color)) return `rgba(${parseInt(color.slice(1, 3), 16)},${parseInt(color.slice(3, 5), 16)},${parseInt(color.slice(5, 7), 16)},${opacity})`;
    return color;
  };
  const casing = (color: string, extra: number) =>
    new Style({
      stroke: new Stroke({
        color: alphaColor(color),
        width: width + extra,
        lineDash: options.dash,
        lineCap: 'round',
        lineJoin: 'round',
      }),
    });
  const styles = [
    casing('rgba(0, 0, 0, 0.82)', 4),
    casing('rgba(255, 255, 255, 0.96)', 2),
    new Style({
      stroke: new Stroke({
        color: alphaColor(options.stroke),
        width,
        lineDash: options.dash,
        lineCap: 'round',
        lineJoin: 'round',
      }),
      fill: options.closed ? new Fill({color: alphaColor(options.stroke)}) : undefined,
    }),
  ];
  styleCache.set(key, styles);
  return styles;
}
/** Số Style đang cache (để test). */
export function styleCacheSize(): number {
  return styleCache.size;
}

/** Xóa cache (để test). */
export function clearStyleCache(): void {
  styleCache.clear();
}

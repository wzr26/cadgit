/**
 * Mẫu theo dõi layer (P7-06): cùng quy ước với server (`normalizePattern`,
 * `patternMatches`): layerKey chữ hoa, hoặc tiền tố kết thúc bằng một dấu `*`.
 */

/** Chuẩn hóa mẫu người dùng gõ; `null` nếu rỗng, quá dài hay có `*` không ở cuối. */
export function normalizeWatchPattern(raw: string): string | null {
  // layerKey chỉ đổi chữ ASCII thành hoa (server là nơi chuẩn hóa cuối cùng).
  const key = raw.trim().normalize('NFC').replace(/[a-z]/g, letter => letter.toUpperCase());
  if (key.length === 0 || key.length > 200) return null;
  const star = key.indexOf('*');
  if (star !== -1 && star !== key.length - 1) return null;
  return key;
}

/** Mẫu có khớp khóa layer không. */
export function watchPatternMatches(pattern: string, key: string): boolean {
  if (pattern.endsWith('*')) return key.startsWith(pattern.slice(0, -1));
  return pattern === key;
}

/** Mẫu theo dõi đầu tiên (khác chính xác `key`) đang bao layer này, nếu có. */
export function coveringPattern(patterns: readonly string[], key: string): string | null {
  for (const pattern of patterns) {
    if (pattern !== key && watchPatternMatches(pattern, key)) return pattern;
  }
  return null;
}

/**
 * Tách phạm vi compare `base...head` (P6-04). Tên nhánh có thể chứa `/`
 * (mã hóa URL từng vế); hash đầy đủ không chứa `/`. Dấu `...` phân tách
 * (tên ref Git cấm `..` nên không nhập nhằng).
 */
export interface ParsedRange {
  base: string;
  head: string;
}

/** Tách chuỗi range; `null` khi thiếu vế hoặc có hơn một `...`. */
export function parseRange(range: string): ParsedRange | null {
  const parts = range.split('...');
  if (parts.length !== 2) return null;
  const base = (parts[0] ?? '').trim();
  const head = (parts[1] ?? '').trim();
  if (base === '' || head === '') return null;
  return {base, head};
}

/** Dựng đoạn range cho URL từ hai vế (mã hóa từng vế). */
export function buildRange(base: string, head: string): string {
  return `${encodeURIComponent(base)}...${encodeURIComponent(head)}`;
}

/** Tách đoạn range trong URL thành hai vế đã giải mã. */
export function splitUrlRange(range: string): ParsedRange | null {
  const parts = range.split('...');
  if (parts.length !== 2) return null;
  try {
    const base = decodeURIComponent(parts[0] ?? '').trim();
    const head = decodeURIComponent(parts[1] ?? '').trim();
    if (base === '' || head === '') return null;
    return {base, head};
  } catch {
    return null;
  }
}

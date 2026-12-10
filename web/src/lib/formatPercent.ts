/**
 * Phần trăm theo tiếng Việt (dấu phẩy thập phân), kiểu GitHub: dưới 0,1%
 * nhưng vẫn có object thì ghi "< 0,1%" thay vì "0,0%" (P6-13).
 */
export function formatPercent(count: number, total: number): string {
  if (total <= 0 || count <= 0) return '0%';
  const percent = (count / total) * 100;
  if (percent < 0.1) return '< 0,1%';
  return `${percent.toFixed(1).replace('.', ',')}%`;
}

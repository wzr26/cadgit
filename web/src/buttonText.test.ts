import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';

// Vitest chạy với cwd là web/, nên src nằm ở <cwd>/src.
const SRC_DIR = join(process.cwd(), 'src');

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'buttonText.test.ts') continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...listSourceFiles(full));
    } else if (name.endsWith('.tsx') || name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Quét chống tái phát lỗi P6-07a: nút `Box as="button"` tự viết phải đặt
 * `color` trong `sx`, nếu không trình duyệt dùng màu chữ mặc định của nút
 * (đen) kể cả ở chế độ tối. Thành phần Primer (`Link`, `Button`,
 * `IconButton` với `as="button"`) đã có màu riêng nên được miễn.
 */
describe('nut tu viet Box as="button" phai co mau chu', () => {
  it('moi Box as="button" trong web/src co color trong sx', () => {
    const offenders: string[] = [];
    for (const file of listSourceFiles(SRC_DIR)) {
      const text = readFileSync(file, 'utf8');
      let fromIndex = 0;
      while (true) {
        const matchIndex = text.indexOf('as="button"', fromIndex);
        if (matchIndex === -1) break;
        fromIndex = matchIndex + 1;
        const tagStart = Math.max(text.lastIndexOf('<Box', matchIndex), text.lastIndexOf('<Link', matchIndex));
        if (tagStart === -1) continue;
        const isBox = text.lastIndexOf('<Box', matchIndex) > text.lastIndexOf('<Link', matchIndex);
        if (!isBox) continue;
        const segment = text.slice(matchIndex, matchIndex + 1200);
        if (!/color\s*:/.test(segment)) {
          const line = text.slice(0, matchIndex).split('\n').length;
          offenders.push(`${file.split('src')[1]}:${line}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

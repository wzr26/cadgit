import {describe, expect, it} from 'vitest';

import {formatPercent} from './lib/formatPercent';

describe('phan tram kieu GitHub (P6-13)', () => {
  it('duoi 0,1% nhung co object thi ghi "< 0,1%"', () => {
    expect(formatPercent(5, 24280)).toBe('< 0,1%');
    expect(formatPercent(1, 1001)).toBe('< 0,1%');
  });

  it('dung dau phay thap phan, mot chu so', () => {
    expect(formatPercent(1, 1000)).toBe('0,1%');
    expect(formatPercent(89, 100)).toBe('89,0%');
    expect(formatPercent(100, 100)).toBe('100,0%');
    expect(formatPercent(13, 100)).toBe('13,0%');
  });

  it('khong co object thi 0%', () => {
    expect(formatPercent(0, 100)).toBe('0%');
    expect(formatPercent(0, 0)).toBe('0%');
    expect(formatPercent(3, 0)).toBe('0%');
  });
});

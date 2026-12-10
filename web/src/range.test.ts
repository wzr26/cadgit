import {describe, expect, it} from 'vitest';

import {buildRange, parseRange, splitUrlRange} from './lib/parseRange';

describe('parseRange', () => {
  it('tach base...head', () => {
    expect(parseRange('main...sua-nha-x')).toEqual({base: 'main', head: 'sua-nha-x'});
  });

  it('thieu mot ve thi null', () => {
    expect(parseRange('main...')).toBeNull();
    expect(parseRange('...main')).toBeNull();
    expect(parseRange('main')).toBeNull();
    expect(parseRange('')).toBeNull();
  });

  it('nhieu dau ... thi null', () => {
    expect(parseRange('a...b...c')).toBeNull();
  });

  it('nhanh co dau /: ma hoa hai chieu tron', () => {
    const range = buildRange('feature/nha-x', 'main');
    expect(range).toBe('feature%2Fnha-x...main');
    expect(splitUrlRange(range)).toEqual({base: 'feature/nha-x', head: 'main'});
  });

  it('hash day du qua lai nguyen ven', () => {
    const hash = 'b7f06728066b158a0032b5e81d541e26a5c0ca7a1f8bac5ab740cec1a2c10377';
    expect(splitUrlRange(buildRange(hash, 'main'))).toEqual({base: hash, head: 'main'});
  });

  it('chuoi ma hoa sai thi null', () => {
    expect(splitUrlRange('%E0%A4%A...main')).toBeNull();
  });
});

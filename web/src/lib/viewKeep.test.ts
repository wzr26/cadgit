import {describe, expect, it} from 'vitest';
import {extentOfOids, oidsInView} from './viewKeep';

describe('oidsInView', () => {
  it('chỉ lấy object có khung bao cắt khung nhìn', () => {
    const items = [
      {oid: 'a', extent: [0, 0, 10, 10]},
      {oid: 'b', extent: [100, 100, 110, 110]},
      {oid: 'c', extent: [5, 5, 50, 50]},
    ];
    expect(oidsInView([1, 1, 8, 8], items)).toEqual(['a', 'c']);
    expect(oidsInView([200, 200, 300, 300], items)).toEqual([]);
  });
});

describe('extentOfOids', () => {
  const table = new Map<string, number[]>([
    ['a', [0, 0, 10, 10]],
    ['b', [20, -5, 30, 4]],
  ]);
  it('hợp khung bao của các oid có hình học', () => {
    expect(extentOfOids(['a', 'b', 'zz'], oid => table.get(oid))).toEqual([0, -5, 30, 10]);
  });
  it('null khi không oid nào có hình học', () => {
    expect(extentOfOids(['zz'], oid => table.get(oid))).toBeNull();
    expect(extentOfOids([], oid => table.get(oid))).toBeNull();
  });
});

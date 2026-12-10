import { describe, expect, it } from 'vitest';

import { ancestors, generation, isAncestor, mergeBase, type CommitGraph } from '../src/index.js';

/** Đồ thị commit viết tay: hash ngắn là đủ (vector `mergebase` cũng vậy). */
function graphOf(parents: Readonly<Record<string, string[]>>): CommitGraph {
  return { parents: (hash) => parents[hash] ?? [] };
}

describe('generation (spec/protocol.md §9)', () => {
  const graph = graphOf({
    a: [],
    b: ['a'],
    c: ['b'],
    d: ['c'],
    e: ['c'],
    f: ['d', 'e'],
  });

  it('commit goc co generation 0', () => {
    expect(generation('a', graph)).toBe(0);
  });

  it('generation = 1 + max(generation của cha)', () => {
    expect(generation('b', graph)).toBe(1);
    expect(generation('c', graph)).toBe(2);
    expect(generation('d', graph)).toBe(3);
    expect(generation('e', graph)).toBe(3);
    expect(generation('f', graph)).toBe(4);
  });
});

describe('isAncestor (spec/protocol.md §9)', () => {
  const graph = graphOf({
    a: [],
    b: ['a'],
    c: ['b'],
    d: ['c'],
    e: ['c'],
  });

  it('mot commit la to tien cua chinh no', () => {
    expect(isAncestor('a', 'a', graph)).toBe(true);
  });

  it('a la to tien cua b', () => {
    expect(isAncestor('a', 'd', graph)).toBe(true);
    expect(isAncestor('b', 'd', graph)).toBe(true);
  });

  it('khong phai to tien thi false', () => {
    expect(isAncestor('d', 'a', graph)).toBe(false);
    expect(isAncestor('d', 'e', graph)).toBe(false);
  });
});

describe('ancestors', () => {
  const graph = graphOf({ a: [], b: ['a'], c: ['b'], d: ['c'], e: ['c'] });

  it('gom ca chinh no', () => {
    expect([...ancestors('d', graph)].sort()).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('mergeBase (spec/protocol.md §6.7)', () => {
  it('duong thang: base la commit chung gan nhat', () => {
    const graph = graphOf({ a: [], b: ['a'], c: ['b'] });
    // "b" là tổ tiên của "c" nên nó là ứng viên có generation lớn nhất.
    expect(mergeBase('b', 'c', graph)).toBe('b');
    expect(mergeBase('a', 'c', graph)).toBe('a');
  });

  it('a la to tien cua b thi base la a', () => {
    const graph = graphOf({ a: [], b: ['a'], c: ['b'] });
    expect(mergeBase('a', 'c', graph)).toBe('a');
    expect(mergeBase('c', 'a', graph)).toBe('a');
  });

  it('re nhanh don gian', () => {
    const graph = graphOf({ a: [], b: ['a'], c: ['a'], d: ['b'], e: ['c'] });
    expect(mergeBase('d', 'e', graph)).toBe('a');
  });

  it('da merge mot lan: chon phan tu co generation lon nhat', () => {
    const graph = graphOf({ a: [], b: ['a'], c: ['b'], d: ['c'], e: ['c'], m: ['d', 'e'] });
    // "d" và "e" đều là tổ tiên chung; "d" và "e" cùng generation, "m" lớn hơn.
    expect(mergeBase('m', 'd', graph)).toBe('d');
  });

  it('criss-cross: hai to tien chung cung generation thi chon hash nho theo byte', () => {
    // a -> b -> d ┐
    // a -> c -> e ┘  m1 = (d, e), m2 = (e, d)
    const graph = graphOf({
      a: [],
      b: ['a'],
      c: ['a'],
      d: ['b'],
      e: ['c'],
      m1: ['d', 'e'],
      m2: ['e', 'd'],
    });
    // "d" và "e" cùng generation 2, "d" < "e" theo byte.
    expect(mergeBase('m1', 'm2', graph)).toBe('d');
  });

  it('hai lich su khong lien quan: khong co base', () => {
    const graph = graphOf({ a: [], b: ['a'], x: [], y: ['x'] });
    expect(mergeBase('b', 'y', graph)).toBeNull();
  });
});

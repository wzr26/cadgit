import { describe, expect, it } from 'vitest';

import { CoreError, angle, normalVector, q6, q9, roundHalfEven } from '../src/index.js';

/**
 * Giá trị kiểm tra ở `spec/format.md` §9.1 được GÕ CỨNG, không đọc từ vector:
 * vector do chính `core-ts` sinh ra nên không thể tự chứng minh.
 */
describe('roundHalfEven (spec/format.md §3.1)', () => {
  const cases: ReadonlyArray<readonly [number, number]> = [
    [0.5, 0],
    [1.5, 2],
    [2.5, 2],
    [-0.5, 0],
    [-1.5, -2],
    [-2.5, -2],
    [0.4999999999999999, 0],
    [2.5000000000000004, 3],
  ];

  for (const [input, expected] of cases) {
    it(`roundHalfEven(${input}) = ${expected}`, () => {
      expect(roundHalfEven(input)).toBe(expected);
    });
  }

  it('khong bao gio ghi -0', () => {
    expect(Object.is(roundHalfEven(-0), 0)).toBe(true);
    expect(Object.is(roundHalfEven(-0.4), 0)).toBe(true);
    expect(Object.is(roundHalfEven(-0.5), 0)).toBe(true);
  });

  it('tu choi NaN va Infinity', () => {
    expect(() => roundHalfEven(Number.NaN)).toThrow(CoreError);
    expect(() => roundHalfEven(Number.POSITIVE_INFINITY)).toThrow(CoreError);
    expect(() => roundHalfEven(Number.NEGATIVE_INFINITY)).toThrow(CoreError);
  });

  it('bao loi number_out_of_range', () => {
    try {
      roundHalfEven(Number.NaN);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect(error).toBeInstanceOf(CoreError);
      expect((error as CoreError).code).toBe('number_out_of_range');
    }
  });
});

describe('q6 (spec/format.md §3.2)', () => {
  const cases: ReadonlyArray<readonly [number, number]> = [
    [1, 1000000],
    [10.5, 10500000],
    [-3.25, -3250000],
    [0.1234565, 123456],
    [2700.0000004, 2700000000],
  ];

  for (const [input, expected] of cases) {
    it(`q6(${input}) = ${expected}`, () => {
      expect(q6(input)).toBe(expected);
    });
  }

  it('khong ghi -0', () => {
    expect(Object.is(q6(-0), 0)).toBe(true);
    expect(Object.is(q6(-1e-9), 0)).toBe(true);
  });

  it('lam tron nua chuan o bien', () => {
    expect(q6(0.0000005)).toBe(0);
    expect(q6(0.0000015)).toBe(2);
  });

  it('tu choi gia tri vuot 2^53 - 1', () => {
    try {
      q6(1e10);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('number_out_of_range');
    }
  });
});

describe('q9 (spec/format.md §3.2)', () => {
  const cases: ReadonlyArray<readonly [number, number]> = [
    [1, 1000000000],
    [0.5, 500000000],
    [-0.175, -175000000],
    [0.414213562, 414213562],
    [3.14159265358979, 3141592654],
  ];

  for (const [input, expected] of cases) {
    it(`q9(${input}) = ${expected}`, () => {
      expect(q9(input)).toBe(expected);
    });
  }

  it('tu choi gia tri vuot 2^53 - 1', () => {
    try {
      q9(1e10);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('number_out_of_range');
    }
  });
});

describe('angle (spec/format.md §3.3)', () => {
  const cases: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [Math.PI / 2, 1570796327],
    [-Math.PI / 2, 4712388980],
    [2 * Math.PI, 0],
    [7, 716814693],
    [-1e-20, 0],
  ];

  for (const [input, expected] of cases) {
    it(`angle(${input}) = ${expected}`, () => {
      expect(angle(input)).toBe(expected);
    });
  }

  it('chuan hoa ve [0, 2pi)', () => {
    expect(angle(4 * Math.PI)).toBe(0);
    expect(angle(-2 * Math.PI)).toBe(0);
    expect(angle(3 * Math.PI * 0.5)).toBe(4712388980);
  });

  it('gan 2pi ve 0', () => {
    expect(angle(2 * Math.PI - 1e-9)).toBe(6283185306);
    expect(angle(2 * Math.PI)).toBe(0);
  });
});

describe('normalVector (spec/format.md §3.4)', () => {
  it('luong tu ba thanh phan', () => {
    expect(normalVector([0, 0, 1])).toEqual([0, 0, 1000000000]);
    expect(normalVector([0, 0, -1])).toEqual([0, 0, -1000000000]);
    expect(normalVector([0.5, 0.25, 1])).toEqual([500000000, 250000000, 1000000000]);
  });

  it('tu choi vector khong phai 3 thanh phan', () => {
    expect(() => normalVector([0, 1])).toThrow(CoreError);
  });
});

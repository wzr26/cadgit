import { describe, expect, it } from 'vitest';

import { CoreError, canonicalize, compareCodePoints, isCanonical, parseCanonical, writeJsonString } from '../src/index.js';

describe('canonicalize - thu tu khoa (spec/format.md §2.1)', () => {
  it('khoa sap theo byte UTF-8, chu hoa truoc chu thuong', () => {
    expect(canonicalize({ b: 1, A: 2, a: 3, B: 4 })).toBe('{"A":2,"B":4,"a":3,"b":1}');
  });

  it('hAlign dung truoc height', () => {
    const body = canonicalize({ height: 1, hAlign: 2 });
    expect(body).toBe('{"hAlign":2,"height":1}');
    expect(body.indexOf('hAlign')).toBeLessThan(body.indexOf('height'));
  });

  it('mang giu nguyen thu tu', () => {
    expect(canonicalize([3, 1, 2])).toBe('[3,1,2]');
  });

  it('khong co khoang trang hay xuong dong', () => {
    const body = canonicalize({ a: [1, { b: 'x' }], c: true });
    expect(body).toBe('{"a":[1,{"b":"x"}],"c":true}');
  });

  it('so sanh theo diem ma, khong phai theo don vi UTF-16', () => {
    // U+FF21 (FULLWIDTH LATIN CAPITAL A) lai nam truoc U+1D400 trong UTF-8,
    // nhung lai nam sau trong UTF-16 (vì cap surrogate bat dau o 0xD835).
    expect(compareCodePoints('\uFF21', '\u{1D400}')).toBe(-1);
    expect(compareCodePoints('\u{1D400}', '\uFF21')).toBe(1);
    expect('\u{1D400}' < '\uFF21').toBe(true);
    expect(canonicalize({ '\u{1D400}': 1, '\uFF21': 2 })).toBe('{"\uFF21":2,"\u{1D400}":1}');
  });
});

describe('canonicalize - chuoi (spec/format.md §2.3)', () => {
  it('escape dung tung ky tu', () => {
    expect(canonicalize('a"b')).toBe('"a\\"b"');
    expect(canonicalize('a\\b')).toBe('"a\\\\b"');
    expect(canonicalize('a\nb')).toBe('"a\\nb"');
    expect(canonicalize('a\tb')).toBe('"a\\tb"');
    expect(canonicalize('a\rb')).toBe('"a\\rb"');
    expect(canonicalize('a\fb')).toBe('"a\\fb"');
    expect(canonicalize('a\bb')).toBe('"a\\bb"');
  });

  it('mau dieu khien con lai ghi \\\\u00xx hex thuong', () => {
    expect(canonicalize('a\u0000b')).toBe('"a\\u0000b"');
    expect(canonicalize('a\u001Fb')).toBe('"a\\u001fb"');
    expect(canonicalize('a\u001fb')).toBe('"a\\u001fb"');
  });

  it('ky tu khac ghi nguyen van, khong escape', () => {
    expect(canonicalize('a/b')).toBe('"a/b"');
    expect(canonicalize('a\u007Fb')).toBe('"a\u007Fb"');
    expect(canonicalize('a\u2028b')).toBe('"a\u2028b"');
    expect(canonicalize('a\u2029b')).toBe('"a\u2029b"');
    expect(canonicalize('a\u00e9b')).toBe('"a\u00e9b"');
  });

  it('chuan hoa NFC truoc khi ghi', () => {
    const composed = 'Nh\u00E0 A';
    const decomposed = 'Nha\u0300 A';
    expect(composed).not.toBe(decomposed);
    expect(canonicalize(composed)).toBe(canonicalize(decomposed));
    expect(canonicalize(decomposed)).toBe('"Nh\u00E0 A"');
  });

  it('tu choi surrogate le', () => {
    expect(() => canonicalize('a\uD800b')).toThrow(CoreError);
    try {
      canonicalize('a\uDC00b');
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('not_canonical');
    }
  });

  it('writeJsonString tra ve chuoi JSON kem dau nhay', () => {
    expect(writeJsonString('a"b')).toBe('"a\\"b"');
  });
});

describe('canonicalize - so (spec/format.md §2.4)', () => {
  it('chi ghi so nguyen', () => {
    expect(canonicalize(0)).toBe('0');
    expect(canonicalize(-7)).toBe('-7');
    expect(canonicalize(9007199254740991)).toBe('9007199254740991');
  });

  it('khong bao gio ghi -0', () => {
    expect(canonicalize(-0)).toBe('0');
    expect(canonicalize({ a: -0 })).toBe('{"a":0}');
  });

  it('tu choi so khong nguyen', () => {
    try {
      canonicalize(1.5);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('not_canonical');
    }
  });

  it('tu choi so vuot 2^53 - 1 va so khong huu han', () => {
    expect(() => canonicalize(9007199254740992)).toThrow(CoreError);
    expect(() => canonicalize(Number.NaN)).toThrow(CoreError);
    expect(() => canonicalize(Number.POSITIVE_INFINITY)).toThrow(CoreError);
  });
});

describe('canonicalize - truong va gia tri dac biet (spec/format.md §2.5)', () => {
  it('null khong duoc xuat hien', () => {
    try {
      canonicalize({ a: null });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('not_canonical');
    }
  });

  it('truong khong co gia tri thi bo han', () => {
    expect(canonicalize({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it('ghi true/false', () => {
    expect(canonicalize({ a: true, b: false })).toBe('{"a":true,"b":false}');
  });
});

describe('parseCanonical (spec/format.md §2)', () => {
  it('doc lai duoc than da chuan hoa', () => {
    expect(parseCanonical('{"a":1,"b":[1,2]}')).toEqual({ a: 1, b: [1, 2] });
  });

  it('tu choi than co khoang trang', () => {
    expect(() => parseCanonical('{"a": 1}')).toThrow(CoreError);
  });

  it('tu choi khoa khong dung thu tu', () => {
    expect(() => parseCanonical('{"b":1,"a":2}')).toThrow(CoreError);
  });

  it('tu choi escape vi sai quy tac', () => {
    expect(() => parseCanonical('{"a":"\\u001F"}')).toThrow(CoreError);
    expect(() => parseCanonical('{"a":"\\/"}')).toThrow(CoreError);
  });

  it('tu choi -0 va so khong nguyen', () => {
    expect(() => parseCanonical('{"a":-0}')).toThrow(CoreError);
    expect(() => parseCanonical('{"a":1.5}')).toThrow(CoreError);
  });

  it('tu choi null', () => {
    expect(() => parseCanonical('{"a":null}')).toThrow(CoreError);
  });

  it('tu choi khoa trung nhau', () => {
    expect(() => parseCanonical('{"a":1,"a":2}')).toThrow(CoreError);
  });

  it('isCanonical khong nem loi', () => {
    expect(isCanonical('{"a":1}')).toBe(true);
    expect(isCanonical('{"a": 1}')).toBe(false);
  });
});

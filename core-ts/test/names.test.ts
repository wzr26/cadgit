import { describe, expect, it } from 'vitest';

import {
  CoreError,
  bucketOf,
  isAciColor,
  isEntityColor,
  isEntityLineweight,
  isEntityLinetype,
  isFoldedName,
  isLayerColor,
  isLayerLineweight,
  isLayerLinetype,
  isLinetypeName,
  isOid,
  layerKey,
  lowerAscii,
  upperAscii,
} from '../src/index.js';

describe('gap chu ASCII (spec/format.md §4.1)', () => {
  it('lowerAscii chi doi A-Z', () => {
    expect(lowerAscii('ABCxyz')).toBe('abcxyz');
    expect(lowerAscii('Nhà')).toBe('nhà');
  });

  it('upperAscii chi doi a-z', () => {
    expect(upperAscii('abcXYZ')).toBe('ABCXYZ');
    expect(upperAscii('nhà')).toBe('NHà');
  });

  it('khong doi sharp s', () => {
    // `toUpperCase()` cua JavaScript doi "ß" thanh "SS".
    expect(upperAscii('ß')).toBe('ß');
    expect(lowerAscii('ẞ')).toBe('ẞ');
  });

  it('khong doi chu Latin khong phai ASCII', () => {
    // "I" cham dau (U+0130) khong phai ASCII nen khong doi.
    expect(lowerAscii('İ')).toBe('İ');
    expect(upperAscii('ı')).toBe('ı');
    // ASCII van doi dung chu quy tac.
    expect(lowerAscii('I')).toBe('i');
    expect(upperAscii('i')).toBe('I');
  });
});

describe('layerKey (spec/format.md §4.2)', () => {
  it('upperAscii cua NFC', () => {
    expect(layerKey('Nha')).toBe('NHA');
    expect(layerKey('NHA')).toBe('NHA');
  });

  it('chu hoa khac nhau o ky tu khong phai ASCII thi key khac nhau', () => {
    // "a" khong phai ASCII nen khong duoc gap chu: "nha" va "NHÀ" la hai layer khac nhau.
    expect(layerKey('nh\u00E0')).not.toBe(layerKey('NH\u00C0'));
  });
  it('NFC truoc khi gap chu', () => {
    expect(layerKey('Nha\u0300')).toBe(layerKey('Nh\u00E0'));
  });
});

describe('oid (spec/format.md §4.4)', () => {
  it('UUID v4 viet thuong', () => {
    expect(isOid('3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f')).toBe(true);
    expect(isOid('3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5')).toBe(false);
    expect(isOid('3F2A9C10-7B1E-4D2A-9C55-0A1B2C3D4E5F')).toBe(false);
    expect(isOid('3f2a9c10-7b1e-1d2a-9c55-0a1b2c3d4e5f')).toBe(false);
    expect(isOid('3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5g')).toBe(false);
  });

  it('bucket la hai ky tu hex dau', () => {
    expect(bucketOf('3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f')).toBe('3f');
  });

  it('oid sai thi nem loi', () => {
    expect(() => bucketOf('x')).toThrow(CoreError);
  });
});

describe('mau, linetype, lineweight (spec/format.md §4.3)', () => {
  it('mau theo entity chap nhan bylayer va byblock', () => {
    expect(isEntityColor('bylayer')).toBe(true);
    expect(isEntityColor('byblock')).toBe(true);
    expect(isLayerColor('bylayer')).toBe(false);
    expect(isLayerColor('byblock')).toBe(false);
  });

  it('mau aci tu 1 den 255', () => {
    expect(isAciColor('aci:1')).toBe(true);
    expect(isAciColor('aci:255')).toBe(true);
    expect(isAciColor('aci:0')).toBe(false);
    expect(isAciColor('aci:256')).toBe(false);
    expect(isAciColor('aci:01')).toBe(false);
  });

  it('mau rgb tu 0 den 255, khong khoang trang', () => {
    expect(isEntityColor('rgb:0,0,0')).toBe(true);
    expect(isEntityColor('rgb:255,128,0')).toBe(true);
    expect(isEntityColor('rgb:256,0,0')).toBe(false);
    expect(isEntityColor('rgb:0, 0, 0')).toBe(false);
  });

  it('linetype cua entity cho phep bylayer va byblock, cua layer thi khong', () => {
    expect(isEntityLinetype('bylayer')).toBe(true);
    expect(isEntityLinetype('continuous')).toBe(true);
    expect(isLayerLinetype('bylayer')).toBe(false);
    expect(isLayerLinetype('continuous')).toBe(true);
  });

  it('ten linetype da gap chu moi hop le trong blob', () => {
    expect(isFoldedName('continuous')).toBe(true);
    expect(isFoldedName('Continuous')).toBe(false);
    expect(isLinetypeName('Continuous')).toBe(true);
  });

  it('lineweight tu 0 den 211', () => {
    expect(isEntityLineweight('bylayer')).toBe(true);
    expect(isEntityLineweight('default')).toBe(true);
    expect(isEntityLineweight('lw:0')).toBe(true);
    expect(isEntityLineweight('lw:211')).toBe(true);
    expect(isEntityLineweight('lw:212')).toBe(false);
    expect(isLayerLineweight('bylayer')).toBe(false);
    expect(isLayerLineweight('default')).toBe(true);
  });
});

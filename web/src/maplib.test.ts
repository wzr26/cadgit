import {describe, expect, it} from 'vitest';

import {ACI7_ON_LIGHT, FALLBACK_STROKE, aciToCss} from './lib/aciPalette';
import {linetypeToDash, makeFeatureStyle, resolveColor, resolveLinetype, styleCacheSize} from './lib/featureStyle';
import {extentOfCoords, mergeExtents, shortBranchName, toOlExtent} from './lib/modelProjection';

describe('bang mau ACI (kiem tay theo tai lieu AutoCAD)', () => {
  it('1-9 dung', () => {
    expect([
      aciToCss(1),
      aciToCss(2),
      aciToCss(3),
      aciToCss(4),
      aciToCss(5),
      aciToCss(6),
      aciToCss(7),
      aciToCss(8),
      aciToCss(9),
    ]).toEqual([
      '#FF0000',
      '#FFFF00',
      '#00FF00',
      '#00FFFF',
      '#0000FF',
      '#FF00FF',
      '#FFFFFF',
      '#808080',
      '#C0C0C0',
    ]);
  });

  it('250-255 la thang xam den-trang', () => {
    expect([
      aciToCss(250),
      aciToCss(251),
      aciToCss(252),
      aciToCss(253),
      aciToCss(254),
      aciToCss(255),
    ]).toEqual(['#000000', '#656565', '#666666', '#999999', '#CCCCCC', '#FFFFFF']);
  });

  it('ngoai 1-255 thi null', () => {
    expect(aciToCss(0)).toBeNull();
    expect(aciToCss(256)).toBeNull();
    expect(aciToCss(1.5)).toBeNull();
  });
});

describe('phan giai mau hien thi', () => {
  it('bylayer lay mau layer; aci:7 doi theo nen', () => {
    expect(resolveColor('bylayer', 'aci:1', {dark: false})).toBe('#FF0000');
    expect(resolveColor('aci:7', 'aci:1', {dark: true})).toBe('#FFFFFF');
    expect(resolveColor('aci:7', 'aci:1', {dark: false})).toBe(ACI7_ON_LIGHT);
    expect(resolveColor('rgb:10,20,30', 'aci:1')).toBe('#0A141E');
  });

  it('khong giai duoc thi mau du phong', () => {
    expect(resolveColor('hong', 'cung-hong')).toBe(FALLBACK_STROKE);
    expect(resolveColor('bylayer', 'bylayer')).toBe(FALLBACK_STROKE);
    expect(resolveColor('rgb:300,-1,x', 'aci:1')).toBe(FALLBACK_STROKE);
  });
});

describe('linetype', () => {
  it('bylayer lay cua layer; ten la thi lien', () => {
    expect(resolveLinetype('bylayer', 'DASHED')).toBe('dashed');
    expect(resolveLinetype('Continuous', 'dashed')).toBe('continuous');
    expect(linetypeToDash('continuous')).toBeUndefined();
    expect(linetypeToDash('dashed')).toEqual([8, 5]);
    expect(linetypeToDash('DASHDOT')).toEqual([12, 4, 3, 4]);
    expect(linetypeToDash('kieu-la-hoan-toan')).toBeUndefined();
  });
});

describe('style co cache', () => {
  it('cung tham so tra cung instance', () => {
    const a = makeFeatureStyle({stroke: '#FF0000', closed: true});
    const b = makeFeatureStyle({stroke: '#FF0000', closed: true});
    const c = makeFeatureStyle({stroke: '#FF0000', closed: true, selected: true});
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    expect(styleCacheSize()).toBeGreaterThanOrEqual(2);
  });
});

describe('phép chieu va khung bao', () => {
  it('ten nhanh rut gon', () => {
    expect(shortBranchName('refs/heads/main')).toBe('main');
    expect(shortBranchName('main')).toBe('main');
  });

  it('khung bao bo diem rac, rong thi null', () => {
    expect(extentOfCoords([])).toBeNull();
    expect(
      extentOfCoords([
        [7969.046491, 3215.535949],
        [7974.03183, 3216.204328],
      ]),
    ).toEqual({minX: 7969.046491, minY: 3215.535949, maxX: 7974.03183, maxY: 3216.204328});
    expect(extentOfCoords([[NaN, 1]])).toBeNull();
  });

  it('gop khung bao', () => {
    expect(mergeExtents(null, null)).toBeNull();
    expect(
      mergeExtents({minX: 0, minY: 0, maxX: 1, maxY: 1}, {minX: -1, minY: 2, maxX: 0.5, maxY: 3}),
    ).toEqual({minX: -1, minY: 0, maxX: 1, maxY: 3});
    expect(toOlExtent({minX: 0, minY: 1, maxX: 2, maxY: 3})).toEqual([0, 1, 2, 3]);
  });
});

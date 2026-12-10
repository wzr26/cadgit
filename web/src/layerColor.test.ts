import {describe, expect, it} from 'vitest';

import layers from './fixtures/many-layer-layers.json';
import {
  LAYER_COLOR_TOKENS,
  LAYER_FALLBACK_PALETTE,
  MIN_CONTRAST,
  contrastRatio,
  ensureContrast,
  layerDisplayColor,
  paletteIndex,
  tokenToCssVar,
  type CssVarReader,
} from './lib/layerColor';

// Giá trị Primer đọc từ @primer/primitives khi viết test, chỉ dùng để cố
// định nền; mã chạy đọc CSS var thật của theme.
const LIGHT: Record<string, string> = {
  '--fgColor-accent': '#0969da',
  '--fgColor-success': '#1a7f37',
  '--fgColor-attention': '#9a6700',
  '--fgColor-danger': '#d1242f',
  '--fgColor-done': '#8250df',
  '--fgColor-sponsors': '#bf3989',
  '--bgColor-default': '#ffffff',
};
const DARK: Record<string, string> = {
  ...LIGHT,
  '--bgColor-default': '#0d1117',
};
const lightVar: CssVarReader = name => LIGHT[name] ?? null;
const darkVar: CssVarReader = name => DARK[name] ?? null;

describe('mau layer (P6-13)', () => {
  it('token sang ten bien CSS dung quy uoc Primer', () => {
    expect(tokenToCssVar('accent.fg')).toBe('--fgColor-accent');
    expect(tokenToCssVar('sponsors.fg')).toBe('--fgColor-sponsors');
    expect(tokenToCssVar('canvas.default')).toBeNull();
    expect(LAYER_COLOR_TOKENS.length).toBe(6);
  });

  it('bang mau du phong co it nhat 12 mau', () => {
    expect(LAYER_FALLBACK_PALETTE.length).toBeGreaterThanOrEqual(12);
    expect(new Set(LAYER_FALLBACK_PALETTE).size).toBe(LAYER_FALLBACK_PALETTE.length);
  });

  it('ACI that (do) giu dung mau khi da du tuong phan', () => {
    expect(layerDisplayColor({key: 'a', props: {color: 'aci:1'}}, {getVar: lightVar})).toBe('#FF0000');
    expect(layerDisplayColor({key: 'a', props: {color: 'aci:1'}}, {getVar: darkVar})).toBe('#FF0000');
  });

  it('mau RGB that duoc dung, chi chinh do sang cho du tuong phan', () => {
    const light = layerDisplayColor({key: 'a', props: {color: 'rgb:0,255,0'}}, {getVar: lightVar});
    const dark = layerDisplayColor({key: 'a', props: {color: 'rgb:0,255,0'}}, {getVar: darkVar});
    expect(light).not.toBe('#00FF00');
    expect(contrastRatio(light, '#ffffff')).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrastRatio(dark, '#0d1117')).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(layerDisplayColor({key: 'a', props: {color: 'rgb:300,0,0'}}, {getVar: lightVar})).toMatch(
      /^#[0-9A-F]{6}$/,
    );
  });

  it('ACI 7 la den tren nen sang, trang tren nen toi (nhu AutoCAD)', () => {
    expect(layerDisplayColor({key: 'a', props: {color: 'aci:7'}}, {dark: false, getVar: lightVar})).toBe(
      '#000000',
    );
    expect(layerDisplayColor({key: 'a', props: {color: 'aci:7'}}, {dark: true, getVar: darkVar})).toBe(
      '#FFFFFF',
    );
    expect(contrastRatio('#000000', '#ffffff')).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrastRatio('#FFFFFF', '#0d1117')).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  it('layer khong mau: gan theo khoa on dinh, khac nhau giua cac khoa', () => {
    const a1 = layerDisplayColor({key: 'LOP-A', props: {}}, {getVar: lightVar});
    const a2 = layerDisplayColor({key: 'LOP-A', props: {}}, {getVar: lightVar});
    const b = layerDisplayColor({key: 'LOP-B', props: {}}, {getVar: lightVar});
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b);
    expect(paletteIndex('x', 16)).toBe(paletteIndex('x', 16));
    expect(paletteIndex('x', 0)).toBe(0);
  });

  it('70 layer cua fixture khong qua 1/3 so layer trung mot mau (ca sang va toi)', () => {
    expect(layers.length).toBe(70);
    for (const [getVar, dark] of [
      [lightVar, false],
      [darkVar, true],
    ] as const) {
      const colors = layers.map(layer =>
        layerDisplayColor({key: layer.key, props: {color: layer.color}}, {dark, getVar}),
      );
      const counts = new Map<string, number>();
      for (const color of colors) counts.set(color, (counts.get(color) ?? 0) + 1);
      const largest = Math.max(...counts.values());
      expect(largest / colors.length).toBeLessThanOrEqual(1 / 3);
    }
  });

  it('moi mau hien thi deu du tuong phan voi nen dang dung', () => {
    for (const [getVar, background, dark] of [
      [lightVar, '#ffffff', false],
      [darkVar, '#0d1117', true],
    ] as const) {
      for (const layer of layers) {
        const color = layerDisplayColor(
          {key: layer.key, props: {color: layer.color}},
          {dark, getVar},
        );
        expect(contrastRatio(color, background)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      }
    }
  });

  it('ensureContrast khong doi mau da dat va tu chinh mau qua nhat', () => {
    expect(ensureContrast('#FF0000', '#ffffff')).toBe('#FF0000');
    const fixed = ensureContrast('#FFFF00', '#ffffff');
    expect(fixed).not.toBe('#FFFF00');
    expect(contrastRatio(fixed, '#ffffff')).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(ensureContrast('khong-phai-mau', '#ffffff')).toBe('khong-phai-mau');
  });
});

import { describe, expect, it } from 'vitest';

import { CoreError, blobToEntity, entityToBlob } from '../src/index.js';

/** Props mặc định của entity (`spec/format.md` §4.3). */
const PROPS = { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' } as const;

describe('5 blob chuan (spec/format.md §9.2)', () => {
  it('E1 - Line', () => {
    const { body, hash } = entityToBlob({
      type: 'Line',
      geom: { start: [1, 2, 0], end: [5, 2, 0] },
      props: PROPS,
    });
    expect(body).toBe(
      '{"geom":{"end":[5000000,2000000,0],"start":[1000000,2000000,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1}',
    );
    expect(hash).toBe('ba9bad7c8185c565e8d7fc05b7125d949d4b6f156ee0136c2cdb04aff9445d51');
  });

  it('E2 - Circle', () => {
    const { body, hash } = entityToBlob({
      type: 'Circle',
      geom: { center: [10.5, -3.25, 0], radius: 2.5 },
      props: { color: 'aci:3', linetype: 'continuous', lineweight: 'lw:25' },
    });
    expect(body).toBe(
      '{"geom":{"center":[10500000,-3250000,0],"radius":2500000},"props":{"color":"aci:3","linetype":"continuous","lineweight":"lw:25"},"type":"Circle","v":1}',
    );
    expect(hash).toBe('e98b6b3199250758aefccd5103832037fe60d51bc8c0f9f4e584991569ac611b');
  });

  it('E3 - Arc', () => {
    const { body, hash } = entityToBlob({
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: Math.PI / 2 },
      props: PROPS,
    });
    expect(body).toBe(
      '{"geom":{"center":[0,0,0],"endAngle":1570796327,"radius":1000000,"startAngle":0},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Arc","v":1}',
    );
    expect(hash).toBe('128a59f94e8d14c46688cae21174d7688ed37a58cbcecaddcfe1efecc5514b66');
  });

  it('E4 - LWPolyline', () => {
    const { body, hash } = entityToBlob({
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, 0, 0, 0],
          [10, 0, 0.414213562, 0, 0],
          [10, 10, 0, 0, 0],
        ],
        closed: true,
      },
      props: { color: 'rgb:255,128,0', linetype: 'bylayer', lineweight: 'bylayer' },
    });
    expect(body).toBe(
      '{"geom":{"closed":true,"vertices":[[0,0,0,0,0],[10000000,0,414213562,0,0],[10000000,10000000,0,0,0]]},"props":{"color":"rgb:255,128,0","linetype":"bylayer","lineweight":"bylayer"},"type":"LWPolyline","v":1}',
    );
    expect(hash).toBe('360234e1ba8ae4ee9bd8ad0987bb5a3ac3ba3bac34d55e1d955b8eda96ac7f9f');
  });

  it('E5 - Text, NFC', () => {
    const { body, hash } = entityToBlob({
      type: 'Text',
      geom: { position: [100, 200, 0], height: 2.5, rotation: 0, contents: 'Nh\u00E0 A', style: 'Standard' },
      props: PROPS,
    });
    expect(body).toBe(
      '{"geom":{"contents":"Nh\u00E0 A","height":2500000,"position":[100000000,200000000,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
    );
    expect(hash).toBe('57b1b876845efe6f3289f8d7f4297932a1a218987de9aa6b248e917ed227fb72');
  });

  it('dang phan ra va dang to hop cho cung mot than blob', () => {
    const composed = entityToBlob({
      type: 'Text',
      geom: { position: [100, 200, 0], height: 2.5, rotation: 0, contents: 'Nh\u00E0 A', style: 'Standard' },
      props: PROPS,
    });
    const decomposed = entityToBlob({
      type: 'Text',
      geom: { position: [100, 200, 0], height: 2.5, rotation: 0, contents: 'Nha\u0300 A', style: 'Standard' },
      props: PROPS,
    });
    expect(decomposed.body).toBe(composed.body);
    expect(decomposed.hash).toBe(composed.hash);
  });
});

describe('bo truong mac dinh (spec/format.md §2.6, §6)', () => {
  it('closed false bi bo', () => {
    const { body } = entityToBlob({
      type: 'LWPolyline',
      geom: { vertices: [[0, 0, 0, 0, 0]], closed: false },
      props: PROPS,
    });
    expect(body).not.toContain('closed');
  });

  it('closed true duoc ghi', () => {
    const { body } = entityToBlob({
      type: 'LWPolyline',
      geom: { vertices: [[0, 0, 0, 0, 0]], closed: true },
      props: PROPS,
    });
    expect(body).toContain('"closed":true');
  });

  it('elevation 0 bi bo, elevation khac 0 duoc ghi', () => {
    const zero = entityToBlob({
      type: 'Polyline2d',
      geom: { vertices: [[0, 0, 0]], elevation: 0 },
      props: PROPS,
    });
    expect(zero.body).not.toContain('elevation');

    const other = entityToBlob({
      type: 'Polyline2d',
      geom: { vertices: [[0, 0, 0]], elevation: 1.5 },
      props: PROPS,
    });
    expect(other.body).toContain('"elevation":1500000');
  });

  it('normal mac dinh bi bo, normal khac mac dinh duoc ghi', () => {
    const standard = entityToBlob({
      type: 'Circle',
      geom: { center: [0, 0, 0], radius: 1, normal: [0, 0, 1] },
      props: PROPS,
    });
    expect(standard.body).not.toContain('normal');

    const tilted = entityToBlob({
      type: 'Circle',
      geom: { center: [0, 0, 0], radius: 1, normal: [0, 0, 0.5] },
      props: PROPS,
    });
    expect(tilted.body).toContain('"normal":[0,0,500000000]');
  });

  it('widthFactor, oblique, hAlign, vAlign mac dinh bi bo', () => {
    const { body } = entityToBlob({
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        widthFactor: 1,
        oblique: 0,
        hAlign: 0,
        vAlign: 0,
        alignPoint: [1, 2, 3],
      },
      props: PROPS,
    });
    expect(body).not.toContain('widthFactor');
    expect(body).not.toContain('oblique');
    expect(body).not.toContain('hAlign');
    expect(body).not.toContain('vAlign');
    expect(body).not.toContain('alignPoint');
  });

  it('alignPoint chi ghi khi hAlign hoac vAlign khac 0', () => {
    const { body } = entityToBlob({
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        hAlign: 2,
        alignPoint: [1, 2, 3],
      },
      props: PROPS,
    });
    expect(body).toContain('"hAlign":2');
    expect(body).toContain('"alignPoint":[1000000,2000000,3000000]');
  });

  it('can trai thi alignPoint thua bi bo (quy tac 3, PM 22/10/2026)', () => {
    const { body } = entityToBlob({
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        hAlign: 0,
        vAlign: 0,
        alignPoint: [1, 2, 3],
      },
      props: PROPS,
    });
    expect(body).not.toContain('alignPoint');
    expect(body).not.toContain('hAlign');
    expect(body).not.toContain('vAlign');
  });

  it('vAlign khac 0 cung can alignPoint', () => {
    const { body } = entityToBlob({
      type: 'Text',
      geom: {
        position: [0, 0, 0],
        height: 1,
        rotation: 0,
        contents: 'x',
        style: 'standard',
        vAlign: 3,
        alignPoint: [1, 2, 3],
      },
      props: PROPS,
    });
    expect(body).toContain('"vAlign":3');
    expect(body).toContain('"alignPoint":[1000000,2000000,3000000]');
  });

  it('mirrorX, mirrorY chi ghi khi true', () => {
    const off = entityToBlob({
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', mirrorX: false, mirrorY: false },
      props: PROPS,
    });
    expect(off.body).not.toContain('mirror');

    const on = entityToBlob({
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', mirrorX: true, mirrorY: true },
      props: PROPS,
    });
    expect(on.body).toContain('"mirrorX":true');
    expect(on.body).toContain('"mirrorY":true');
  });

  it('width va attachment mac dinh cua MText bi bo', () => {
    const { body } = entityToBlob({
      type: 'MText',
      geom: { location: [0, 0, 0], width: 0, height: 1, rotation: 0, contents: 'x', style: 'standard', attachment: 1 },
      props: PROPS,
    });
    expect(body).not.toContain('width');
    expect(body).not.toContain('attachment');
  });

  it('props luon duoc ghi ke ca khi gia tri la bylayer', () => {
    const { body } = entityToBlob({
      type: 'Point',
      geom: { position: [0, 0, 0] },
      props: PROPS,
    });
    expect(body).toContain('"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"}');
  });

  it('linetype duoc gap chu khi ghi blob', () => {
    const { body } = entityToBlob({
      type: 'Point',
      geom: { position: [0, 0, 0] },
      props: { color: 'bylayer', linetype: 'Continuous', lineweight: 'bylayer' },
    });
    expect(body).toContain('"linetype":"continuous"');
  });
});

describe('blobToEntity (spec/format.md §6, §10)', () => {
  it('chia lai cho 1e6 va 1e9', () => {
    const entity = blobToEntity(
      '{"geom":{"center":[10500000,-3250000,0],"radius":2500000},"props":{"color":"aci:3","linetype":"continuous","lineweight":"lw:25"},"type":"Circle","v":1}',
    );
    expect(entity.type).toBe('Circle');
    expect(entity.geom).toEqual({ center: [10.5, -3.25, 0], radius: 2.5 });
    expect(entity.props).toEqual({ color: 'aci:3', linetype: 'continuous', lineweight: 'lw:25' });
  });

  it('vong kin: blob -> entity -> blob cho cung than', () => {
    const bodies = [
      '{"geom":{"end":[5000000,2000000,0],"start":[1000000,2000000,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1}',
      '{"geom":{"center":[10500000,-3250000,0],"radius":2500000},"props":{"color":"aci:3","linetype":"continuous","lineweight":"lw:25"},"type":"Circle","v":1}',
      '{"geom":{"center":[0,0,0],"endAngle":1570796327,"radius":1000000,"startAngle":0},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Arc","v":1}',
      '{"geom":{"closed":true,"vertices":[[0,0,0,0,0],[10000000,0,414213562,0,0],[10000000,10000000,0,0,0]]},"props":{"color":"rgb:255,128,0","linetype":"bylayer","lineweight":"bylayer"},"type":"LWPolyline","v":1}',
      '{"geom":{"contents":"Nh\u00E0 A","height":2500000,"position":[100000000,200000000,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
      '{"geom":{"alignPoint":[1000000,2000000,3000000],"contents":"x","hAlign":1,"height":1000000,"position":[0,0,0],"rotation":0,"style":"standard"},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
      '{"geom":{"alignPoint":[1000000,2000000,3000000],"contents":"x","height":1000000,"position":[0,0,0],"rotation":0,"style":"standard","vAlign":3},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Text","v":1}',
    ];
    for (const body of bodies) {
      const again = entityToBlob(blobToEntity(body));
      expect(again.body).toBe(body);
    }
  });

  it('tu choi than khong chuan hoa', () => {
    try {
      blobToEntity('{"geom":{"end":[5000000,2000000,0],"start":[1000000,2000000,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Line","v":1 }');
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('not_canonical');
    }
  });

  it('tu choi blob sai schema', () => {
    try {
      blobToEntity('{"geom":{"end":[5000000,2000000,0],"start":[1000000,2000000,0]},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Hatch","v":1}');
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
    }
  });
});

describe('ellipse day du bang tham so (spec/format.md §6)', () => {
  const ELLIPSE_BASE = {
    center: [0, 0, 0] as [number, number, number],
    majorAxis: [1, 0, 0] as [number, number, number],
    radiusRatio: 0.5,
  };
  const CLOSED_BODY =
    '{"geom":{"center":[0,0,0],"closed":true,"majorAxis":[1000000,0,0],"radiusRatio":500000000},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Ellipse","v":1}';
  const CLOSED_HASH = 'db876a8680b121736ad19b5dd7a9b3b030f9eff78d31bf1b7a8bcaecf82bdd23';

  it('0…2π thanh closed:true', () => {
    const { body, hash } = entityToBlob({
      type: 'Ellipse',
      geom: { ...ELLIPSE_BASE, startParam: 0, endParam: 2 * Math.PI },
      props: PROPS,
    });
    expect(body).toBe(CLOSED_BODY);
    expect(hash).toBe(CLOSED_HASH);
  });

  it('1…1+2π thanh closed:true', () => {
    const { body, hash } = entityToBlob({
      type: 'Ellipse',
      geom: { ...ELLIPSE_BASE, startParam: 1, endParam: 1 + 2 * Math.PI },
      props: PROPS,
    });
    expect(body).toBe(CLOSED_BODY);
    expect(hash).toBe(CLOSED_HASH);
  });

  it('−π…π thanh closed:true', () => {
    const { body, hash } = entityToBlob({
      type: 'Ellipse',
      geom: { ...ELLIPSE_BASE, startParam: -Math.PI, endParam: Math.PI },
      props: PROPS,
    });
    expect(body).toBe(CLOSED_BODY);
    expect(hash).toBe(CLOSED_HASH);
  });

  it('0…2π+5e-10 van closed:true', () => {
    const { body, hash } = entityToBlob({
      type: 'Ellipse',
      geom: { ...ELLIPSE_BASE, startParam: 0, endParam: 2 * Math.PI + 5e-10 },
      props: PROPS,
    });
    expect(body).toBe(CLOSED_BODY);
    expect(hash).toBe(CLOSED_HASH);
  });

  it('0…2π+1e-6 khong closed, ghi tham so', () => {
    const { body, hash } = entityToBlob({
      type: 'Ellipse',
      geom: { ...ELLIPSE_BASE, startParam: 0, endParam: 2 * Math.PI + 1e-6 },
      props: PROPS,
    });
    expect(body).toBe(
      '{"geom":{"center":[0,0,0],"endParam":1000,"majorAxis":[1000000,0,0],"radiusRatio":500000000,"startParam":0},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Ellipse","v":1}',
    );
    expect(hash).toBe('f20fa32fd7d50c508add514b3bacfb143eab1d90188efcd7578bdeb877e6d19c');
  });

  it('cung thuong 0…1.5 ghi tham so', () => {
    const { body, hash } = entityToBlob({
      type: 'Ellipse',
      geom: { ...ELLIPSE_BASE, startParam: 0, endParam: 1.5 },
      props: PROPS,
    });
    expect(body).toBe(
      '{"geom":{"center":[0,0,0],"endParam":1500000000,"majorAxis":[1000000,0,0],"radiusRatio":500000000,"startParam":0},"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"},"type":"Ellipse","v":1}',
    );
    expect(hash).toBe('9dac91a779deb9c4900fd12b9879240cb57f63474b3626bd1f54ad4d575d39bb');
  });
});

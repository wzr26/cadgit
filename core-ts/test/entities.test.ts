import { describe, expect, it } from 'vitest';

import {
  CoreError,
  MAX_CONTENTS_LENGTH,
  MAX_VERTICES,
  assertEntityLimits,
  blobToEntity,
  entityToBlob,
  wtEntitySchema,
} from '../src/index.js';

const PROPS = { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' } as const;

/** Một entity hop le cho tung kieu. */
const VALID: ReadonlyArray<readonly [string, unknown]> = [
  ['Line', { type: 'Line', geom: { start: [0, 0, 0], end: [1, 1, 0] }, props: PROPS }],
  ['Point', { type: 'Point', geom: { position: [0, 0, 0] }, props: PROPS }],
  ['Circle', { type: 'Circle', geom: { center: [0, 0, 0], radius: 1 }, props: PROPS }],
  [
    'Arc',
    { type: 'Arc', geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: 1 }, props: PROPS },
  ],
  [
    'Ellipse',
    {
      type: 'Ellipse',
      geom: { center: [0, 0, 0], majorAxis: [2, 0, 0], radiusRatio: 0.5, closed: true },
      props: PROPS,
    },
  ],
  [
    'Ellipse',
    {
      type: 'Ellipse',
      geom: {
        center: [0, 0, 0],
        majorAxis: [2, 0, 0],
        radiusRatio: 0.5,
        startParam: 0,
        endParam: 1,
      },
      props: PROPS,
    },
  ],
  [
    'LWPolyline',
    { type: 'LWPolyline', geom: { vertices: [[0, 0, 0, 0, 0]], closed: false }, props: PROPS },
  ],
  [
    'Polyline2d',
    { type: 'Polyline2d', geom: { vertices: [[0, 0, 0]], closed: false }, props: PROPS },
  ],
  ['Polyline3d', { type: 'Polyline3d', geom: { vertices: [[0, 0, 0]], closed: false }, props: PROPS }],
  [
    'Text',
    {
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard' },
      props: PROPS,
    },
  ],
  [
    'MText',
    {
      type: 'MText',
      geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard' },
      props: PROPS,
    },
  ],
];

describe('schema entity (spec/format.md §6)', () => {
  for (const [name, entity] of VALID) {
    it(`nhan ${name}`, () => {
      const parsed = wtEntitySchema.safeParse(entity);
      expect(parsed.success).toBe(true);
      expect(() => entityToBlob(entity as never)).not.toThrow();
    });
  }

  it('tu choi kieu khong ho tro', () => {
    const parsed = wtEntitySchema.safeParse({ type: 'Hatch', geom: {}, props: PROPS });
    expect(parsed.success).toBe(false);
  });

  it('tu choi thieu truong bat buoc', () => {
    expect(wtEntitySchema.safeParse({ type: 'Line', geom: { start: [0, 0, 0] }, props: PROPS }).success).toBe(
      false,
    );
    expect(
      wtEntitySchema.safeParse({
        type: 'Text',
        geom: { position: [0, 0, 0], rotation: 0, contents: 'x', style: 'standard' },
        props: PROPS,
      }).success,
    ).toBe(false);
  });

  it('tu choi sai kieu du lieu', () => {
    expect(
      wtEntitySchema.safeParse({
        type: 'Text',
        geom: { position: [0, 0, 0], height: 'x', rotation: 0, contents: 'x', style: 'standard' },
        props: PROPS,
      }).success,
    ).toBe(false);
  });

  it('props sai thi bi tu choi', () => {
    expect(
      wtEntitySchema.safeParse({
        type: 'Point',
        geom: { position: [0, 0, 0] },
        props: { color: 'xanh', linetype: 'bylayer', lineweight: 'bylayer' },
      }).success,
    ).toBe(false);
    expect(
      wtEntitySchema.safeParse({
        type: 'Point',
        geom: { position: [0, 0, 0] },
        props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'lw:212' },
      }).success,
    ).toBe(false);
  });

  it('props thieu thi lay mac dinh', () => {
    const parsed = wtEntitySchema.parse({ type: 'Point', geom: { position: [0, 0, 0] }, props: {} });
    expect(parsed.props).toEqual({ color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' });
  });

  it('layer va handle trong working tree khong vao blob', () => {
    const { body } = entityToBlob({
      type: 'Point',
      geom: { position: [0, 0, 0] },
      props: PROPS,
      layer: 'NHA',
      handle: '1A',
    } as never);
    expect(body).not.toContain('"layer"');
    expect(body).not.toContain('"handle"');
  });
});

describe('gioi han kich thuoc (spec/format.md §6)', () => {
  it('contents qua 100000 ky tu bi tu choi', () => {
    const contents = 'a'.repeat(MAX_CONTENTS_LENGTH + 1);
    try {
      entityToBlob({
        type: 'Text',
        geom: { position: [0, 0, 0], height: 1, rotation: 0, contents, style: 'standard' },
        props: PROPS,
      });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('entity_too_large');
    }
  });

  it('so dinh qua 100000 bi tu choi', () => {
    const vertices: Array<[number, number, number, number, number]> = Array.from(
      { length: MAX_VERTICES + 1 },
      () => [0, 0, 0, 0, 0],
    );
    try {
      entityToBlob({ type: 'LWPolyline', geom: { vertices }, props: PROPS });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('entity_too_large');
    }
  });

  it('assertEntityLimits nem loi khi vuot gioi han', () => {
    const entity = wtEntitySchema.parse({
      type: 'Text',
      geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'a'.repeat(10), style: 'standard' },
      props: PROPS,
    });
    expect(() => assertEntityLimits(entity)).not.toThrow();
  });
});

describe('alignPoint cua Text (spec/format.md §6, lam ro 22/10/2026)', () => {
  const BODY_PROPS = '"props":{"color":"bylayer","linetype":"bylayer","lineweight":"bylayer"}';

  it('blob co hAlign nhung khong co alignPoint thi bi tu choi', () => {
    const body = `{"geom":{"contents":"x","hAlign":1,"height":1000000,"position":[0,0,0],"rotation":0,"style":"standard"},${BODY_PROPS},"type":"Text","v":1}`;
    try {
      blobToEntity(body);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
      expect((error as CoreError).details.reason).toBe('bad_schema');
    }
  });

  it('blob co alignPoint nhung khong co hAlign/vAlign thi bi tu choi', () => {
    const body = `{"geom":{"alignPoint":[0,0,0],"contents":"x","height":1000000,"position":[0,0,0],"rotation":0,"style":"standard"},${BODY_PROPS},"type":"Text","v":1}`;
    try {
      blobToEntity(body);
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
      expect((error as CoreError).details.reason).toBe('bad_schema');
    }
  });

  it('working tree co vAlign nhung khong co alignPoint thi bi tu choi', () => {
    try {
      entityToBlob({
        type: 'Text',
        geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', vAlign: 3 },
        props: PROPS,
      });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
    }
  });

  it('working tree co hAlign nhung khong co alignPoint thi bi tu choi', () => {
    try {
      entityToBlob({
        type: 'Text',
        geom: { position: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', hAlign: 1 },
        props: PROPS,
      });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
    }
  });

  it('can le khac trai thi phai co alignPoint', () => {
    expect(() =>
      entityToBlob({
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
      }),
    ).not.toThrow();
  });
});

describe('mien gia tri (spec/format.md §6)', () => {
  it('ban kinh phai lon hon 0', () => {
    try {
      entityToBlob({ type: 'Circle', geom: { center: [0, 0, 0], radius: 0 }, props: PROPS });
      expect.unreachable('phai nem loi');
    } catch (error) {
      expect((error as CoreError).code).toBe('bad_object');
    }
  });

  it('ti le ellipse trong (0, 1e9]', () => {
    expect(() =>
      entityToBlob({
        type: 'Ellipse',
        geom: { center: [0, 0, 0], majorAxis: [1, 0, 0], radiusRatio: 0, closed: true },
        props: PROPS,
      }),
    ).toThrow(CoreError);
    expect(() =>
      entityToBlob({
        type: 'Ellipse',
        geom: { center: [0, 0, 0], majorAxis: [1, 0, 0], radiusRatio: 1.000000001, closed: true },
        props: PROPS,
      }),
    ).toThrow(CoreError);
  });

  it('attachment cua MText tu 1 den 9', () => {
    expect(() =>
      entityToBlob({
        type: 'MText',
        geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', attachment: 0 },
        props: PROPS,
      }),
    ).toThrow(CoreError);
    expect(() =>
      entityToBlob({
        type: 'MText',
        geom: { location: [0, 0, 0], height: 1, rotation: 0, contents: 'x', style: 'standard', attachment: 10 },
        props: PROPS,
      }),
    ).toThrow(CoreError);
  });

  it('NaN va Infinity ra loi number_out_of_range', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      try {
        entityToBlob({ type: 'Circle', geom: { center: [0, 0, 0], radius: bad }, props: PROPS });
        expect.unreachable('phai nem loi');
      } catch (error) {
        expect((error as CoreError).code).toBe('number_out_of_range');
      }
    }
  });
});

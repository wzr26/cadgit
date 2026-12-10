import { describe, expect, it } from 'vitest';

import {
  blobToFeature,
  canonicalize,
  entityToBlob,
  featureToWkt,
  type Feature,
  type Position,
} from '../src/index.js';

const PROPS = { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' } as const;

/** Tao blob (canonical) tu mot entity working tree. */
function bodyOf(entity: unknown): string {
  return entityToBlob(entity as never).body;
}

function featureOf(entity: unknown, oid = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f', layer = 'NHA'): Feature | null {
  return blobToFeature(oid, layer, bodyOf(entity));
}

function ringOf(feature: Feature): Position[] {
  const geometry = feature.geometry;
  if (geometry.type !== 'Polygon') throw new Error('khong phai Polygon');
  return [...(geometry.coordinates[0] ?? [])];
}

function coords(feature: Feature): Position[] {
  const geometry = feature.geometry;
  if (geometry.type === 'Point') return [geometry.coordinates];
  if (geometry.type === 'LineString') return [...geometry.coordinates];
  return [...(geometry.coordinates[0] ?? [])];
}

describe('blobToFeature - Line va Point', () => {
  it('Line ra LineString hai diem', () => {
    const feature = featureOf({
      type: 'Line',
      geom: { start: [1, 2, 0], end: [5, 2, 0] },
      props: PROPS,
    });
    expect(feature?.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [1, 2],
        [5, 2],
      ],
    });
    expect(feature?.properties.type).toBe('Line');
    expect(feature?.properties.oid).toBe('3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f');
    expect(feature?.properties.layer).toBe('NHA');
  });

  it('Point ra Point', () => {
    const feature = featureOf({
      type: 'Point',
      geom: { position: [1.5, -2.25, 0] },
      props: PROPS,
    });
    expect(feature?.geometry).toEqual({ type: 'Point', coordinates: [1.5, -2.25] });
  });
});

describe('blobToFeature - Circle (72 doan)', () => {
  const feature = featureOf({
    type: 'Circle',
    geom: { center: [0, 0, 0], radius: 1 },
    props: PROPS,
  });

  it('ra Polygon co 73 diem', () => {
    expect(feature?.geometry.type).toBe('Polygon');
    const ring = ringOf(feature!);
    expect(ring).toHaveLength(73);
  });

  it('diem 0 tai goc 0', () => {
    const ring = ringOf(feature!);
    expect(ring[0]?.[0]).toBeCloseTo(1, 6);
    expect(ring[0]?.[1]).toBeCloseTo(0, 6);
  });

  it('diem 18 tai goc 90 do', () => {
    const ring = ringOf(feature!);
    expect(ring[18]?.[0]).toBeCloseTo(0, 6);
    expect(ring[18]?.[1]).toBeCloseTo(1, 6);
  });

  it('diem cuoi lap lai diem dau (vong khep kin)', () => {
    const ring = ringOf(feature!);
    expect(ring[72]?.[0]).toBeCloseTo(1, 6);
    expect(ring[72]?.[1]).toBeCloseTo(0, 6);
  });

  it('nguoc chieu kim dong ho: diem 9 co y duong', () => {
    const ring = ringOf(feature!);
    expect(ring[9]?.[1]).toBeGreaterThan(0);
  });

  it('co closed: true', () => {
    expect(feature?.properties.closed).toBe(true);
  });
});

describe('blobToFeature - Arc', () => {
  it('cung 90 do: LineString tu (1,0) den (0,1)', () => {
    const feature = featureOf({
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: Math.PI / 2 },
      props: PROPS,
    });
    expect(feature?.geometry.type).toBe('LineString');
    const points = coords(feature!);
    // sweep = 1.570796327 rad (gia tri da luong tu trong blob), n = ceil(1.570796327 / (pi/36)) = 19
    // (do lam tron cua pi) -> 20 diem.
    expect(points).toHaveLength(20);
    expect(points[0]?.[0]).toBeCloseTo(1, 6);
    expect(points[0]?.[1]).toBeCloseTo(0, 6);
    expect(points[19]?.[0]).toBeCloseTo(0, 6);
    expect(points[19]?.[1]).toBeCloseTo(1, 6);
  });

  it('cung 360 do: sweep = 2pi', () => {
    const feature = featureOf({
      type: 'Arc',
      geom: { center: [0, 0, 0], radius: 1, startAngle: 0, endAngle: 0 },
      props: PROPS,
    });
    const points = coords(feature!);
    expect(points).toHaveLength(73);
  });
});

describe('blobToFeature - Ellipse', () => {
  it('ellipse day du ra Polygon 72 doan', () => {
    const feature = featureOf({
      type: 'Ellipse',
      geom: { center: [0, 0, 0], majorAxis: [2, 0, 0], radiusRatio: 0.5, closed: true },
      props: PROPS,
    });
    expect(feature?.geometry.type).toBe('Polygon');
    const ring = ringOf(feature!);
    expect(ring).toHaveLength(73);
    // P(0) = C + M = (2, 0); P(pi/2) = C + N = (0, 1) vi N = 0.5 * rot90(M).
    expect(ring[0]?.[0]).toBeCloseTo(2, 6);
    expect(ring[0]?.[1]).toBeCloseTo(0, 6);
    expect(ring[18]?.[0]).toBeCloseTo(0, 6);
    expect(ring[18]?.[1]).toBeCloseTo(1, 6);
  });

  it('ellipse cung ra LineString', () => {
    const feature = featureOf({
      type: 'Ellipse',
      geom: {
        center: [0, 0, 0],
        majorAxis: [2, 0, 0],
        radiusRatio: 0.5,
        startParam: 0,
        endParam: Math.PI / 2,
      },
      props: PROPS,
    });
    expect(feature?.geometry.type).toBe('LineString');
    const points = coords(feature!);
    expect(points[0]?.[0]).toBeCloseTo(2, 6);
    expect(points[points.length - 1]?.[0]).toBeCloseTo(0, 6);
    expect(points[points.length - 1]?.[1]).toBeCloseTo(1, 6);
  });
});

describe('blobToFeature - polyline co bulge', () => {
  it('bulge = 1 la nua vong tron: diem giua cung o (1, -1)', () => {
    // Bulge duong = 1 nghia la cung CCW (theo quy uoc DXF): tu (0,0) den (2,0)
    // theo chi kim dong ho thi diem giua nam o (1, -1).
    const feature = featureOf({
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, 1, 0, 0],
          [2, 0, 0, 0, 0],
        ],
      },
      props: PROPS,
    });
    expect(feature?.geometry.type).toBe('LineString');
    const points = coords(feature!);
    // |theta| = 4 * atan(1) = 180 do, n = 36 doan -> 36 diem + diem dau.
    expect(points).toHaveLength(37);
    const middle = points[18];
    expect(middle?.[0]).toBeCloseTo(1, 6);
    expect(middle?.[1]).toBeCloseTo(-1, 6);
  });

  it('polyline hở ra LineString', () => {
    const feature = featureOf({
      type: 'LWPolyline',
      geom: { vertices: [[0, 0, 0, 0, 0], [1, 1, 0, 0, 0]] },
      props: PROPS,
    });
    expect(feature?.geometry.type).toBe('LineString');
    expect(coords(feature!).length).toBe(2);
  });

  it('polyline khep kin ra Polygon', () => {
    const feature = featureOf({
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, 0, 0, 0],
          [2, 0, 0, 0, 0],
          [2, 2, 0, 0, 0],
        ],
        closed: true,
      },
      props: PROPS,
    });
    expect(feature?.geometry.type).toBe('Polygon');
    const ring = ringOf(feature!);
    // 3 dinh + diem dau lap lai (doan dong tu dinh cuoi ve dinh dau).
    expect(ring).toHaveLength(4);
    expect(ring[0]).toEqual([0, 0]);
    expect(ring[3]).toEqual([0, 0]);
    expect(feature?.properties.closed).toBe(true);
  });

  it('Polyline2d cung dung quy tac bulge', () => {
    const feature = featureOf({
      type: 'Polyline2d',
      geom: { vertices: [[0, 0, 1], [2, 0, 0]] },
      props: PROPS,
    });
    const points = coords(feature!);
    const middle = points[18];
    expect(middle?.[0]).toBeCloseTo(1, 6);
    expect(middle?.[1]).toBeCloseTo(-1, 6);
  });

  it('Polyline3d khong co bulge', () => {
    const feature = featureOf({
      type: 'Polyline3d',
      geom: { vertices: [[0, 0, 0], [1, 2, 3]] },
      props: PROPS,
    });
    expect(feature?.geometry).toEqual({
      type: 'LineString',
      coordinates: [
        [0, 0],
        [1, 2],
      ],
    });
  });
});

describe('blobToFeature - chu', () => {
  it('Text ra Point va co properties.text', () => {
    const feature = featureOf({
      type: 'Text',
      geom: { position: [1, 2, 0], height: 2.5, rotation: 0, contents: 'Nha A', style: 'Standard' },
      props: PROPS,
    });
    expect(feature?.geometry).toEqual({ type: 'Point', coordinates: [1, 2] });
    expect(feature?.properties.text).toBe('Nha A');
  });

  it('MText ra Point va co properties.text', () => {
    const feature = featureOf({
      type: 'MText',
      geom: { location: [3, 4, 0], height: 1, rotation: 0, contents: 'Dong 1', style: 'Standard' },
      props: PROPS,
    });
    expect(feature?.geometry).toEqual({ type: 'Point', coordinates: [3, 4] });
    expect(feature?.properties.text).toBe('Dong 1');
  });
});

describe('blobToFeature - normal khac mac dinh', () => {
  it('danh dau approx: true', () => {
    const feature = featureOf({
      type: 'Circle',
      geom: { center: [0, 0, 0], radius: 1, normal: [0, 0, 0.5] },
      props: PROPS,
    });
    expect(feature?.properties.approx).toBe(true);
  });

  it('normal mac dinh thi khong danh dau approx', () => {
    const feature = featureOf({
      type: 'Circle',
      geom: { center: [0, 0, 0], radius: 1, normal: [0, 0, 1] },
      props: PROPS,
    });
    expect(feature?.properties.approx).toBeUndefined();
  });
});

describe('blobToFeature - kieu la', () => {
  it('tra null, khong nem loi', () => {
    const body = canonicalize({
      geom: {},
      props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
      type: 'Hatch',
      v: 1,
    });
    expect(blobToFeature('x', 'NHA', body)).toBeNull();
  });
});

describe('featureToWkt', () => {
  it('POINT', () => {
    const feature = featureOf({
      type: 'Point',
      geom: { position: [1.5, -2.25, 0] },
      props: PROPS,
    });
    expect(featureToWkt(feature!)).toBe('POINT(1.5 -2.25)');
  });

  it('LINESTRING', () => {
    const feature = featureOf({
      type: 'Line',
      geom: { start: [0, 0, 0], end: [1, 2, 0] },
      props: PROPS,
    });
    expect(featureToWkt(feature!)).toBe('LINESTRING(0 0, 1 2)');
  });

  it('POLYGON', () => {
    const feature = featureOf({
      type: 'LWPolyline',
      geom: {
        vertices: [
          [0, 0, 0, 0, 0],
          [2, 0, 0, 0, 0],
          [2, 2, 0, 0, 0],
        ],
        closed: true,
      },
      props: PROPS,
    });
    expect(featureToWkt(feature!)).toBe('POLYGON((0 0, 2 0, 2 2, 0 0))');
  });

  it('bo so 0 thua va khong in -0', () => {
    const feature = featureOf({
      type: 'Line',
      geom: { start: [1, 0, 0], end: [-0.0000001, 2, 0] },
      props: PROPS,
    });
    const wkt = featureToWkt(feature!);
    expect(wkt).toBe('LINESTRING(1 0, 0 2)');
    expect(wkt).not.toContain('-0');
    expect(wkt).not.toContain('.0');
  });
});

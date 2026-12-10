import {describe, expect, it} from 'vitest';

import type {DisplayFeature, LayerSummary} from './api/client';
import {
  OBJECT_PAGE_SIZE,
  buildObjectRows,
  groupObjectRows,
  searchObjects,
} from './lib/objectList';

function feature(oid: string, layer: string, type = 'Line', extra: Record<string, unknown> = {}): DisplayFeature {
  return {
    type: 'Feature',
    geometry: {type: 'LineString', coordinates: [[0, 0], [10, 5]]},
    properties: {oid, layer, type, ...extra},
  };
}

function layer(key: string, name = key): LayerSummary {
  return {key, name, objectCount: 0, props: {color: 'aci:7'}};
}

const layers = [layer('NHA', 'Nhà'), layer('DUONG', 'Đường')];

describe('danh sách object theo layer (P6-15)', () => {
  it('nhóm đúng layer, đếm đúng và giữ tên layer', () => {
    const rows = buildObjectRows(
      [
        feature('aaaaaaaa-1', 'NHA'),
        feature('aaaaaaaa-2', 'NHA', 'Circle', {closed: true}),
        feature('bbbbbbbb-1', 'DUONG'),
        feature('bbbbbbbb-2', 'DUONG'),
        feature('bbbbbbbb-3', 'DUONG'),
      ],
      layers,
    );
    expect(rows).toHaveLength(5);
    const groups = groupObjectRows(rows);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({key: 'DUONG', name: 'Đường', objectCount: 3});
    expect(groups[1]).toMatchObject({key: 'NHA', name: 'Nhà', objectCount: 2});
    const circle = rows.find(row => row.oid === 'aaaaaaaa-2');
    expect(circle).toMatchObject({entityType: 'Circle', closed: true, layerName: 'Nhà'});
  });

  it('bỏ feature thiếu oid/layer và gộp oid trùng (COPY)', () => {
    const rows = buildObjectRows(
      [
        feature('aaaaaaaa-1', 'NHA'),
        feature('aaaaaaaa-1', 'NHA'),
        {...feature('', 'NHA')},
        feature('bbbbbbbb-1', ''),
      ],
      layers,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.oid).toBe('aaaaaaaa-1');
  });

  it('tìm theo phần đầu oid, ít nhất 4 ký tự, không phân biệt hoa thường', () => {
    const rows = buildObjectRows(
      [
        feature('abcd1111-0000', 'NHA'),
        feature('abcd2222-0000', 'NHA'),
        feature('abce3333-0000', 'NHA'),
      ],
      layers,
    );
    expect(searchObjects(rows, 'abc')).toHaveLength(0);
    expect(searchObjects(rows, 'ABCD')).toHaveLength(2);
    expect(searchObjects(rows, 'abcd2').map(row => row.oid)).toEqual(['abcd2222-0000']);
    expect(searchObjects(rows, 'abcd', 1)).toHaveLength(1);
  });

  it('24.000 object: nhóm và dựng dòng vẫn đúng, có phân trang', () => {
    const features: DisplayFeature[] = [];
    for (let index = 0; index < 24000; index++) {
      features.push(feature(`oid-${String(index).padStart(8, '0')}`, index % 3 === 0 ? 'NHA' : 'DUONG'));
    }
    const rows = buildObjectRows(features, layers);
    expect(rows).toHaveLength(24000);
    const groups = groupObjectRows(rows);
    expect(groups.reduce((total, group) => total + group.objectCount, 0)).toBe(24000);
    expect(groups[0]?.objectCount).toBeGreaterThan(OBJECT_PAGE_SIZE);
    expect(searchObjects(rows, 'oid-0001', 10)).toHaveLength(10);
  });
});

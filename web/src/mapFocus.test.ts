import GeoJSON from 'ol/format/GeoJSON';
import {describe, expect, it} from 'vitest';

import {MODEL_PROJECTION} from './lib/modelProjection';
import {extentForOid} from './lib/mapFocus';

describe('phạm vi zoom theo oid (P6-15)', () => {
  it('trả đúng khung bao của object được chọn, không lấy object khác', () => {
    const format = new GeoJSON();
    const features = format.readFeatures(
      {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {type: 'LineString', coordinates: [[10, 20], [30, 50]]},
            properties: {oid: 'aaaaaaaa-1', layer: 'NHA', type: 'Line'},
          },
          {
            type: 'Feature',
            geometry: {type: 'LineString', coordinates: [[100, 100], [200, 200]]},
            properties: {oid: 'bbbbbbbb-1', layer: 'NHA', type: 'Line'},
          },
        ],
      },
      {dataProjection: MODEL_PROJECTION, featureProjection: MODEL_PROJECTION},
    );
    expect(extentForOid(features, 'aaaaaaaa-1')).toEqual({
      minX: 10,
      minY: 20,
      maxX: 30,
      maxY: 50,
    });
    expect(extentForOid(features, 'khong-co')).toBeNull();
  });
});

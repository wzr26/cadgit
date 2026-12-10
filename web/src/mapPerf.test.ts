import GeoJSON from 'ol/format/GeoJSON';
import VectorSource from 'ol/source/Vector';
import {describe, expect, it} from 'vitest';

import {MODEL_PROJECTION} from './lib/modelProjection';
import {clearStyleCache, makeFeatureStyle, resolveColor} from './lib/featureStyle';

/**
 * Đo hiệu năng nạp 10.000 object (P6-02): hình học TỰ SINH tất định (không
 * phải dữ liệu demo), đo pipeline JS (đọc GeoJSON → source → phân giải
 * style cho mọi feature). Vẽ canvas không đo được trong jsdom; số đo vẽ
 * thật ghi ở báo cáo qua trình duyệt.
 */
function makePolygons(count: number): Array<{
  type: 'Feature';
  geometry: {type: 'Polygon'; coordinates: Array<Array<[number, number]>>};
  properties: {oid: string; layer: string; type: string; closed: boolean};
}> {
  let seed = 123456789;
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const out: Array<{
    type: 'Feature';
    geometry: {type: 'Polygon'; coordinates: Array<Array<[number, number]>>};
    properties: {oid: string; layer: string; type: string; closed: boolean};
  }> = [];
  for (let i = 0; i < count; i++) {
    const x = next() * 8000;
    const y = next() * 4000;
    const w = 5 + next() * 40;
    const h = 5 + next() * 40;
    const ring: Array<[number, number]> = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
      [x, y],
    ];
    out.push({
      type: 'Feature' as const,
      geometry: {type: 'Polygon' as const, coordinates: [ring]},
      properties: {oid: `perf-${i}`, layer: i % 2 === 0 ? 'NHA' : 'DUONG', type: 'LWPolyline', closed: true},
    });
  }
  return out;
}

describe('hieu nang 10.000 object (tong hop, tu sinh)', () => {
  it('doc + nap + style duoi 3 giay', () => {
    clearStyleCache();
    const raw = makePolygons(10000);
    const format = new GeoJSON();
    const started = Date.now();
    const features = format.readFeatures(
      {type: 'FeatureCollection', features: raw},
      {dataProjection: MODEL_PROJECTION, featureProjection: MODEL_PROJECTION},
    );
    const source = new VectorSource({features});
    let styled = 0;
    for (const feature of source.getFeatures()) {
      const props = feature.getProperties() as {layer: string};
      const stroke = resolveColor('bylayer', props.layer === 'NHA' ? 'aci:7' : 'aci:3', {dark: false});
      makeFeatureStyle({stroke, closed: true});
      styled++;
    }
    const elapsed = Date.now() - started;
    console.log(`10.000 object: doc+nap+style ${elapsed} ms (${styled} style)`);
    expect(source.getFeatures()).toHaveLength(10000);
    expect(elapsed).toBeLessThan(3000);
  });
});

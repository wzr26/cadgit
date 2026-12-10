import {useEffect, useMemo, useRef} from 'react';
import {Box, Text} from '@primer/react';
import GeoJSON from 'ol/format/GeoJSON';
import OlMap from 'ol/Map';
import View from 'ol/View';
import {defaults as defaultControls} from 'ol/control';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';

import type {DisplayFeature} from '../api/client';
import {MODEL_PROJECTION, mergeExtents, toOlExtent} from '../lib/modelProjection';
import type {DrawingExtent} from '../lib/modelProjection';
import {DIFF_STYLE} from '../lib/diffStyle';
import {makeFeatureStyle} from '../lib/featureStyle';

/**
 * Bản đồ nhỏ chồng bản cũ và bản này của object (P6-12): bản cũ nét đứt màu
 * "bản cũ", bản này nét liền màu "sửa" (khớp chú giải và bản đồ diff commit),
 * khung co theo cả hai.
 */
export function ObjectMiniMap({
  oldFeatures,
  newFeatures,
}: {
  oldFeatures: DisplayFeature[];
  newFeatures: DisplayFeature[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<OlMap | null>(null);

  const matching = useMemo(() => ({oldFeatures, newFeatures}), [oldFeatures, newFeatures]);

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const map = new OlMap({
      target: container,
      controls: defaultControls({attribution: false}),
      view: new View({projection: MODEL_PROJECTION, center: [0, 0], zoom: 2}),
    });
    mapRef.current = map;
    const resize = new ResizeObserver(() => {
      map.updateSize();
    });
    resize.observe(container);
    return () => {
      resize.disconnect();
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    for (const layer of map.getLayers().getArray()) {
      map.removeLayer(layer);
    }
    const format = new GeoJSON();
    let combined: DrawingExtent | null = null;
    const specs = [
      {features: matching.oldFeatures, style: DIFF_STYLE.modifiedOld},
      {features: matching.newFeatures, style: DIFF_STYLE.modifiedNew},
    ];
    for (const spec of specs) {
      if (spec.features.length === 0) continue;
      const read = format.readFeatures(
        {type: 'FeatureCollection', features: spec.features},
        {dataProjection: MODEL_PROJECTION, featureProjection: MODEL_PROJECTION},
      );
      const vector = new VectorLayer({
        source: new VectorSource({features: read}),
        style: makeFeatureStyle({
          stroke: spec.style.stroke,
          dash: spec.style.dash,
          width: 3,
          closed: true,
        }),
      });
      map.addLayer(vector);
      for (const feature of read) {
        const geometry = feature.getGeometry();
        if (geometry === undefined) continue;
        const extent = geometry.getExtent();
        combined = mergeExtents(combined, {
          minX: extent[0] ?? 0,
          minY: extent[1] ?? 0,
          maxX: extent[2] ?? 0,
          maxY: extent[3] ?? 0,
        });
      }
    }
    if (combined !== null) {
      map.getView().fit(toOlExtent(combined), {padding: [30, 30, 30, 30]});
    }
  }, [matching]);

  if (oldFeatures.length === 0 && newFeatures.length === 0) {
    return (
      <Text sx={{color: 'fg.muted', fontSize: 1}}>
        Phiên bản này không còn hình học của object (đã xóa).
      </Text>
    );
  }

  return (
    <Box
      ref={containerRef}
      role="img"
      aria-label="Bản cũ (nét đứt) và bản này (nét liền) của object"
      className="cadgit-map"
      sx={{
        width: '100%',
        height: '240px',
        border: 1,
        borderColor: 'border.default',
        borderRadius: 2,
        bg: 'canvas.subtle',
        overflow: 'hidden',
      }}
    />
  );
}

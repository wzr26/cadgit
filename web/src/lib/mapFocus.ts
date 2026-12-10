import type Feature from 'ol/Feature';
import type {Geometry} from 'ol/geom';

import {mergeExtents} from './modelProjection';
import type {DrawingExtent} from './modelProjection';

/** Khung bao của một feature (null khi chưa có hình học). */
export function extentOfFeature(feature: Feature<Geometry>): DrawingExtent | null {
  const geometry = feature.getGeometry();
  if (geometry === undefined) return null;
  const extent = geometry.getExtent();
  return {
    minX: extent[0] ?? 0,
    minY: extent[1] ?? 0,
    maxX: extent[2] ?? 0,
    maxY: extent[3] ?? 0,
  };
}

/**
 * Khung bao của object theo oid. Tách khỏi `MapView` để test được phạm vi
 * zoom mà không cần canvas/OpenLayers map (jsdom không vẽ được).
 */
export function extentForOid(
  features: Iterable<Feature<Geometry>>,
  oid: string,
): DrawingExtent | null {
  let target: DrawingExtent | null = null;
  for (const feature of features) {
    const props = feature.getProperties() as Record<string, unknown>;
    if (props.oid !== oid) continue;
    target = mergeExtents(target, extentOfFeature(feature));
  }
  return target;
}

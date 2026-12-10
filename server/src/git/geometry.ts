/**
 * Hình học hiển thị của blob (`blob_geom`).
 *
 * Dùng lại `core-ts` (`blobToFeature`) rồi chuyển sang GeoJSON của PostGIS.
 * Kiểu không hiển thị được (ví dụ `Hatch`) thì **không** có dòng.
 */

import { blobToFeature } from '@cadgit/core';

/** Hình học và bbox của một blob. */
export interface BlobGeometry {
  /** GeoJSON để `ST_GeomFromGeoJSON` đọc. */
  readonly geojson: string;
  readonly bbox: readonly [number, number, number, number];
}

function collectPositions(
  value: unknown,
  out: number[][],
): void {
  if (Array.isArray(value)) {
    if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number') {
      out.push([value[0], value[1]]);
      return;
    }
    for (const item of value) collectPositions(item, out);
  }
}

/**
 * Tính hình hiển thị của một blob.
 *
 * Trả `undefined` nếu blob không hiển thị được.
 */
export function geometryForBlob(
  oid: string,
  layer: string,
  body: string,
): BlobGeometry | undefined {
  let feature: ReturnType<typeof blobToFeature>;
  try {
    feature = blobToFeature(oid, layer, body);
  } catch {
    return undefined;
  }
  if (feature === null) return undefined;

  const positions: number[][] = [];
  collectPositions((feature.geometry as { coordinates?: unknown }).coordinates, positions);
  if (positions.length === 0) return undefined;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of positions) {
    if (x === undefined || y === undefined) continue;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return undefined;

  return {
    geojson: JSON.stringify(feature.geometry),
    bbox: [minX, minY, maxX, maxY],
  };
}

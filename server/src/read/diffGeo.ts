/**
 * Diff dạng GeoJSON — `GET …/commits/{hash}/diff` và `compare?format=geojson`
 * (P3-09).
 *
 * Năm tập: `added`, `removed`, `modifiedOld`, `modifiedNew`, `moved`.
 *
 * - `add` ⇒ `added` (hình mới).
 * - `delete` ⇒ `removed` (hình cũ).
 * - `modify` ⇒ `modifiedOld` (hình cũ) + `modifiedNew` (hình mới). **Kể cả khi
 *   object vừa đổi nội dung vừa đổi layer** thì vẫn vào `modifiedOld/New`, không
 *   vào `moved`.
 * - `move` (chỉ đổi layer) ⇒ `moved`.
 */

import type { Pool } from 'pg';

import type { Change } from '@cadgit/core';

import type { FeatureCollectionOut, FeatureOut } from './features.js';
import {
  geometryGeoJsonSql,
  requireGeoref,
  type Crs,
  type Georef,
} from './georef.js';

/** Năm tập hình của một diff. */
export interface DiffGeoJsonOut {
  readonly added: FeatureCollectionOut;
  readonly removed: FeatureCollectionOut;
  readonly modifiedOld: FeatureCollectionOut;
  readonly modifiedNew: FeatureCollectionOut;
  readonly moved: FeatureCollectionOut;
}

/** Tùy chọn đổi hệ tọa độ của diff. */
export interface DiffGeoOptions {
  readonly crs?: Crs | undefined;
  readonly georef?: Georef | null | undefined;
}

/** Một hình kèm thuộc tính. */
interface GeometryRow {
  readonly hash: string;
  readonly geojson: string | null;
  readonly entity_type: string | null;
}

/**
 * Dựng năm tập hình từ danh sách thay đổi.
 *
 * Hình lấy từ `blob_geom` theo **mã băm blob** (cũ hoặc mới).
 */
export async function diffGeoJson(
  pool: Pool,
  repoId: number,
  changes: readonly Change[],
  options: DiffGeoOptions = {},
): Promise<DiffGeoJsonOut> {
  const crs: Crs = options.crs ?? 'model';
  const georef = requireGeoref(options.georef ?? null, crs);
  // Nếu thêm cache cho diff, khóa phải gồm crs + georefCacheKey(georef) và
  // danh sách thay đổi (blob cũ/mới); hiện server không cache GeoJSON.
  const geojsonExpression = geometryGeoJsonSql('g.geom', georef, crs);
  const blobHashes = new Set<string>();
  for (const change of changes) {
    if (change.oldBlob !== null && change.oldBlob !== undefined) blobHashes.add(change.oldBlob);
    if (change.newBlob !== null && change.newBlob !== undefined) blobHashes.add(change.newBlob);
  }

  const geometryByBlob = new Map<string, GeometryRow>();
  if (blobHashes.size > 0) {
    const result = await pool.query<GeometryRow>(
      `SELECT g.hash, ${geojsonExpression} AS geojson, o.body::jsonb ->> 'type' AS entity_type
         FROM blob_geom g
         JOIN objects o ON o.repo_id = g.repo_id AND o.hash = g.hash
        WHERE g.repo_id = $1 AND g.hash = ANY($2::text[])`,
      [repoId, [...blobHashes]],
    );
    for (const row of result.rows) geometryByBlob.set(row.hash, row);
  }

  const featureOf = (
    oid: string,
    layer: string | null,
    blob: string | null,
  ): FeatureOut | null => {
    if (blob === null) return null;
    const found = geometryByBlob.get(blob);
    if (found === undefined || found.geojson === null) return null;
    return {
      type: 'Feature',
      geometry: JSON.parse(found.geojson) as unknown,
      properties: {
        oid,
        layer: layer ?? '',
        type: found.entity_type ?? 'Unknown',
        blob,
      },
    };
  };

  const added: FeatureOut[] = [];
  const removed: FeatureOut[] = [];
  const modifiedOld: FeatureOut[] = [];
  const modifiedNew: FeatureOut[] = [];
  const moved: FeatureOut[] = [];

  for (const change of changes) {
    switch (change.change) {
      case 'add': {
        const feature = featureOf(change.oid, change.newLayer, change.newBlob);
        if (feature !== null) added.push(feature);
        break;
      }
      case 'delete': {
        const feature = featureOf(change.oid, change.oldLayer, change.oldBlob);
        if (feature !== null) removed.push(feature);
        break;
      }
      case 'modify': {
        const oldFeature = featureOf(change.oid, change.oldLayer, change.oldBlob);
        const newFeature = featureOf(change.oid, change.newLayer, change.newBlob);
        if (oldFeature !== null) modifiedOld.push(oldFeature);
        if (newFeature !== null) modifiedNew.push(newFeature);
        break;
      }
      case 'move': {
        const feature = featureOf(change.oid, change.newLayer, change.newBlob ?? change.oldBlob);
        if (feature !== null) moved.push(feature);
        break;
      }
    }
  }

  const collection = (features: FeatureOut[]): FeatureCollectionOut => ({
    type: 'FeatureCollection',
    features,
  });

  return {
    added: collection(added),
    removed: collection(removed),
    modifiedOld: collection(modifiedOld),
    modifiedNew: collection(modifiedNew),
    moved: collection(moved),
  };
}

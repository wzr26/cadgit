/**
 * Tính ảnh hưởng theo không gian (P7-07).
 *
 * Một nơi duy nhất cho ba nơi dùng: ghi cờ khi nhánh mặc định đổi, dự báo của
 * pull request và phép đo precision/recall. Đầu vào là danh sách thay đổi
 * (`Change`) và tập object đích sau thay đổi; đầu ra là các cặp (nguồn, đích)
 * nằm trong khoảng cách `d` của quy tắc, tính bằng `ST_DWithin` trên
 * `blob_geom` (chỉ mục GIST).
 *
 * - Hình **cũ và mới** của object nguồn đều được xét (object bị xóa hay dời đi
 *   vẫn ảnh hưởng chỗ cũ).
 * - Chỉ xét object đích còn tồn tại ở đầu nhánh mới (`targets`).
 * - Cặp cùng `oid` bị bỏ: một object không bị đánh dấu bởi chính thay đổi của nó.
 * - Object đích cũng bị đổi trong cùng lượt (add/modify/move) không bị đánh dấu:
 *   người đẩy đã tự xem nó.
 * - Object nguồn chỉ `modify` mà hình học không đổi (đổi màu, nội dung chữ) không
 *   tạo ảnh hưởng: đây là cảnh báo theo khoảng cách hình học, không suy luận ngữ nghĩa.
 */

import type { Pool, PoolClient } from 'pg';

import type { Change } from '@cadgit/core';

import { layerMatcher } from './pattern.js';

/** Quy tắc: layer nguồn → layer phụ thuộc trong khoảng `distance` (đơn vị bản vẽ). */
export interface ImpactRule {
  readonly id: number;
  readonly sourcePattern: string;
  readonly targetPattern: string;
  readonly distance: number;
}

/** Object đích còn tồn tại: layer và blob. */
export type TargetMap = ReadonlyMap<string, { readonly layer: string; readonly blob: string }>;

/** Một cặp bị ảnh hưởng. */
export interface ImpactPair {
  readonly ruleId: number;
  readonly sourceOid: string;
  readonly sourceLayer: string;
  readonly targetOid: string;
  readonly targetLayer: string;
  /** Khoảng cách nhỏ nhất thực tế giữa hai hình (đơn vị bản vẽ). */
  readonly distance: number;
}

type Db = Pool | PoolClient;

interface SourceShape {
  readonly oid: string;
  readonly blob: string;
  readonly layer: string;
}

/** Hình nguồn của một thay đổi (cũ và/hoặc mới). */
function shapesOf(change: Change): SourceShape[] {
  const out: SourceShape[] = [];
  const add = (blob: string | null, layer: string | null): void => {
    if (blob !== null && layer !== null) out.push({ oid: change.oid, blob, layer });
  };
  switch (change.change) {
    case 'add':
      add(change.newBlob, change.newLayer);
      break;
    case 'delete':
      add(change.oldBlob, change.oldLayer);
      break;
    case 'modify':
      add(change.oldBlob, change.oldLayer);
      add(change.newBlob, change.newLayer);
      break;
    case 'move':
      add(change.oldBlob, change.oldLayer);
      add(change.newBlob ?? change.oldBlob, change.newLayer);
      break;
  }
  return out;
}

/** Oid của các `modify` cùng layer mà hình học trước và sau giống hệt nhau. */
async function geometryUnchanged(
  db: Db,
  repoId: number,
  changes: readonly Change[],
): Promise<Set<string>> {
  const oids: string[] = [];
  const oldBlobs: string[] = [];
  const newBlobs: string[] = [];
  for (const change of changes) {
    if (change.change !== 'modify') continue;
    if (change.oldBlob === null || change.newBlob === null) continue;
    if (change.oldLayer !== change.newLayer) continue;
    oids.push(change.oid);
    oldBlobs.push(change.oldBlob);
    newBlobs.push(change.newBlob);
  }
  const same = new Set<string>();
  if (oids.length === 0) return same;
  const result = await db.query<{ oid: string }>(
    `SELECT t.oid
       FROM unnest($2::text[], $3::text[], $4::text[]) AS t(oid, old_blob, new_blob)
       JOIN blob_geom a ON a.repo_id = $1 AND a.hash = t.old_blob
       JOIN blob_geom b ON b.repo_id = $1 AND b.hash = t.new_blob
      WHERE ST_OrderingEquals(a.geom, b.geom)`,
    [repoId, oids, oldBlobs, newBlobs],
  );
  for (const row of result.rows) same.add(row.oid);
  return same;
}

/** Áp danh sách thay đổi lên tập object, ra tập object sau thay đổi. */
export function applyChanges(
  objects: ReadonlyMap<string, { readonly layer: string; readonly blob: string }>,
  changes: readonly Change[],
): Map<string, { layer: string; blob: string }> {
  const out = new Map<string, { layer: string; blob: string }>();
  for (const [oid, value] of objects) out.set(oid, { layer: value.layer, blob: value.blob });
  for (const change of changes) {
    if (change.change === 'delete') {
      out.delete(change.oid);
      continue;
    }
    const blob = change.newBlob ?? change.oldBlob;
    const layer = change.newLayer ?? change.oldLayer;
    if (blob !== null && layer !== null) out.set(change.oid, { layer, blob });
  }
  return out;
}

/** Tìm mọi cặp (nguồn, đích) bị ảnh hưởng theo các quy tắc. */
export async function findImpacts(
  db: Db,
  repoId: number,
  rules: readonly ImpactRule[],
  changes: readonly Change[],
  targets: TargetMap,
): Promise<ImpactPair[]> {
  if (rules.length === 0 || changes.length === 0 || targets.size === 0) return [];

  const unchanged = await geometryUnchanged(db, repoId, changes);
  const touched = new Set<string>();
  for (const change of changes) if (change.change !== 'delete') touched.add(change.oid);

  const shapes: SourceShape[] = [];
  for (const change of changes) {
    if (unchanged.has(change.oid)) continue;
    shapes.push(...shapesOf(change));
  }
  if (shapes.length === 0) return [];

  const pairs: ImpactPair[] = [];
  for (const rule of rules) {
    const isSource = layerMatcher(rule.sourcePattern);
    const isTarget = layerMatcher(rule.targetPattern);

    const seen = new Set<string>();
    const sOid: string[] = [];
    const sBlob: string[] = [];
    const sLayer: string[] = [];
    for (const shape of shapes) {
      if (!isSource(shape.layer)) continue;
      const key = `${shape.oid}|${shape.blob}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sOid.push(shape.oid);
      sBlob.push(shape.blob);
      sLayer.push(shape.layer);
    }
    if (sOid.length === 0) continue;

    const tOid: string[] = [];
    const tBlob: string[] = [];
    const tLayer: string[] = [];
    for (const [oid, target] of targets) {
      if (touched.has(oid) || !isTarget(target.layer)) continue;
      tOid.push(oid);
      tBlob.push(target.blob);
      tLayer.push(target.layer);
    }
    if (tOid.length === 0) continue;

    const result = await db.query<{
      source_oid: string;
      source_layer: string;
      target_oid: string;
      target_layer: string;
      distance: number;
    }>(
      `WITH s AS (
         SELECT * FROM unnest($2::text[], $3::text[], $4::text[]) AS s(oid, blob, layer)
       ), t AS (
         SELECT * FROM unnest($5::text[], $6::text[], $7::text[]) AS t(oid, blob, layer)
       )
       SELECT s.oid AS source_oid, min(s.layer) AS source_layer,
              t.oid AS target_oid, min(t.layer) AS target_layer,
              min(ST_Distance(sg.geom, tg.geom)) AS distance
         FROM s
         JOIN blob_geom sg ON sg.repo_id = $1 AND sg.hash = s.blob
         JOIN blob_geom tg ON tg.repo_id = $1 AND ST_DWithin(sg.geom, tg.geom, $8)
         JOIN t ON t.blob = tg.hash
        WHERE t.oid <> s.oid
        GROUP BY s.oid, t.oid`,
      [repoId, sOid, sBlob, sLayer, tOid, tBlob, tLayer, rule.distance],
    );
    for (const row of result.rows) {
      pairs.push({
        ruleId: rule.id,
        sourceOid: row.source_oid,
        sourceLayer: row.source_layer,
        targetOid: row.target_oid,
        targetLayer: row.target_layer,
        distance: Number(row.distance),
      });
    }
  }
  return pairs;
}

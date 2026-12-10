/**
 * API đọc (P3-08): nhánh, lịch sử commit, chi tiết commit, so sánh, lịch sử
 * object.
 *
 * Mọi route cần mức quyền **Read**; repo private mà người gọi không có quyền
 * Read trả `404` (không phải `403`).
 */

import { Router, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';

import type { Change } from '@cadgit/core';

import { authenticate, authenticateOptional, type AuthenticatedRequest, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import { listBranches } from './branches.js';
import { diffGeoJson } from './diffGeo.js';
import { userFeed } from './feed.js';
import { features, parseBBox } from './features.js';
import { parseCrs } from './georef.js';
import { layers } from './layers.js';
import { repoStats } from './stats.js';
import { DEFAULT_LIMIT, MAX_LIMIT, getCommitDetail, listCommits } from './commits.js';
import { compareRefs } from './compare.js';
import { objectHistory } from './history.js';
import { resolveRef } from './resolveRef.js';
import { snapshotOf } from './snapshotCache.js';

const commitsQuerySchema = z.object({
  ref: z.string().optional(),
  before: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIMIT).optional(),
  oid: z.string().optional(),
  layer: z.string().optional(),
});

const historyQuerySchema = z.object({
  ref: z.string().optional(),
});

const compareQuerySchema = z.object({
  format: z.enum(['summary', 'geojson']).optional(),
  crs: z.string().optional(),
});

const featuresQuerySchema = z.object({
  ref: z.string().optional(),
  layers: z.string().optional(),
  bbox: z.string().optional(),
  crs: z.string().optional(),
});

const diffQuerySchema = z.object({
  crs: z.string().optional(),
});

const feedQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** Tạo router API đọc. */
export function readRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  // MVT tiles for the standalone WebGIS and the repository drawing map.
  router.get(
    '/repos/:owner/:repo/tiles/:z/:x/:y.mvt',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Repository not found.');
      if (repo.georef === null) throw new ApiError(409, 'georef_missing', 'Set a projected georeference to use vector tiles.');
      const z = Number(req.params.z), x = Number(req.params.x), y = Number(String(req.params.y).replace(/\.mvt$/, ''));
      if (![z, x, y].every(Number.isInteger) || z < 0 || z > 22 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
        throw new ApiError(422, 'validation_failed', 'Invalid XYZ tile coordinates.');
      }
      const ref = typeof req.query.ref === 'string' ? req.query.ref : undefined;
      const resolved = await resolveRef(pool, repo.id, ref, repo.defaultBranch);
      const snapshot = await snapshotOf(pool, repo.id, resolved.tree);
      const entries = Object.entries(snapshot.objects);
      if (entries.length === 0) {
        res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
        res.send(Buffer.alloc(0));
        return;
      }
      const georef = repo.georef;
      const radians = georef.rotationDeg * Math.PI / 180;
      const geom3857 = `ST_Transform(ST_SetSRID(ST_Translate(ST_Scale(ST_Rotate(g.geom, ${radians}), ${georef.scale}, ${georef.scale}), ${georef.originX}, ${georef.originY}), ${georef.epsg}), 3857)`;
      const result = await pool.query<{ tile: Buffer | null }>(
        `SELECT ST_AsMVT(tile_rows, 'cadgit', 4096, 'geom') AS tile
           FROM (
             SELECT items.oid, items.layer, o.body::jsonb ->> 'type' AS type,
                    ST_AsMVTGeom(world.geom, bounds.geom, 4096, 64, true) AS geom
               FROM unnest($1::text[], $2::text[], $3::text[]) AS items(oid, blob, layer)
               JOIN blob_geom g ON g.repo_id = $4 AND g.hash = items.blob
               JOIN objects o ON o.repo_id = g.repo_id AND o.hash = g.hash
               CROSS JOIN ST_TileEnvelope($5, $6, $7) AS bounds(geom)
               CROSS JOIN LATERAL (SELECT ${geom3857} AS geom) AS world
              WHERE world.geom && bounds.geom
           ) AS tile_rows`,
        [entries.map(([oid]) => oid), entries.map(([, object]) => object.blob), entries.map(([, object]) => object.layer), repo.id, z, x, y],
      );
      res.setHeader('Content-Type', 'application/vnd.mapbox-vector-tile');
      res.setHeader('Cache-Control', 'private, max-age=30');
      res.send(result.rows[0]?.tile ?? Buffer.alloc(0));
    },
  );

  router.get(
    '/me/events',
    authenticate(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user;
      if (user === undefined) throw new ApiError(401, 'unauthenticated', 'Cần đăng nhập.');
      const query = parseOrThrow(feedQuerySchema, req.query);
      const items = await userFeed(pool, user.accountId, query.before, query.limit ?? 30);
      res.json(items);
    },
  );

  router.get(
    '/repos/:owner/:repo/branches',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const branches = await listBranches(pool, repo.id, repo.defaultBranch);
      res.json(branches);
    },
  );

  router.get(
    '/repos/:owner/:repo/commits',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(commitsQuerySchema, req.query);
      const result = await listCommits(pool, repo.id, repo.defaultBranch, {
        ref: query.ref,
        before: query.before,
        limit: query.limit ?? DEFAULT_LIMIT,
        oid: query.oid,
        layer: query.layer,
      });
      res.json(result);
    },
  );

  router.get(
    '/repos/:owner/:repo/commits/:hash',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const hash = String(req.params.hash ?? '');
      const detail = await getCommitDetail(pool, repo.id, hash);
      res.json(detail);
    },
  );

  router.get(
    '/repos/:owner/:repo/compare/:range',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(compareQuerySchema, req.query);
      const range = String(req.params.range ?? '');
      const parts = range.split('...');
      if (parts.length !== 2 || parts[0] === undefined || parts[1] === undefined) {
        throw new ApiError(422, 'validation_failed', 'Khoảng phải có dạng `base...head`.', {
          fields: [{ path: 'range', message: 'Phải có dạng `base...head`.' }],
        });
      }
      const result = await compareRefs(pool, repo.id, repo.defaultBranch, parts[0], parts[1]);
      if (query.format === 'geojson') {
        const crs = parseCrs(query.crs);
        const geo = await diffGeoJson(pool, repo.id, result.changes, {
          crs,
          georef: repo.georef,
        });
        res.json(geo);
        return;
      }
      res.json(result);
    },
  );

  router.get(
    '/repos/:owner/:repo/objects/:oid/history',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(historyQuerySchema, req.query);
      const oid = String(req.params.oid ?? '');
      const entries = await objectHistory(pool, repo.id, repo.defaultBranch, oid, query.ref);
      res.json(entries);
    },
  );


  router.get(
    '/repos/:owner/:repo/features',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(featuresQuerySchema, req.query);
      const crs = parseCrs(query.crs);
      const collection = await features(pool, repo.id, repo.defaultBranch, {
        ref: query.ref,
        layers:
          query.layers === undefined || query.layers.trim() === ''
            ? undefined
            : query.layers.split(',').map((key) => key.trim()).filter((key) => key !== ''),
        bbox: parseBBox(query.bbox),
        crs,
        georef: repo.georef,
      });
      res.json(collection);
    },
  );

  router.get(
    '/repos/:owner/:repo/layers',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(z.object({ ref: z.string().optional() }), req.query);
      const result = await layers(pool, repo.id, repo.defaultBranch, query.ref);
      res.json(result);
    },
  );

  router.get(
    '/repos/:owner/:repo/stats',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const query = parseOrThrow(z.object({ ref: z.string().optional() }), req.query);
      const result = await repoStats(pool, repo.id, repo.defaultBranch, query.ref);
      res.json(result);
    },
  );

  router.get(
    '/repos/:owner/:repo/commits/:hash/diff',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const hash = String(req.params.hash ?? '');
      const query = parseOrThrow(diffQuerySchema, req.query);
      const crs = parseCrs(query.crs);
      const detail = await getCommitDetail(pool, repo.id, hash);
      const result = await diffGeoJson(pool, repo.id, detail.changes as Change[], {
        crs,
        georef: repo.georef,
      });
      res.json(result);
    },
  );

  return router;
}

/**
 * Route git: `has` và nạp object (`spec/protocol.md` §3).
 */

import { Router, type Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';

import type { Snapshot } from '@cadgit/core';

import { authenticate, authenticateOptional, type RouteOptions } from '../auth/middleware.js';
import { anonymousRateLimit } from '../auth/rateLimit.js';
import { requireVerifiedEmail } from '../auth/verified.js';
import { ApiError } from '../http/errors.js';
import { parseOrThrow } from '../http/validate.js';
import { repoAccess, type RepoRequest } from '../permissions/middleware.js';

import {
  assertTreeInvariants,
  computeGeneration,
  loadTreeClosure,
  readCommit,
  snapshotOf,
  writeChanges,
  type Loader,
} from './commitIngest.js';
import { geometryForBlob } from './geometry.js';
import { checkReferences, existingHashes, missingHashes, objectKinds, referencesOf, storeBlobs, storeObject } from './objectStore.js';
import { fetchRoutes } from './fetchRoutes.js';
import { listRefs, updateRef, type RefUpdateResult } from './refs.js';
import { badObject, bodySize, parseAndCheck, toApiError, type WireObject } from './validate.js';

/** Giới hạn một lô (xem `spec/protocol.md` §3). */
export const MAX_BATCH_OBJECTS = 5000;
export const MAX_BATCH_BYTES = 5 * 1024 * 1024;
/** Giới hạn số mã băm của một lần `has`. */
export const MAX_HAS_HASHES = 10000;

const hasSchema = z.object({
  hashes: z.array(z.string()).max(MAX_HAS_HASHES, 'Quá nhiều mã băm trong một lần kiểm tra.'),
});

const refUpdateSchema = z.object({
  ref: z.string().min(1, 'Thieu ten ref.'),
  old: z.string().nullable(),
  new: z.string().nullable(),
});

const uploadSchema = z.object({
  objects: z.array(
    z.object({
      hash: z.string(),
      kind: z.enum(['blob', 'tree', 'commit']),
      body: z.string(),
    }),
  ),
});

/** Tạo router git. */
export function gitRoutes(pool: Pool, options: RouteOptions): Router {
  const router = Router();

  router.post(
    '/repos/:owner/:repo/git/objects/has',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const body = parseOrThrow(hasSchema, req.body);
      const missing = await missingHashes(pool, repo.id, body.hashes);
      res.json({ missing });
    },
  );

  router.post(
    '/repos/:owner/:repo/git/objects',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'write'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Không tìm thấy kho bản vẽ.');
      const body = parseOrThrow(uploadSchema, req.body);

      if (body.objects.length > MAX_BATCH_OBJECTS) {
        throw new ApiError(413, 'payload_too_large', 'Lô quá nhiều object.', {
          limit: MAX_BATCH_OBJECTS,
          actual: body.objects.length,
        });
      }
      const totalBytes = body.objects.reduce((sum, object) => sum + bodySize(object.body), 0);
      if (totalBytes > MAX_BATCH_BYTES) {
        throw new ApiError(413, 'payload_too_large', 'Lô quá lớn.', {
          limit: MAX_BATCH_BYTES,
          actual: totalBytes,
        });
      }

      // Kiem tra hash/chuan hoa/schema TRUOC khi mo transaction ghi.
      const validateStart = Date.now();
      for (const object of body.objects) {
        parseAndCheck(object);
      }
      const validateMs = Date.now() - validateStart;

      const batch = body.objects;

      const callerId = req.user?.accountId;

      const client = await pool.connect();
      let accepted = 0;
      let existing = 0;
      // P4-04b: do tung buoc khi bat CADGIT_SERVER_TIMING=1 (khong doi response).
      let lastMark = Date.now();
      const mark = (label: string): void => {
        if (process.env.CADGIT_SERVER_TIMING !== '1') return;
        const now = Date.now();
        console.log(`[server-timing] ${label} ${now - lastMark} ms`);
        lastMark = now;
      };
      if (process.env.CADGIT_SERVER_TIMING === '1') {
        console.log(`[server-timing] validate ${validateMs} ms`);
      }
      lastMark = Date.now();
      try {
        await client.query('BEGIN');

        // Cac object da co trong kho.
        const known = new Map<string, 'blob' | 'tree' | 'commit'>();
        const present = await existingHashes(
          client,
          repo.id,
          batch.map((object) => object.hash),
        );
        for (const object of batch) {
          if (present.has(object.hash)) known.set(object.hash, object.kind);
        }
        mark('existing');

        // Blob khong co tham chieu: ghi ca lo truoc de cay/commit doc duoc
        // trong cung transaction (P4-04a). Cây/commit van ghi tung object theo
        // thu tu de giu kiem tra tham chieu.
        const blobsToStore = batch.filter((object) => object.kind === 'blob' && !present.has(object.hash));
        for (const blob of blobsToStore) known.set(blob.hash, 'blob');
        if (blobsToStore.length > 0) {
          const bulk = await storeBlobs(client, repo.id, blobsToStore);
          accepted += bulk.accepted;
          existing += bulk.existing;
          mark('blobs');
          await writeGeometries(client, repo.id, blobsToStore);
          mark('geometry');
        }

        // P4-04b: nap truoc loai cua moi tham chieu trong MOT truy van. Ban cu
        // hoi DB tung blob khi bucket tham chieu hang nghin blob.
        const referenceHashes = new Set<string>();
        for (const object of batch) {
          if (object.kind === 'blob') continue;
          for (const reference of referencesOf(object)) referenceHashes.add(reference.hash);
        }
        const referenceKinds = await objectKinds(client, repo.id, [...referenceHashes]);
        for (const [hash, kind] of referenceKinds) {
          if (!known.has(hash)) known.set(hash, kind);
        }
        mark('references');

        for (const object of batch) {
          // Tham chieu phai ton tai trong DB hoac da xuat hien truoc do trong cung lo.
          // Blob khong co tham chieu nen bo qua buoc nay.
          if (object.kind !== 'blob') await checkReferences(client, repo.id, object, known);

          if (present.has(object.hash)) {
            existing += 1;
            continue;
          }

          if (object.kind === 'blob') {
            continue; // da ghi theo lo o tren
          }

          if (object.kind === 'commit') {
            await ingestCommit(client, repo.id, object, callerId);
          }

          const stored = await storeObject(client, repo.id, object);
          if (stored) {
            accepted += 1;
          } else {
            existing += 1;
          }
          known.set(object.hash, object.kind);
        }
        mark('trees');

        await client.query('COMMIT');
        mark('commit');
      } catch (error) {
        await client.query('ROLLBACK');
        // Moi thân do client gui deu khong dang tin: loi phai ra 422, KHONG bao gio
        // la 5xx (xem docs/review/BATCH-1.md).
        throw toApiError(error);
      } finally {
        client.release();
      }

      res.json({ accepted, existing });
    },
  );

  router.get(
    '/repos/:owner/:repo/git/refs',
    authenticate(pool),
    repoAccess(pool, 'read'),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Khong tim thay repo.');
      const refs = await listRefs(pool, repo.id);
      res.json({
        refs: refs.map((ref) => ({ name: ref.name, commit: ref.commitHash })),
        defaultBranch: repo.defaultBranch,
      });
    },
  );

  router.post(
    '/repos/:owner/:repo/git/refs/update',
    authenticateOptional(pool),
    anonymousRateLimit(options.anonRateLimitPerMinute),
    repoAccess(pool, 'write'),
    requireVerifiedEmail(pool),
    async (req: RepoRequest, res: Response) => {
      const repo = req.repo;
      if (repo === undefined) throw new ApiError(404, 'not_found', 'Khong tim thay repo.');
      const body = parseOrThrow(refUpdateSchema, req.body);

      // Site admin push vao repo cua nguoi khac (khong co quyen Write tu nguon nao
      // khac) -> danh dau trong ref_log va events.
      const onlySiteAdmin =
        req.user?.isSiteAdmin === true &&
        (req.sources ?? []).every((source) => source === 'site-admin');

      const client = await pool.connect();
      let result: RefUpdateResult;
      try {
        await client.query('BEGIN');
        result = await updateRef(client, repo.id, repo.defaultBranch, {
          ref: body.ref,
          old: body.old,
          new: body.new,
          userId: req.user?.accountId ?? null,
          asSiteAdmin: onlySiteAdmin,
        });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw toApiError(error);
      } finally {
        client.release();
      }

      res.json({ ref: result.ref, commit: result.commit });
    },
  );

  router.use(fetchRoutes(pool, options));

  return router;
}

/**
 * Ghi hình hiển thị của nhiều blob trong ít lệnh SQL (P4-04a). Chỉ blob hiển
 * thị được mới có dòng; lô 500 dòng để số tham số còn xa giới hạn của PostgreSQL.
 */
async function writeGeometries(
  client: { query: (text: string, values?: unknown[]) => Promise<unknown> },
  repoId: number,
  objects: readonly WireObject[],
): Promise<void> {
  const hashes: string[] = [];
  const geojsons: string[] = [];
  const x1: number[] = [];
  const y1: number[] = [];
  const x2: number[] = [];
  const y2: number[] = [];
  for (const object of objects) {
    const geometry = geometryForBlob(object.hash, '', object.body);
    if (geometry === undefined) continue;
    hashes.push(object.hash);
    geojsons.push(geometry.geojson);
    x1.push(geometry.bbox[0]);
    y1.push(geometry.bbox[1]);
    x2.push(geometry.bbox[2]);
    y2.push(geometry.bbox[3]);
  }
  const chunk = 500;
  for (let start = 0; start < hashes.length; start += chunk) {
    await client.query(
      `INSERT INTO blob_geom (repo_id, hash, geom, bbox)
       SELECT $1, t.hash, ST_GeomFromGeoJSON(t.geojson),
              ST_MakeEnvelope(t.x1, t.y1, t.x2, t.y2, 0)
         FROM unnest($2::text[], $3::text[], $4::float8[], $5::float8[], $6::float8[], $7::float8[])
              AS t(hash, geojson, x1, y1, x2, y2)
       ON CONFLICT (repo_id, hash) DO NOTHING`,
      [
        repoId,
        hashes.slice(start, start + chunk),
        geojsons.slice(start, start + chunk),
        x1.slice(start, start + chunk),
        y1.slice(start, start + chunk),
        x2.slice(start, start + chunk),
        y2.slice(start, start + chunk),
      ],
    );
  }
}

/** Nạp một commit: tác giả, generation, bất biến tăng dần, ghi commits và thay đổi. */
async function ingestCommit(
  client: PoolClient,
  repoId: number,
  object: WireObject,
  callerId: number | undefined,
): Promise<void> {
  const commit = readCommit(object);

  // Quy tac tac gia: commit server CHUA co phai co author.id = nguoi dang goi.
  const existing = await client.query<{ hash: string }>(
    'SELECT hash FROM commits WHERE repo_id = $1 AND hash = $2',
    [repoId, object.hash],
  );
  if (existing.rows.length === 0 && callerId !== undefined && commit.author.id !== callerId) {
    throw badObject('author_mismatch', 'Tác giả của commit không khớp người gửi.', {
      hash: object.hash,
      path: 'author.id',
    });
  }

  const generation = await computeGeneration(client, repoId, commit.parents);

  await client.query(
    `INSERT INTO commits (repo_id, hash, tree, parents, author_id, author_name, message, authored_at, pushed_by, pushed_at, generation)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10)
     ON CONFLICT (repo_id, hash) DO NOTHING`,
    [
      repoId,
      object.hash,
      commit.tree,
      [...commit.parents],
      commit.author.id,
      commit.author.name,
      commit.message,
      commit.time,
      callerId ?? null,
      generation,
    ],
  );

  // Bat bien tang dan + commit_changes: so voi cha thu nhat.
  const firstParent = commit.parents[0];
  const parentRoot =
    firstParent === undefined ? null : await rootOfCommit(client, repoId, firstParent);
  const nextSnapshot = await snapshotOfCommit(client, repoId, object.hash);
  const parentSnapshot =
    firstParent === undefined ? emptySnapshot() : await snapshotOfCommit(client, repoId, firstParent);

  // Kiem tra TOAN BO bat bien cua cay (spec/format.md §7.4). Commit goc quet het;
  // commit co cha thi kiem tang dan so voi cay cua cha thu nhat (protocol §3 6c).
  await assertTreeInvariants(client, repoId, parentRoot, commit.tree);

  await writeChanges(client, repoId, object.hash, parentSnapshot, nextSnapshot, commit.author.id);
}

/** Cây gốc của một commit. */
async function rootOfCommit(
  client: PoolClient,
  repoId: number,
  commitHash: string,
): Promise<string | null> {
  const result = await client.query<{ tree: string }>(
    'SELECT tree FROM commits WHERE repo_id = $1 AND hash = $2',
    [repoId, commitHash],
  );
  return result.rows[0]?.tree ?? null;
}

/** Snapshot rong (commit goc). */
function emptySnapshot(): Snapshot {
  return { layers: {}, objects: {} };
}

/**
 * Nạp mọi object cây (root, layer tree, bucket) của một commit vào bộ nhớ,
 * rồi dựng snapshot bằng `core-ts` (hàm nạp phải đồng bộ).
 */
async function snapshotOfCommit(
  client: PoolClient,
  repoId: number,
  commitHash: string,
): Promise<Snapshot> {
  const commitRow = await client.query<{ tree: string }>(
    'SELECT tree FROM commits WHERE repo_id = $1 AND hash = $2',
    [repoId, commitHash],
  );
  const tree = commitRow.rows[0]?.tree;
  if (tree === undefined) return emptySnapshot();

  // flatten chi can root/layer/bucket, khong can blob (P4-04b).
  const store = await loadTreeClosure(client, repoId, [tree], false);
  const loader: Loader = (hash) => store.get(hash);
  return snapshotOf(tree, loader);
}

/**
 * Tiện ích cho test git: dựng và nạp một commit hợp lệ vào repo.
 */

import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';

import { canonicalize, hashObject } from '@cadgit/core';

const PROPS = { color: 'aci:7', linetype: 'continuous', lineweight: 'default' };

/** Một object sẵn sàng gửi. */
export interface WireObject {
  readonly kind: 'blob' | 'tree' | 'commit';
  readonly body: string;
  readonly hash: string;
}

/** Dựng blob + bucket + layer tree + root cho một blob, rồi trả về các object. */
export function treeObjectsFor(
  blobHash: string | undefined,
  oid = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f',
): { objects: WireObject[]; rootHash: string } {
  const objects: WireObject[] = [];
  const bucketEntries: Array<[string, string]> = [];

  if (blobHash !== undefined) {
    const bucketBody = canonicalize({ objects: [[oid, blobHash]], t: 'bucket', v: 1 });
    const bucketHash = hashObject('tree', bucketBody);
    objects.push({ kind: 'tree', body: bucketBody, hash: bucketHash });
    bucketEntries.push(['3f', bucketHash]);
  }

  const layerBody = canonicalize({
    buckets: bucketEntries,
    name: 'A',
    props: PROPS,
    t: 'layer',
    v: 1,
  });
  const layerHash = hashObject('tree', layerBody);
  objects.push({ kind: 'tree', body: layerBody, hash: layerHash });

  const rootBody = canonicalize({ layers: [['A', layerHash]], t: 'root', v: 1 });
  const rootHash = hashObject('tree', rootBody);
  objects.push({ kind: 'tree', body: rootBody, hash: rootHash });

  return { objects, rootHash };
}

/** Nạp một commit (kèm cây của nó) vào repo. Trả về mã băm commit. */
export async function createCommit(
  app: Express,
  cookie: string,
  input: {
    readonly authorId: number;
    readonly authorName?: string;
    readonly parents: readonly string[];
    readonly message: string;
    readonly blobBody?: string;
    readonly blobHash?: string;
    readonly oid?: string;
  },
): Promise<string> {
  const objects: WireObject[] = [];
  let blobHash = input.blobHash;

  if (blobHash === undefined) {
    const body =
      input.blobBody ??
      canonicalize({
        geom: { position: [0, 0, 0] },
        props: { color: 'bylayer', linetype: 'bylayer', lineweight: 'bylayer' },
        type: 'Point',
        v: 1,
      });
    blobHash = hashObject('blob', body);
    objects.push({ kind: 'blob', body, hash: blobHash });
  }

  const tree = treeObjectsFor(blobHash, input.oid);
  objects.push(...tree.objects);

  const commitBody = canonicalize({
    author: { id: input.authorId, name: input.authorName ?? 'Chu' },
    message: input.message,
    parents: [...input.parents],
    time: '2026-10-16T09:00:00Z',
    tree: tree.rootHash,
    v: 1,
  });
  const commitHash = hashObject('commit', commitBody);
  objects.push({ kind: 'commit', body: commitBody, hash: commitHash });

  const response = await request(app)
    .post('/api/v1/repos/chu/repo/git/objects')
    .set('Cookie', cookie)
    .send({ objects });
  if (response.status !== 200) {
    throw new Error(`nap commit that bai: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return commitHash;
}

/** So dong `ref_log` cua mot ref. */
export async function refLogOf(pool: Pool, name: string): Promise<Array<Record<string, unknown>>> {
  const result = await pool.query<Record<string, unknown>>(
    'SELECT name, old, new, user_id, as_site_admin FROM ref_log WHERE name = $1 ORDER BY id',
    [name],
  );
  return result.rows;
}

/** So dong `events` cua mot repo. */
export async function eventsOf(pool: Pool): Promise<Array<Record<string, unknown>>> {
  const result = await pool.query<Record<string, unknown>>(
    'SELECT type, actor_id, ref, data FROM events ORDER BY id',
  );
  return result.rows;
}

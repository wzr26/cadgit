/**
 * Tổ tiên giữa các commit — `spec/protocol.md` §9.
 *
 * Dùng `generation` để **cắt tỉa**: không duyệt commit có `generation` nhỏ hơn
 * `generation(a)`.
 */

import type { Pool, PoolClient } from 'pg';

/** Generation của một commit (null nếu commit không có trong repo). */
export async function generationOf(
  client: Pool | PoolClient,
  repoId: number,
  commitHash: string,
): Promise<number | null> {
  const result = await client.query<{ generation: number }>(
    'SELECT generation FROM commits WHERE repo_id = $1 AND hash = $2',
    [repoId, commitHash],
  );
  return result.rows[0]?.generation ?? null;
}

/**
 * `a` có là tổ tiên của `b` không (bao gồm `a === b`).
 *
 * Commit `b` phải thuộc đúng repo; `a` cũng vậy.
 */
export async function isAncestor(
  client: Pool | PoolClient,
  repoId: number,
  a: string,
  b: string,
): Promise<boolean> {
  if (a === b) {
    return (await generationOf(client, repoId, a)) !== null;
  }

  const generationA = await generationOf(client, repoId, a);
  const generationB = await generationOf(client, repoId, b);
  if (generationA === null || generationB === null) return false;
  if (generationB < generationA) return false;

  const seen = new Set<string>();
  const stack: string[] = [b];
  while (stack.length > 0) {
    const hash = stack.pop();
    if (hash === undefined) break;
    if (hash === a) return true;
    if (seen.has(hash)) continue;
    seen.add(hash);
    const result = await client.query<{ parent: string; generation: number }>(
      'SELECT unnest(parents) AS parent, generation FROM commits WHERE repo_id = $1 AND hash = $2',
      [repoId, hash],
    );
    for (const row of result.rows) {
      // Cat tia: khong duyet commit co generation nho hon generation(a).
      if (row.generation < generationA) continue;
      stack.push(row.parent);
    }
  }
  return false;
}

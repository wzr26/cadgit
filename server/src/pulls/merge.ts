/**
 * Tính `mergeable` và thực hiện merge pull request trên server (P7-01).
 *
 * Mọi phép gộp đi qua `core-ts` (`mergeBase`, `mergeSnapshots`, `buildTree`),
 * mọi lần đẩy ref đi qua `updateRef` (CAS) trong cùng transaction với việc ghi
 * commit — không có đường nào sửa `refs` trực tiếp.
 */

import {
  buildTree,
  canonicalize,
  hashObject,
  parseCommitBody,
  isAncestor as coreIsAncestor,
  mergeBase as coreMergeBase,
  mergeSnapshots,
  type CommitGraph,
  type Conflict,
  type Snapshot,
} from '@cadgit/core';
import type { PoolClient } from 'pg';

import { ApiError } from '../http/errors.js';
import { assertTreeInvariants, computeGeneration, loadTreeClosure, snapshotOf, writeChanges } from '../git/commitIngest.js';
import { writeEvent } from '../git/events.js';
import { updateRef } from '../git/refs.js';
import { storeObject } from '../git/objectStore.js';
import { toApiError } from '../git/validate.js';

/** Một nhánh đã giải thành commit + cây. */
export interface BranchHead {
  readonly commit: string;
  readonly tree: string;
  readonly refName: string;
}

/** Giải một nhánh (không nhận hash) trong repo. */
export async function resolveBranch(
  client: PoolClient,
  repoId: number,
  ref: string,
): Promise<BranchHead> {
  const refName = ref.startsWith('refs/') ? ref : `refs/heads/${ref}`;
  if (!refName.startsWith('refs/heads/') || refName === 'refs/heads/') {
    throw new ApiError(404, 'not_found', 'Không tìm thấy nhánh.', { ref });
  }
  const result = await client.query<{ commit_hash: string; tree: string }>(
    `SELECT r.commit_hash, c.tree
       FROM refs r
       JOIN commits c ON c.repo_id = r.repo_id AND c.hash = r.commit_hash
      WHERE r.repo_id = $1 AND r.name = $2`,
    [repoId, refName],
  );
  const row = result.rows[0];
  if (row === undefined) {
    throw new ApiError(404, 'not_found', 'Không tìm thấy nhánh.', { ref });
  }
  return { commit: row.commit_hash, tree: row.tree, refName };
}

interface CommitInfo {
  readonly tree: string;
  readonly parents: readonly string[];
  readonly generation: number;
}

/** Nạp commit và mọi tổ tiên của chúng trong một truy vấn. */
async function loadCommitGraph(
  client: PoolClient,
  repoId: number,
  roots: readonly string[],
): Promise<Map<string, CommitInfo>> {
  const result = await client.query<{
    hash: string;
    tree: string;
    parents: string[];
    generation: number;
  }>(
    `WITH RECURSIVE walk(hash) AS (
       SELECT unnest($2::text[])
       UNION
       SELECT unnest(c.parents)
         FROM commits c
         JOIN walk w ON c.hash = w.hash
        WHERE c.repo_id = $1
     )
     SELECT c.hash, c.tree, c.parents, c.generation
       FROM commits c
      WHERE c.repo_id = $1 AND c.hash IN (SELECT hash FROM walk)`,
    [repoId, [...roots]],
  );
  return new Map(
    result.rows.map((row) => [
      row.hash,
      { tree: row.tree, parents: row.parents ?? [], generation: row.generation },
    ]),
  );
}

function ancestorsOf(root: string, graph: CommitGraph): Set<string> {
  const seen = new Set<string>();
  const queue = [root];
  while (queue.length > 0) {
    const hash = queue.shift();
    if (hash === undefined || seen.has(hash)) continue;
    seen.add(hash);
    for (const parent of graph.parents(hash)) queue.push(parent);
  }
  return seen;
}

/** Dựng snapshot từ cây gốc của commit bằng `core-ts`. */
async function snapshotAt(
  client: PoolClient,
  repoId: number,
  tree: string,
): Promise<Snapshot> {
  const store = await loadTreeClosure(client, repoId, [tree], false);
  return snapshotOf(tree, (hash) => store.get(hash));
}

/** Kết quả tính toán trước khi merge. */
export interface MergePlan {
  readonly ahead: number;
  readonly behind: number;
  readonly mergeBase: string | null;
  readonly upToDate: boolean;
  readonly fastForward: boolean;
  readonly conflicts: readonly Conflict[];
  readonly baseSnapshot: Snapshot;
  readonly mergedSnapshot: Snapshot;
}

/**
 * Tính `mergeable`, ahead/behind và snapshot kết quả.
 *
 * `ours` = đầu nhánh base, `theirs` = đầu nhánh head, base = merge-base của
 * hai lịch sử (`spec/protocol.md` §6.7–6.8).
 */
export async function planMerge(
  client: PoolClient,
  repoId: number,
  base: BranchHead,
  head: BranchHead,
): Promise<MergePlan> {
  try {
    const commits = await loadCommitGraph(client, repoId, [base.commit, head.commit]);
    const graph: CommitGraph = {
      parents: (hash: string) => [...(commits.get(hash)?.parents ?? [])],
    };
    const baseAncestors = ancestorsOf(base.commit, graph);
    const headAncestors = ancestorsOf(head.commit, graph);

    let ahead = 0;
    let behind = 0;
    for (const hash of headAncestors) if (!baseAncestors.has(hash)) ahead += 1;
    for (const hash of baseAncestors) if (!headAncestors.has(hash)) behind += 1;

    const baseSnapshot = await snapshotAt(client, repoId, base.tree);

    // head đã nằm trong base → không cần làm gì.
    if (coreIsAncestor(head.commit, base.commit, graph)) {
      return {
        ahead,
        behind,
        mergeBase: head.commit,
        upToDate: true,
        fastForward: false,
        conflicts: [],
        baseSnapshot,
        mergedSnapshot: baseSnapshot,
      };
    }

    // Fast-forward: base là tổ tiên của head.
    if (coreIsAncestor(base.commit, head.commit, graph)) {
      return {
        ahead,
        behind,
        mergeBase: base.commit,
        upToDate: false,
        fastForward: true,
        conflicts: [],
        baseSnapshot,
        mergedSnapshot: await snapshotAt(client, repoId, head.tree),
      };
    }

    const mergeBaseHash = coreMergeBase(base.commit, head.commit, graph);
    const baseTree = mergeBaseHash === null ? null : (commits.get(mergeBaseHash)?.tree ?? null);
    const commonSnapshot =
      baseTree === null
        ? { layers: {}, objects: {} }
        : await snapshotAt(client, repoId, baseTree);
    const oursSnapshot = baseSnapshot;
    const theirsSnapshot = await snapshotAt(client, repoId, head.tree);
    const result = mergeSnapshots(commonSnapshot, oursSnapshot, theirsSnapshot);

    return {
      ahead,
      behind,
      mergeBase: mergeBaseHash,
      upToDate: false,
      fastForward: false,
      conflicts: result.conflicts,
      baseSnapshot: oursSnapshot,
      mergedSnapshot: result.merged,
    };
  } catch (error) {
    throw toApiError(error);
  }
}

/** Thông tin để thực hiện merge. */
export interface ExecuteMergeInput {
  readonly repoId: number;
  readonly number: number;
  readonly head: string;
  readonly base: string;
  readonly defaultBranch: string;
  readonly plan: MergePlan;
  readonly baseHead: BranchHead;
  readonly headHead: BranchHead;
  readonly userId: number;
  readonly userName: string;
  readonly asSiteAdmin: boolean;
}

/**
 * Đẩy ref hoặc tạo commit merge (hai cha) rồi đẩy qua CAS. Trả về hash mới của
 * nhánh base.
 */
export async function executeMerge(
  client: PoolClient,
  input: ExecuteMergeInput,
): Promise<{ mergeCommit: string; fastForward: boolean }> {
  const ref = `refs/heads/${input.base}`;
  // viaPullMerge: đường merge PR được phép đi qua quy tắc bảo vệ nhánh (P7-03).
  const cas = {
    ref,
    old: input.baseHead.commit,
    userId: input.userId,
    asSiteAdmin: input.asSiteAdmin,
    viaPullMerge: true,
  };

  if (input.plan.fastForward) {
    const result = await updateRef(client, input.repoId, input.defaultBranch, {
      ...cas,
      new: input.headHead.commit,
    });
    const mergeCommit = result.commit ?? input.headHead.commit;
    await writeEvent(client, {
      repoId: input.repoId,
      type: 'pull_merge',
      actorId: input.userId,
      ref,
      data: {
        number: input.number,
        head: input.head,
        base: input.base,
        mergeCommit,
        fastForward: true,
      },
    });
    return { mergeCommit, fastForward: true };
  }

  const built = buildTree(input.plan.mergedSnapshot);
  for (const object of built.objects) {
    await storeObject(client, input.repoId, {
      hash: object.hash,
      kind: 'tree',
      body: object.body,
    });
  }

  const time = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const commitBody = canonicalize({
    author: { id: input.userId, name: input.userName },
    message: `Merge pull request #${input.number} from ${input.head}`,
    parents: [input.baseHead.commit, input.headHead.commit],
    time,
    tree: built.root,
    v: 1,
  });
  const mergeCommit = hashObject('commit', commitBody);
  // Cùng đường kiểm tra như commit từ client (review P7-01 mục 1): thân không hợp lệ thì ném lỗi, không ghi.
  const parsed = parseCommitBody(commitBody);
  if (parsed.parents.length !== 2) throw new Error('commit merge phai co dung 2 cha');
  await storeObject(client, input.repoId, {
    hash: mergeCommit,
    kind: 'commit',
    body: commitBody,
  });

  const generation = await computeGeneration(client, input.repoId, [
    input.baseHead.commit,
    input.headHead.commit,
  ]);
  await client.query(
    `INSERT INTO commits
       (repo_id, hash, tree, parents, author_id, author_name, message, authored_at,
        pushed_by, pushed_at, generation)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10)
     ON CONFLICT (repo_id, hash) DO NOTHING`,
    [
      input.repoId,
      mergeCommit,
      built.root,
      [input.baseHead.commit, input.headHead.commit],
      input.userId,
      input.userName,
      `Merge pull request #${input.number} from ${input.head}`,
      time,
      input.userId,
      generation,
    ],
  );

  await assertTreeInvariants(client, input.repoId, input.baseHead.tree, built.root);
  await writeChanges(
    client,
    input.repoId,
    mergeCommit,
    input.plan.baseSnapshot,
    input.plan.mergedSnapshot,
    input.userId,
  );

  await updateRef(client, input.repoId, input.defaultBranch, { ...cas, new: mergeCommit });

  await writeEvent(client, {
    repoId: input.repoId,
    type: 'pull_merge',
    actorId: input.userId,
    ref,
    data: {
      number: input.number,
      head: input.head,
      base: input.base,
      mergeCommit,
      fastForward: false,
    },
  });

  return { mergeCommit, fastForward: false };
}

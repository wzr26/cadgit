/**
 * Đồ thị commit: tổ tiên, generation, merge base (`spec/protocol.md` §6.7 và §9).
 *
 * ```
 * generation(c) = 0            nếu c không có cha
 *              = 1 + max(generation(p))   với p là các cha
 * ```
 *
 * `mergeBase(a, b)` chọn trong tập tổ tiên chung phần tử có `generation` **lớn
 * nhất**; hòa thì chọn **hash nhỏ nhất theo thứ tự byte**. Không có tổ tiên
 * chung thì trả `null` (dùng snapshot rỗng làm base).
 */

import { compareCodePoints } from './canonical.js';

/** Đồ thị commit: hàm trả về danh sách cha của một commit. */
export interface CommitGraph {
  parents(hash: string): string[];
}

/**
 * `generation` của một commit.
 *
 * Duyệt bằng stack (không đệ quy) để không vỡ ngăn xếp khi lịch sử dài.
 */
export function generation(commit: string, graph: CommitGraph): number {
  const memo = new Map<string, number>();
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [commit];

  while (stack.length > 0) {
    const hash = stack[stack.length - 1];
    if (hash === undefined) break;

    if (state.get(hash) === 'done') {
      stack.pop();
      continue;
    }

    const parents = graph.parents(hash);
    const pending = parents.filter((parent) => state.get(parent) !== 'done');

    if (pending.length === 0) {
      let best = 0;
      for (const parent of parents) {
        const parentGeneration = memo.get(parent) ?? 0;
        if (parentGeneration + 1 > best) best = parentGeneration + 1;
      }
      memo.set(hash, best);
      state.set(hash, 'done');
      stack.pop();
      continue;
    }

    state.set(hash, 'visiting');
    for (const parent of pending) {
      if (state.get(parent) !== 'visiting') stack.push(parent);
    }
  }

  return memo.get(commit) ?? 0;
}

/**
 * `a` có là tổ tiên của `b` không (`spec/protocol.md` §9).
 *
 * Có thể cắt tỉa: không duyệt commit có `generation` nhỏ hơn `generation(a)`.
 */
export function isAncestor(a: string, b: string, graph: CommitGraph): boolean {
  if (a === b) return true;

  const generationA = generation(a, graph);
  const seen = new Set<string>();
  const stack: string[] = [b];

  while (stack.length > 0) {
    const hash = stack.pop();
    if (hash === undefined) break;
    if (hash === a) return true;
    if (seen.has(hash)) continue;
    seen.add(hash);
    if (generation(hash, graph) < generationA) continue;
    for (const parent of graph.parents(hash)) stack.push(parent);
  }

  return false;
}

/** Tập mọi tổ tiên của một commit, kể cả chính nó. */
export function ancestors(commit: string, graph: CommitGraph): Set<string> {
  const result = new Set<string>();
  const stack: string[] = [commit];

  while (stack.length > 0) {
    const hash = stack.pop();
    if (hash === undefined) break;
    if (result.has(hash)) continue;
    result.add(hash);
    for (const parent of graph.parents(hash)) stack.push(parent);
  }

  return result;
}

/**
 * Tổ tiên chung gần nhất của `a` và `b` (`spec/protocol.md` §6.7).
 *
 * Chọn phần tử có `generation` lớn nhất; hòa thì chọn hash nhỏ nhất theo thứ tự
 * byte. Không có tổ tiên chung thì `null`.
 */
export function mergeBase(a: string, b: string, graph: CommitGraph): string | null {
  const ancestorsA = ancestors(a, graph);
  const ancestorsB = ancestors(b, graph);

  let best: string | null = null;
  let bestGeneration = -1;

  for (const hash of ancestorsA) {
    if (!ancestorsB.has(hash)) continue;
    const candidate = generation(hash, graph);
    if (
      candidate > bestGeneration ||
      (candidate === bestGeneration && best !== null && compareCodePoints(hash, best) < 0)
    ) {
      best = hash;
      bestGeneration = candidate;
    }
  }

  return best;
}

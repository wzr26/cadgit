/**
 * Gán làn cho đồ thị commit (danh sách commit đã theo thứ tự của server:
 * `generation DESC, hash DESC`, con đứng trước cha).
 *
 * Quy tắc: commit lấy làn đang giữ hash của nó, nếu không thì ô trống đầu
 * tiên; cha thứ nhất nối tiếp làn của commit, các cha khác lấy ô trống
 * (hoặc làn đang giữ cha đó nếu đã có, khi hai nhánh chập lại). Cạnh nối
 * đúng `parents` theo thứ tự (merge: `parents[0]` là ours).
 */
export interface GraphCommit {
  hash: string;
  parents: string[];
}

export interface GraphEdge {
  fromLane: number;
  toLane: number;
  fromRow: number;
  toRow: number;
}

export interface GraphLayout {
  lanes: Map<string, number>;
  edges: GraphEdge[];
  maxLane: number;
}

interface PendingEdge {
  fromLane: number;
  fromRow: number;
  parent: string;
}

export function layoutGraph(commits: GraphCommit[]): GraphLayout {
  const lanes = new Map<string, number>();
  const rowOf = new Map<string, number>();
  const active: Array<string | null> = [];
  const pending: PendingEdge[] = [];

  function freeSlot(): number {
    const free = active.indexOf(null);
    if (free !== -1) return free;
    active.push(null);
    return active.length - 1;
  }

  function laneOf(hash: string): number | null {
    const lane = active.indexOf(hash);
    return lane === -1 ? null : lane;
  }

  commits.forEach((commit, row) => {
    let lane = laneOf(commit.hash);
    if (lane === null) lane = freeSlot();
    lanes.set(commit.hash, lane);
    rowOf.set(commit.hash, row);
    active[lane] = null;

    commit.parents.forEach((parent, index) => {
      pending.push({fromLane: lane as number, fromRow: row, parent});
      const existing = laneOf(parent);
      if (existing !== null) return;
      if (index === 0) {
        active[lane as number] = parent;
      } else {
        active[freeSlot()] = parent;
      }
    });
  });

  const edges: GraphEdge[] = [];
  for (const item of pending) {
    const toLane = lanes.get(item.parent);
    const toRow = rowOf.get(item.parent);
    // Cha chưa nạp (phân trang) thì bỏ cạnh: làn kết thúc ở đây, không bịa.
    if (toLane === undefined || toRow === undefined) continue;
    edges.push({fromLane: item.fromLane, toLane, fromRow: item.fromRow, toRow});
  }

  return {lanes, edges, maxLane: active.length - 1};
}

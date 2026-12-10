import {useMemo} from 'react';

import type {GraphCommit, GraphEdge} from '../lib/layoutGraph';
import {layoutGraph} from '../lib/layoutGraph';

export const ROW_HEIGHT = 64;
export const LANE_WIDTH = 14;

/**
 * Đồ thị nhánh một cột lề trái (P6-03): chấm theo làn, cạnh cha–con, merge
 * cong hai cạnh. Hàng cao cố định để khớp dòng commit. Làn tính trên TOÀN
 * danh sách đã nạp (kể cả khi chia nhóm ngày) để các nhóm thẳng hàng; cạnh
 * thò ra ngoài nhóm vẽ cụt (stub).
 */
export function CommitGraph({commits}: {commits: GraphCommit[]}) {
  const layout = useMemo(() => layoutGraph(commits), [commits]);
  return (
    <CommitGraphSlice
      rows={commits.map((commit, index) => ({...commit, row: index}))}
      lanes={layout.lanes}
      edges={layout.edges}
      maxLane={layout.maxLane}
    />
  );
}

export interface GraphRow extends GraphCommit {
  row: number;
}

export function CommitGraphSlice({
  rows,
  lanes,
  edges,
  maxLane,
}: {
  rows: GraphRow[];
  lanes: Map<string, number>;
  edges: GraphEdge[];
  maxLane: number;
}) {
  const width = (maxLane + 1) * LANE_WIDTH + 8;
  const height = rows.length * ROW_HEIGHT;
  const baseRow = rows.length === 0 ? 0 : (rows[0]?.row ?? 0);

  function x(lane: number): number {
    return lane * LANE_WIDTH + 7;
  }
  function localY(row: number): number {
    return (row - baseRow) * ROW_HEIGHT + ROW_HEIGHT / 2;
  }

  function edgePath(x1: number, y1: number, x2: number, y2: number): string {
    if (x1 === x2) return `M ${x1} ${y1} L ${x2} ${y2}`;
    const midY = (y1 + y2) / 2;
    return `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
  }

  const last = baseRow + rows.length - 1;
  const paths: string[] = [];
  for (const edge of edges) {
    const fromInside = edge.fromRow >= baseRow && edge.fromRow <= last;
    const toInside = edge.toRow >= baseRow && edge.toRow <= last;
    if (fromInside && toInside) {
      paths.push(edgePath(x(edge.fromLane), localY(edge.fromRow), x(edge.toLane), localY(edge.toRow)));
    } else if (fromInside) {
      paths.push(edgePath(x(edge.fromLane), localY(edge.fromRow), x(edge.fromLane), height));
    } else if (toInside) {
      paths.push(edgePath(x(edge.toLane), 0, x(edge.toLane), localY(edge.toRow)));
    }
  }

  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label="Đồ thị nhánh commit"
      style={{display: 'block', flexShrink: 0}}
    >
      {paths.map((d, index) => (
        <path key={index} d={d} fill="none" style={{stroke: 'var(--fgColor-muted)'}} strokeWidth={2} />
      ))}
      {rows.map(item => {
        const lane = lanes.get(item.hash) ?? 0;
        const isMerge = item.parents.length === 2;
        return (
          <g key={item.hash}>
            <circle
              cx={x(lane)}
              cy={localY(item.row)}
              r={isMerge ? 5 : 4}
              style={{fill: 'var(--bgColor-default)', stroke: 'var(--fgColor-default)'}}
              strokeWidth={2}
            />
            {isMerge ? (
              <circle cx={x(lane)} cy={localY(item.row)} r={1.6} style={{fill: 'var(--fgColor-default)'}} />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

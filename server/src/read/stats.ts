/**
 * Số liệu repo — `GET …/stats` (P6-10).
 *
 * Số liệu cho cột "Giới thiệu" của tab "Bản vẽ": số commit đi tới được từ
 * head, số nhánh, số layer, số object, tỉ lệ kiểu entity, người đóng góp.
 *
 * Nhanh khi máy rảnh (repo 10.000 object, 2.000 commit dưới 500 ms): đếm
 * commit và người đóng góp bằng truy vấn tổng hợp trên tập tổ tiên, đếm
 * kiểu entity bằng một truy vấn `ANY` rồi phân loại trong JS. Không đọc từng
 * blob riêng lẻ.
 */

import type { Pool } from 'pg';

import { ANCESTORS_CTE_ONE, type UserRefOut } from './summary.js';
import { resolveRef } from './resolveRef.js';
import { snapshotOf } from './snapshotCache.js';

/** Một kiểu entity và số object ở head (`spec/openapi.yaml` — `RepoStats.objectTypes`). */
export interface ObjectTypeCount {
  readonly type: string;
  readonly count: number;
}

/** Một người đóng góp (`spec/openapi.yaml` — `RepoStats.contributors`). */
export interface ContributorEntry {
  readonly user: UserRefOut;
  readonly commitCount: number;
}

/** Số liệu repo (`spec/openapi.yaml` — `RepoStats`). */
export interface RepoStatsOut {
  readonly ref: string;
  readonly head: string | null;
  readonly commitCount: number;
  readonly branchCount: number;
  readonly layerCount: number;
  readonly objectCount: number;
  readonly objectTypes: ObjectTypeCount[];
  readonly contributors: ContributorEntry[];
}

/** Số liệu của repo rỗng (chưa có commit nào). */
function emptyStats(ref: string): RepoStatsOut {
  return {
    ref,
    head: null,
    commitCount: 0,
    branchCount: 0,
    layerCount: 0,
    objectCount: 0,
    objectTypes: [],
    contributors: [],
  };
}

/** Lấy số liệu repo cho một ref (mặc định là nhánh mặc định). */
export async function repoStats(
  pool: Pool,
  repoId: number,
  defaultBranch: string,
  ref: string | undefined,
): Promise<RepoStatsOut> {
  const wanted = ref ?? defaultBranch;
  const timing = process.env.CADGIT_STATS_TIMING === '1';
  const t0 = Date.now();
  let last = t0;
  const mark = (label: string): void => {
    if (!timing) return;
    const now = Date.now();
    console.log(`[stats-timing] ${label} ${now - last} ms`);
    last = now;
  };
  const refCount = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM refs WHERE repo_id = $1',
    [repoId],
  );
  mark('refs');
  const branchCount = Number(refCount.rows[0]?.count ?? '0');
  if (branchCount === 0) return emptyStats(wanted);

  const resolved = await resolveRef(pool, repoId, ref, defaultBranch);
  mark('resolve');
  const head = resolved.commit;

  // Một lần duyệt tổ tiên; tách khỏi truy vấn tác giả để planner dùng
  // `commits_hash_idx` cho vòng đệ quy (P6-10a). Gộp một câu thì planner chọn
  // bitmap scan trên repo_id và đọc lại 2.000 commit mỗi vòng (~400 ms).
  const ancestors = await pool.query<{ hash: string }>(
    `${ANCESTORS_CTE_ONE} SELECT hash FROM anc`,
    [repoId, head],
  );
  const ancestorHashes = ancestors.rows.map((row) => row.hash);
  mark('ancestors');
  const commitCount = ancestorHashes.length;
  let countedRows: Array<{
    author_id: number;
    author_name: string;
    login: string | null;
    count: string;
  }> = [];
  if (ancestorHashes.length > 0) {
    const result = await pool.query<{
      author_id: number;
      author_name: string;
      login: string | null;
      count: string;
    }>(
      `SELECT c.author_id, c.author_name, au.login::text AS login, COUNT(*)::text AS count
         FROM commits c
         LEFT JOIN accounts au ON au.id = c.author_id
        WHERE c.repo_id = $1 AND c.hash = ANY($2::text[])
        GROUP BY c.author_id, c.author_name, au.login
        ORDER BY COUNT(*) DESC, c.author_name ASC, c.author_id ASC
        LIMIT 10`,
      [repoId, ancestorHashes],
    );
    countedRows = result.rows;
  }
  mark('authors');
  const contributors: ContributorEntry[] = countedRows.map((row) => ({
    user: { id: row.author_id, name: row.author_name, login: row.login },
    commitCount: Number(row.count),
  }));
  const snapshot = await snapshotOf(pool, repoId, resolved.tree);
  mark('snapshot');
  const entries = Object.values(snapshot.objects);
  const layerCount = Object.keys(snapshot.layers).length;
  const objectCount = entries.length;
  // P6-10a: snapshot đã đếm kiểu entity lúc nạp (cache theo root), không đọc
  // lại 10.000 thân blob ở mỗi request.
  const objectTypes: ObjectTypeCount[] = snapshot.objectTypes.map((entry) => ({
    type: entry.type,
    count: entry.count,
  }));

  return {
    ref: wanted,
    head,
    commitCount,
    branchCount,
    layerCount,
    objectCount,
    objectTypes,
    contributors,
  };
}

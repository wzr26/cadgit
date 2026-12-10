/**
 * Truy vấn `branch_protections` (P7-03).
 */

import type { Pool, PoolClient } from 'pg';

import type { ProtectionRule } from './rules.js';

/** Quy tắc dạng thân API (`BranchProtection` trong spec/openapi.yaml, kèm pattern). */
export interface BranchProtectionBody {
  readonly pattern: string;
  readonly requirePullRequest: boolean;
  readonly requiredApprovals: number;
}

interface RuleRow {
  pattern: string;
  require_pull_request: boolean;
  required_approvals: number;
}

function toRule(row: RuleRow): ProtectionRule {
  return {
    pattern: row.pattern,
    requirePullRequest: row.require_pull_request,
    requiredApprovals: row.required_approvals,
  };
}

/** Mọi quy tắc của một repo, theo mẫu. */
export async function listRules(client: Pool | PoolClient, repoId: number): Promise<ProtectionRule[]> {
  const result = await client.query<RuleRow>(
    'SELECT pattern, require_pull_request, required_approvals FROM branch_protections WHERE repo_id = $1 ORDER BY pattern',
    [repoId],
  );
  return result.rows.map(toRule);
}

/** Một quy tắc theo đúng mẫu. */
export async function findRule(
  client: Pool | PoolClient,
  repoId: number,
  pattern: string,
): Promise<ProtectionRule | undefined> {
  const result = await client.query<RuleRow>(
    'SELECT pattern, require_pull_request, required_approvals FROM branch_protections WHERE repo_id = $1 AND pattern = $2',
    [repoId, pattern],
  );
  const row = result.rows[0];
  return row === undefined ? undefined : toRule(row);
}

/** Tạo hoặc thay quy tắc theo mẫu. */
export async function upsertRule(
  client: Pool | PoolClient,
  repoId: number,
  rule: BranchProtectionBody,
): Promise<void> {
  await client.query(
    `INSERT INTO branch_protections (repo_id, pattern, require_pull_request, required_approvals)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (repo_id, pattern) DO UPDATE
       SET require_pull_request = EXCLUDED.require_pull_request,
           required_approvals = EXCLUDED.required_approvals,
           updated_at = now()`,
    [repoId, rule.pattern, rule.requirePullRequest, rule.requiredApprovals],
  );
}

/** Bỏ quy tắc; trả về `true` nếu có dòng bị xóa. */
export async function deleteRule(client: Pool | PoolClient, repoId: number, pattern: string): Promise<boolean> {
  const result = await client.query(
    'DELETE FROM branch_protections WHERE repo_id = $1 AND pattern = $2',
    [repoId, pattern],
  );
  return (result.rowCount ?? 0) > 0;
}

import {describe, expect, it} from 'vitest';

import {patternMatches, protectionNote, ruleFor, type BranchRule} from './lib/branchProtection';

describe('quy tac bao ve nhanh (P7-03, giao dien)', () => {
  it('ten day du va mau * cuoi', () => {
    expect(patternMatches('main', 'main')).toBe(true);
    expect(patternMatches('main', 'main2')).toBe(false);
    expect(patternMatches('release/*', 'release/1.0')).toBe(true);
    expect(patternMatches('release/*', 'release')).toBe(false);
  });

  it('quy tac cu the thang mau; mau dai tien to thang mau ngan', () => {
    const rules: BranchRule[] = [
      {pattern: '*', requirePullRequest: true, requiredApprovals: 0},
      {pattern: 'release/*', requirePullRequest: false, requiredApprovals: 0},
      {pattern: 'release/1.*', requirePullRequest: true, requiredApprovals: 2},
      {pattern: 'release/1.0', requirePullRequest: false, requiredApprovals: 0},
    ];
    expect(ruleFor(rules, 'release/1.0')?.pattern).toBe('release/1.0');
    expect(ruleFor(rules, 'release/1.2')?.pattern).toBe('release/1.*');
    expect(ruleFor(rules, 'release/2.0')?.pattern).toBe('release/*');
    expect(ruleFor(rules, 'feature/x')?.pattern).toBe('*');
  });

  it('thong diep bao ve: nhanh khong co quy tac thi khong co ghi chu', () => {
    expect(protectionNote(undefined)).toBeNull();
    expect(protectionNote({pattern: 'main', requirePullRequest: true, requiredApprovals: 0})).toContain('pull request');
    expect(protectionNote({pattern: 'main', requirePullRequest: false, requiredApprovals: 2})).toContain('duyệt');
  });
});

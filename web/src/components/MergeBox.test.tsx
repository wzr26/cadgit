import {screen} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import type {Pull} from '../api/client';
import {ApiError} from '../api/client';
import {MergeBox, conflictListOf} from './MergeBox';
import {mockFetch, renderWithProviders} from '../testing';

const OID = '3f2a9c10-7b1e-4d2a-9c55-0a1b2c3d4e5f';

function pullOf(overrides: Partial<Pull>): Pull {
  return {
    number: 1,
    title: 'PR thử',
    body: '',
    state: 'open',
    head: 'feature',
    base: 'main',
    author: {id: 2, name: 'Bob', login: 'bob'},
    createdAt: '2026-11-25T01:00:00.000Z',
    mergeable: true,
    mergeCommit: null,
    ...overrides,
  } as Pull;
}

function renderBox(pull: Pull, canWrite: boolean) {
  mockFetch([{match: url => url.includes('/branch-protection'), status: 200, body: []}]);
  return renderWithProviders(
    <MergeBox owner="chu" repo="repo" pull={pull} canWrite={canWrite} canClose={false} />,
  );
}

function mergeButton() {
  return screen.getByRole('button', {name: 'Merge pull request'});
}

describe('MergeBox (P7-02a)', () => {
  it('mergeable = true nhưng không có quyền Write: nút merge khóa và có lý do', async () => {
    renderBox(pullOf({mergeable: true}), false);
    expect(screen.getByRole('heading', {name: /Có thể merge/})).toBeInTheDocument();
    expect(mergeButton()).toBeDisabled();
    expect(screen.getByText('Cần quyền Write để merge pull request này.')).toBeInTheDocument();
  });

  it('mergeable = true và có quyền Write: nút merge bật', async () => {
    renderBox(pullOf({mergeable: true}), true);
    expect(mergeButton()).toBeEnabled();
    expect(screen.queryByText('Cần quyền Write để merge pull request này.')).toBeNull();
  });

  it('mergeable = false: nút khóa dù có quyền Write, và hiện danh sách xung đột có link tới object', async () => {
    renderBox(
      pullOf({
        mergeable: false,
        conflicts: [
          {oid: OID, layer: 'DUONG', kind: 'edit-edit'},
          {oid: null, layer: 'TEXT', kind: 'layer-props'},
        ],
      }),
      true,
    );
    expect(screen.getByRole('heading', {name: /Có xung đột/})).toBeInTheDocument();
    expect(mergeButton()).toBeDisabled();
    const list = screen.getByRole('list', {name: 'Object xung đột'});
    expect(list).toBeInTheDocument();
    expect(screen.getByRole('link', {name: OID})).toHaveAttribute('href', `/chu/repo/object/${OID}`);
    expect(screen.getByText('Xung đột thuộc tính layer')).toBeInTheDocument();
  });

  it('mergeable = null: hiện "Chưa xác định" và không khẳng định được merge', async () => {
    renderBox(pullOf({mergeable: null}), true);
    expect(screen.getByRole('heading', {name: /Chưa xác định có merge được không/})).toBeInTheDocument();
    expect(screen.queryByRole('heading', {name: /Có thể merge/})).toBeNull();
    expect(mergeButton()).toBeDisabled();
  });
});

describe('conflictListOf (P7-02a)', () => {
  it('lấy danh sách từ PR khi mergeable = false; không dùng khi mergeable khác false', () => {
    const conflicts = [{oid: OID, layer: null, kind: 'edit-edit'}];
    expect(conflictListOf({mergeable: false, conflicts}, undefined).items).toEqual(conflicts);
    expect(conflictListOf({mergeable: true, conflicts}, undefined).items).toEqual([]);
    expect(conflictListOf({mergeable: null, conflicts}, undefined).items).toEqual([]);
    expect(conflictListOf({mergeable: false}, undefined)).toEqual({items: [], count: 0});
  });

  it('lỗi 409 merge_conflict ưu tiên danh sách của lỗi', () => {
    const error = new ApiError(409, 'merge_conflict', 'Xung đột.', null, {
      conflicts: [{oid: OID, layer: null, kind: 'edit-edit'}],
      count: 60,
    });
    const result = conflictListOf({mergeable: false, conflicts: []}, error);
    expect(result.items).toHaveLength(1);
    expect(result.count).toBe(60);
  });
});

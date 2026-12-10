import {describe, expect, it} from 'vitest';

import {groupByDay} from './lib/groupByDay';
import {changePresentation} from './lib/diffStyle';
import {layoutGraph} from './lib/layoutGraph';

describe('layoutGraph', () => {
  it('rong', () => {
    expect(layoutGraph([])).toEqual({lanes: new Map(), edges: [], maxLane: -1});
  });

  it('mot commit goc', () => {
    const layout = layoutGraph([{hash: 'r', parents: []}]);
    expect(layout.lanes.get('r')).toBe(0);
    expect(layout.edges).toEqual([]);
    expect(layout.maxLane).toBe(0);
  });

  it('duong thang 3 commit', () => {
    const layout = layoutGraph([
      {hash: 'c', parents: ['b']},
      {hash: 'b', parents: ['a']},
      {hash: 'a', parents: []},
    ]);
    expect([layout.lanes.get('c'), layout.lanes.get('b'), layout.lanes.get('a')]).toEqual([0, 0, 0]);
    expect(layout.edges).toEqual([
      {fromLane: 0, toLane: 0, fromRow: 0, toRow: 1},
      {fromLane: 0, toLane: 0, fromRow: 1, toRow: 2},
    ]);
  });

  it('re nhanh roi merge: cha thu nhat noi lan, cha thu hai mo lan moi', () => {
    const layout = layoutGraph([
      {hash: 'm', parents: ['main1', 'b1']},
      {hash: 'main1', parents: ['root']},
      {hash: 'b1', parents: ['root']},
      {hash: 'root', parents: []},
    ]);
    expect(layout.lanes.get('m')).toBe(0);
    expect(layout.lanes.get('main1')).toBe(0);
    expect(layout.lanes.get('b1')).toBe(1);
    expect(layout.lanes.get('root')).toBe(0);
    expect(layout.edges).toEqual([
      {fromLane: 0, toLane: 0, fromRow: 0, toRow: 1},
      {fromLane: 0, toLane: 1, fromRow: 0, toRow: 2},
      {fromLane: 0, toLane: 0, fromRow: 1, toRow: 3},
      {fromLane: 1, toLane: 0, fromRow: 2, toRow: 3},
    ]);
    expect(layout.maxLane).toBe(1);
  });

  it('hai nhanh song song khong merge', () => {
    const layout = layoutGraph([
      {hash: 'a', parents: ['root']},
      {hash: 'b', parents: ['root']},
      {hash: 'root', parents: []},
    ]);
    expect(layout.lanes.get('a')).toBe(0);
    expect(layout.lanes.get('b')).toBe(1);
    expect(layout.edges).toEqual([
      {fromLane: 0, toLane: 0, fromRow: 0, toRow: 2},
      {fromLane: 1, toLane: 0, fromRow: 1, toRow: 2},
    ]);
  });

  it('tai su dung lan sau khi nhanh ket thuc', () => {
    const layout = layoutGraph([
      {hash: 'b2', parents: ['b1']},
      {hash: 'b1', parents: ['root']},
      {hash: 'c1', parents: ['root']},
      {hash: 'root', parents: []},
    ]);
    expect(layout.lanes.get('c1')).toBe(1);
    expect(layout.lanes.get('root')).toBe(0);
    expect(layout.maxLane).toBe(1);
  });

  it('hai goc roi rac', () => {
    const layout = layoutGraph([
      {hash: 'r1', parents: []},
      {hash: 'r2', parents: []},
    ]);
    expect(layout.lanes.get('r1')).toBe(0);
    expect(layout.lanes.get('r2')).toBe(0);
    expect(layout.edges).toEqual([]);
  });

  it('criss-cross don gian: merge cua merge', () => {
    const layout = layoutGraph([
      {hash: 'm2', parents: ['m1', 'x']},
      {hash: 'm1', parents: ['a', 'b']},
      {hash: 'x', parents: ['a']},
      {hash: 'b', parents: ['root']},
      {hash: 'a', parents: ['root']},
      {hash: 'root', parents: []},
    ]);
    expect(layout.lanes.get('m2')).toBe(0);
    expect(layout.lanes.get('m1')).toBe(0);
    expect(layout.lanes.get('x')).toBe(1);
    expect(layout.lanes.get('b')).toBe(2);
    expect(layout.lanes.get('a')).toBe(0);
    expect(layout.lanes.get('root')).toBe(2);
    const pairs = layout.edges.map(e => `${e.fromLane}${e.toLane}`);
    expect(pairs).toEqual(['00', '01', '00', '02', '10', '22', '02']);
    expect(layout.maxLane).toBe(2);
  });

  it('cha chua nap (phan trang) thi bo canh, khong nem loi', () => {
    const layout = layoutGraph([{hash: 'a', parents: ['mat-tich']}]);
    expect(layout.lanes.get('a')).toBe(0);
    expect(layout.edges).toEqual([]);
  });
});

describe('groupByDay', () => {
  it('gom dung ngay, giu thu tu', () => {
    const groups = groupByDay([
      {time: '2026-10-29T05:17:24.000Z', id: 1},
      {time: '2026-10-29T05:14:11.000Z', id: 2},
      {time: '2026-10-28T05:13:45.000Z', id: 3},
    ]);
    expect(groups.map(g => g.key)).toEqual(['2026-10-29', '2026-10-28']);
    expect(groups[0]?.commits.map(c => c.id)).toEqual([1, 2]);
    expect(groups[0]?.label).toContain('2026');
  });

  it('rong thi mang rong', () => {
    expect(groupByDay([])).toEqual([]);
  });
});

describe('changePresentation', () => {
  it('du 4 loai deu co nhan chu', () => {
    expect(changePresentation('add').label).toBe('Thêm');
    expect(changePresentation('delete').label).toBe('Xóa');
    expect(changePresentation('modify').label).toBe('Sửa');
    expect(changePresentation('move').label).toBe('Đổi layer');
  });
});

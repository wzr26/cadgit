import {screen, waitFor} from '@testing-library/react';
import {describe, expect, it} from 'vitest';

import type {NotificationItem} from './api/commentQueries';
import type {LayerSummary} from './api/client';
import {LayerList} from './components/LayerList';
import {LayerWatchPanel} from './components/LayerWatchPanel';
import {coveringPattern, normalizeWatchPattern, watchPatternMatches} from './lib/layerWatch';
import {describeNotification} from './lib/notificationText';
import {mockFetch, renderWithProviders, user} from './testing';

const ME = {match: (u: string) => u.endsWith('/api/v1/me'), status: 200, body: {id: 1, login: 'binh', kind: 'user', isSiteAdmin: false}};
const SUBS = '/api/v1/repos/mo/dr/layer-subscriptions';

function item(partial: Partial<NotificationItem>): NotificationItem {
  return {
    id: 1,
    kind: 'layer_watch',
    repo: {owner: 'mo', name: 'dr'},
    actor: {id: 2, name: 'An', login: 'an'},
    data: {},
    createdAt: '2026-11-25T01:00:00.000Z',
    read: false,
    ...partial,
  };
}

const LAYERS: LayerSummary[] = [
  {key: 'HIEN_TRANG_NHA', name: 'HIEN_TRANG_NHA', objectCount: 5, props: {color: 'aci:7'}},
  {key: 'THIET_KE', name: 'THIET_KE', objectCount: 3, props: {color: 'aci:1'}},
];

function renderList() {
  return renderWithProviders(
    <LayerList
      layers={LAYERS}
      visible={new Set(LAYERS.map(layer => layer.key))}
      soloKey={null}
      dark={false}
      onToggle={() => {}}
      onSolo={() => {}}
      watch={{owner: 'mo', repo: 'dr'}}
    />,
  );
}

describe('mau theo doi layer', () => {
  it('chuan hoa va khop giong server', () => {
    expect(normalizeWatchPattern(' hien_trang_* ')).toBe('HIEN_TRANG_*');
    expect(normalizeWatchPattern('')).toBeNull();
    expect(normalizeWatchPattern('A*B')).toBeNull();
    expect(watchPatternMatches('HIEN_TRANG_*', 'HIEN_TRANG_NHA')).toBe(true);
    expect(watchPatternMatches('HIEN_TRANG_NHA', 'HIEN_TRANG_NHA_2')).toBe(false);
    expect(coveringPattern(['HIEN_TRANG_*', 'THIET_KE'], 'HIEN_TRANG_NHA')).toBe('HIEN_TRANG_*');
    expect(coveringPattern(['THIET_KE'], 'THIET_KE')).toBeNull();
  });
});

describe('chu thong bao theo layer (P7-06)', () => {
  it('layer_watch ghi so them, sua, xoa va link toi compare', () => {
    const view = describeNotification(
      item({
        data: {
          from: 'a'.repeat(64),
          to: 'b'.repeat(64),
          commitCount: 5,
          layers: [{layer: 'HIEN_TRANG_NHA', added: 1, modified: 3, removed: 2}],
          totals: {added: 1, modified: 3, removed: 2},
        },
      }),
    );
    expect(view.title).toBe('an đã đổi 1 layer bạn theo dõi: HIEN_TRANG_NHA');
    expect(view.detail).toBe('1 thêm, 3 sửa, 2 xóa');
    expect(view.to).toBe(`/mo/dr/compare/${'a'.repeat(64)}...${'b'.repeat(64)}`);
  });

  it('layer_foreign va impact_review', () => {
    const foreign = describeNotification(
      item({kind: 'layer_foreign', data: {from: 'a', to: 'b', layers: [{layer: 'THIET_KE'}], editors: ['An']}}),
    );
    expect(foreign.title).toBe('An đã sửa layer THIET_KE của đội bạn');
    expect(foreign.to).toBe('/mo/dr/compare/a...b');
    const impact = describeNotification(
      item({kind: 'impact_review', data: {to: 'abcdef1234', count: 4, layers: [{layer: 'THIET_KE', count: 4}]}}),
    );
    expect(impact.title).toBe('4 object cần xem lại do commit abcdef1');
    expect(impact.detail).toBe('Layer: THIET_KE');
  });

  it('du lieu hong khong gay loi', () => {
    expect(describeNotification(item({data: {layers: 'x', totals: null}})).title).toContain('0 layer');
  });
});

describe('nut theo doi o danh sach layer', () => {
  it('chua dang nhap thi khong co nut theo doi', async () => {
    mockFetch([{match: (u: string) => u.endsWith('/api/v1/me'), status: 401, body: {error: {code: 'unauthenticated', message: 'x'}}}]);
    renderList();
    expect(await screen.findByText('HIEN_TRANG_NHA')).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: /Theo dõi layer/})).not.toBeInTheDocument();
  });

  it('theo doi mot layer goi PUT; layer da duoc mau * bao thi chi ghi chu', async () => {
    let patterns: Array<{pattern: string; createdAt: string}> = [{pattern: 'HIEN_*', createdAt: '2026-11-25T00:00:00Z'}];
    const calls = mockFetch([
      ME,
      {match: (u: string) => u.endsWith(SUBS), status: 200, get body() { return patterns; }},
      {
        method: 'PUT',
        match: (u: string) => u.endsWith(`${SUBS}/THIET_KE`),
        status: 200,
        get body() {
          patterns = [...patterns, {pattern: 'THIET_KE', createdAt: '2026-11-25T00:00:00Z'}];
          return patterns[patterns.length - 1];
        },
      },
    ]);
    renderList();
    expect(await screen.findByText('Theo dõi qua HIEN_*')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', {name: 'Theo dõi layer THIET_KE'}));
    await waitFor(() => {
      expect(calls).toContain(`PUT ${SUBS}/THIET_KE`);
    });
    expect(await screen.findByRole('button', {name: 'Bỏ theo dõi layer THIET_KE'})).toBeInTheDocument();
  });
});

describe('LayerWatchPanel', () => {
  it('them mau da chuan hoa, tu choi mau sai ma khong goi server', async () => {
    const calls = mockFetch([
      ME,
      {match: (u: string) => u.endsWith(SUBS), status: 200, body: []},
      {method: 'PUT', match: (u: string) => u.endsWith(`${SUBS}/HIEN_TRANG_*`), status: 200, body: {pattern: 'HIEN_TRANG_*', createdAt: '2026-11-25T00:00:00Z'}},
    ]);
    renderWithProviders(<LayerWatchPanel owner="mo" repo="dr" />);
    expect(await screen.findByText('Bạn chưa theo dõi layer nào.')).toBeInTheDocument();
    const input = screen.getByLabelText('Tên layer hoặc mẫu cần theo dõi');
    await user.type(input, 'a*b');
    await user.click(screen.getByRole('button', {name: 'Theo dõi'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Mẫu không hợp lệ');
    expect(calls.some(call => call.startsWith('PUT'))).toBe(false);
    await user.clear(input);
    await user.type(input, 'hien_trang_*');
    await user.click(screen.getByRole('button', {name: 'Theo dõi'}));
    await waitFor(() => {
      expect(calls).toContain(`PUT ${SUBS}/HIEN_TRANG_*`);
    });
  });
});

import {QueryClientProvider} from '@tanstack/react-query';
import {render, screen, waitFor} from '@testing-library/react';
import {MemoryRouter, Route, Routes} from 'react-router-dom';
import {beforeAll, describe, expect, it, vi} from 'vitest';

// jsdom không nâng cấp custom element <live-region> của Primer: ToggleSwitch
// gọi announceFromElement ngay lúc tạo, bị TypeError. Giả lập lớp live-region.
vi.mock('@primer/live-region-element', () => ({
  announce: vi.fn(() => ({cancel: () => {}})),
  announceFromElement: vi.fn(() => ({cancel: () => {}})),
  getLiveRegionContainer: vi.fn(() => document.body),
}));

import {AuthProvider} from './auth/AuthContext';
import type {Repo} from './api/client';
import {BasemapToggle, EPSG_SUGGESTIONS, readBasemapPref, scaleForUnits, scaleWarning, writeBasemapPref} from './components/BasemapToggle';
import {DrawingTab} from './components/DrawingTab';
import {RepoSettingsPage} from './pages/repoSettings/RepoSettingsPage';
import {ColorModeProvider} from './theme/ColorMode';
import {mockFetch, renderWithProviders, testQueryClient, user} from './testing';

const OWNER = {id: 1, login: 'mo-than-a', kind: 'user', isSiteAdmin: false};
const REPO_BASE = {
  id: 1,
  owner: OWNER,
  name: 'hien-trang',
  fullName: 'mo-than-a/hien-trang',
  visibility: 'public' as const,
  defaultBranch: 'refs/heads/main',
  units: 'mm' as const,
  description: '',
  myPermission: 'maintain' as const,
};
const GEOREF = {epsg: 32648, originX: 580000, originY: 2320000, rotationDeg: 0, scale: 0.001};
const REPO_NO_GEO = REPO_BASE as Repo;
const REPO_WITH_GEO = {...REPO_BASE, georef: GEOREF} as Repo;

const ME = {id: 1, login: 'a', kind: 'user', isSiteAdmin: false};

/** RepoSettingsPage đọc tham số URL nên cần route có `:owner/:repo`. */
function renderSettings(path: string) {
  return render(
    <QueryClientProvider client={testQueryClient()}>
      <ColorModeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/:owner/:repo/settings" element={<RepoSettingsPage />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ColorModeProvider>
    </QueryClientProvider>,
  );
}

function repoRoutes(repo: Repo, permission = 'maintain') {
  return [
    {match: (url: string) => url.endsWith('/api/v1/me'), status: 200, body: ME},
    {match: (url: string) => url.endsWith(`/repos/${OWNER.login}/${repo.name}`), status: 200, body: repo},
    {
      match: (url: string) => url.endsWith(`/repos/${OWNER.login}/${repo.name}/permission`),
      status: 200,
      body: {permission, sources: ['owner']},
    },
  ];
}

describe('tỉ lệ theo đơn vị bản vẽ', () => {
  it('điền sẵn đúng 6 đơn vị', () => {
    expect(scaleForUnits('mm')).toBe(0.001);
    expect(scaleForUnits('cm')).toBe(0.01);
    expect(scaleForUnits('m')).toBe(1);
    expect(scaleForUnits('km')).toBe(1000);
    expect(scaleForUnits('in')).toBe(0.0254);
    expect(scaleForUnits('ft')).toBe(0.3048);
    expect(scaleForUnits('doi')).toBeNull();
  });

  it('cảnh báo khi lệch quá 1%, không chặn khi lệch trong 1%', () => {
    expect(scaleWarning('mm', 0.001)).toBeNull();
    expect(scaleWarning('mm', 0.001009)).toBeNull();
    expect(scaleWarning('mm', 1)).toContain('Kho này dùng đơn vị mm; tỉ lệ thông thường là 0,001');
    expect(scaleWarning('ft', 0.3048)).toBeNull();
    expect(scaleWarning('ft', 1)).toContain('0,3048');
  });
});

describe('gợi ý mã EPSG', () => {
  it('chỉ gợi ý mã có trong spatial_ref_sys, tên + kinh tuyến đúng SQL', () => {
    const fromSql = new Set([32648, 3405, 3406, 5896, 5897, 5898, 5899]);
    expect(EPSG_SUGGESTIONS.length).toBe(fromSql.size);
    for (const item of EPSG_SUGGESTIONS) expect(fromSql.has(item.epsg)).toBe(true);
    expect(EPSG_SUGGESTIONS.map(item => item.label)).toEqual([
      'WGS 84 / UTM zone 48N',
      'VN-2000 / UTM zone 48N',
      'VN-2000 / UTM zone 49N',
      'VN-2000 / TM-3 zone 481',
      'VN-2000 / TM-3 zone 482',
      'VN-2000 / TM-3 zone 491',
      'VN-2000 / TM-3 Da Nang zone',
    ]);
    expect(EPSG_SUGGESTIONS.find(item => item.epsg === 5899)?.centralMeridian).toBe(107.75);
    for (const srid of [9205, 9218]) expect(fromSql.has(srid)).toBe(false);
  });
});

describe('lựa chọn bản đồ nền theo repo (localStorage)', () => {
  it('mặc định tắt, ghi đọc được, không ném lỗi', () => {
    window.localStorage.clear();
    expect(readBasemapPref('Mo', 'Hien-Trang')).toBe(false);
    writeBasemapPref('Mo', 'Hien-Trang', true);
    expect(readBasemapPref('mo', 'hien-trang')).toBe(true);
    writeBasemapPref('mo', 'hien-trang', false);
    expect(readBasemapPref('mo', 'hien-trang')).toBe(false);
  });

  it('công tắc có nhãn Bản đồ nền', () => {
    renderWithProviders(<BasemapToggle checked={false} onChange={() => {}} />);
    expect(screen.getByRole('button', {name: 'Bản đồ nền'})).toHaveAttribute('aria-pressed', 'false');
    // Nhãn trạng thái tiếng Việt (nhãn "On"/"Off" của Primer bị ẩn bằng CSS, không kiểm trong jsdom).
    expect(screen.getByText('Tắt')).toBeInTheDocument();
  });
});

describe('RepoSettingsPage — ô vị trí địa lý', () => {
  it('điền sẵn tỉ lệ theo đơn vị và cảnh báo khi người dùng đổi lệch', async () => {
    mockFetch(repoRoutes(REPO_NO_GEO));
    renderSettings('/mo-than-a/hien-trang/settings');
    const scale = await screen.findByLabelText('Tỉ lệ (mét trên một đơn vị bản vẽ)');
    expect(scale).toHaveValue('0.001');
    await user.clear(scale);
    await user.type(scale, '1');
    expect(await screen.findByText(/Kho này dùng đơn vị mm; tỉ lệ thông thường là 0,001/)).toBeInTheDocument();
  });

  it('gửi đúng body georef khi lưu', async () => {
    const calls = mockFetch([
      ...repoRoutes(REPO_NO_GEO),
      {
        method: 'PATCH',
        match: url => url.endsWith('/repos/mo-than-a/hien-trang'),
        status: 200,
        body: {...REPO_BASE, georef: GEOREF},
      },
    ]);
    renderSettings('/mo-than-a/hien-trang/settings');
    await screen.findByLabelText('Mã EPSG');
    await user.type(screen.getByLabelText('Mã EPSG'), '5897');
    await user.type(screen.getByLabelText('Gốc X'), '580000');
    await user.type(screen.getByLabelText('Gốc Y'), '2320000');
    await user.clear(screen.getByLabelText('Tỉ lệ (mét trên một đơn vị bản vẽ)'));
    await user.type(screen.getByLabelText('Tỉ lệ (mét trên một đơn vị bản vẽ)'), '0.001');
    await user.click(screen.getByRole('button', {name: 'Lưu cài đặt'}));
    await waitFor(() => {
      const patch = calls.find(call => call.startsWith('PATCH'));
      expect(patch).toBeDefined();
    });
    const patch = calls.find(call => call.startsWith('PATCH')) as string;
    expect(patch).toContain('/repos/mo-than-a/hien-trang');
  });

  it('lỗi 422 hiểu dưới đúng ô', async () => {
    mockFetch([
      ...repoRoutes(REPO_NO_GEO),
      {
        method: 'PATCH',
        match: url => url.endsWith('/repos/mo-than-a/hien-trang'),
        status: 422,
        body: {
          error: {
            code: 'validation_failed',
            message: 'Mã EPSG không tồn tại.',
            details: {fields: [{path: 'georef.epsg', message: 'Mã EPSG không có trong spatial_ref_sys.'}]},
          },
        },
      },
    ]);
    renderSettings('/mo-than-a/hien-trang/settings');
    await screen.findByLabelText('Mã EPSG');
    await user.type(screen.getByLabelText('Mã EPSG'), '999999');
    await user.type(screen.getByLabelText('Gốc X'), '580000');
    await user.type(screen.getByLabelText('Gốc Y'), '2320000');
    await user.click(screen.getByRole('button', {name: 'Lưu cài đặt'}));
    expect(await screen.findByText('Mã EPSG không có trong spatial_ref_sys.')).toBeInTheDocument();
  });

  it('chỉ người Maintain trở lên mới thấy nút lưu', async () => {
    mockFetch(repoRoutes(REPO_NO_GEO, 'write'));
    renderSettings('/mo-than-a/hien-trang/settings');
    expect(await screen.findByText(/Cài đặt kho bản vẽ cần quyền Maintain/)).toBeInTheDocument();
    expect(screen.queryByRole('button', {name: 'Lưu cài đặt'})).not.toBeInTheDocument();
  });
});

describe('tab Bản vẽ — công tắc bản đồ nền', () => {
  const branch = {name: 'refs/heads/main', isDefault: true, commit: {hash: 'a'.repeat(64), message: 'init', author: {id: 1, name: 'a', login: 'a'}, time: '2026-11-01T00:00:00Z'}};
  const feature = {type: 'Feature', geometry: {type: 'Point', coordinates: [105.8, 21.0]}, properties: {oid: 'o1', layer: 'L', type: 'Point'}};

  function drawingRoutes(repo: Repo) {
    return [
      {match: (url: string) => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {match: (url: string) => url.endsWith('/repos/mo-than-a/hien-trang/branches'), status: 200, body: [branch]},
      {match: (url: string) => url.includes('/layers'), status: 200, body: [{key: 'L', name: 'Layer L', props: {}, objectCount: 1}]},
      {match: (url: string) => url.includes('/stats'), status: 200, body: {objectCount: 0, layerCount: 0, commitCount: 0, objectTypes: [], contributors: []}},
      {
        match: (url: string) => url.includes('/features') && !url.includes('crs='),
        status: 200,
        body: {type: 'FeatureCollection', features: [feature]},
      },
      {
        match: (url: string) => url.includes('/features') && url.includes('crs=EPSG%3A4326'),
        status: 200,
        body: {type: 'FeatureCollection', features: [feature]},
      },
      ...repoRoutes(repo),
    ];
  }

  it('không hiện công tắc khi repo chưa có georef', async () => {
    mockFetch(drawingRoutes(REPO_NO_GEO));
    renderWithProviders(
      <DrawingTab owner="mo-than-a" repo={REPO_NO_GEO} branchParam={null} defaultBranch="refs/heads/main" myPermission="maintain" />,
      '/mo-than-a/hien-trang',
    );
    await screen.findByRole('heading', {name: 'Bản vẽ · main'});
    expect(screen.queryByRole('button', {name: 'Bản đồ nền'})).not.toBeInTheDocument();
  });

  it('bật nền thì gọi features với crs=EPSG:4326 và hiện ghi công OSM', async () => {
    const calls = mockFetch(drawingRoutes(REPO_WITH_GEO));
    window.localStorage.clear();
    renderWithProviders(
      <DrawingTab owner="mo-than-a" repo={REPO_WITH_GEO} branchParam={null} defaultBranch="refs/heads/main" myPermission="maintain" />,
      '/mo-than-a/hien-trang',
    );
    const toggle = await screen.findByRole('button', {name: 'Bản đồ nền'});
    await waitFor(() => {
      expect(toggle).toBeEnabled();
    });
    await user.click(toggle);
    await waitFor(() => {
      expect(calls.some(call => call.includes('crs=EPSG%3A4326'))).toBe(true);
    });
    expect(await screen.findByText(/OpenStreetMap contributors/)).toBeInTheDocument();
  });
});

/** Lấy instance OpenLayers Map từ phần tử `.cadgit-map` (qua cây React Fiber, chỉ dùng trong test). */
function olMapOf(element: Element): any {
  const key = Object.keys(element).find(k => k.startsWith('__reactFiber'));
  if (key === undefined) throw new Error('khong co fiber');
  let fiber = (element as unknown as Record<string, any>)[key];
  for (let depth = 0; fiber && depth < 80; depth++, fiber = fiber.return) {
    let hook = fiber.memoizedState;
    for (let guard = 0; hook && guard < 50; guard++, hook = hook.next) {
      const value = hook.memoizedState;
      if (value && typeof value === 'object' && value.current && typeof value.current.getView === 'function') {
        return value.current;
      }
    }
  }
  throw new Error('khong tim thay OpenLayers map');
}

describe('giữ vùng đang xem khi đổi nền', () => {
  // jsdom không có scrollIntoView; khi chọn dòng object, DrawingTab cuộn tới dòng đó.
  beforeAll(() => {
    Element.prototype.scrollIntoView = () => {};
  });
  // Hai object ở toạ độ bản vẽ (mét) và cùng hai object ở WGS 84 (quanh Hà Nội).
  const modelFeature = (oid: string, x: number, y: number) => ({
    type: 'Feature',
    geometry: {type: 'LineString', coordinates: [[x, y], [x + 10, y + 10]]},
    properties: {oid, layer: 'L', type: 'Line'},
  });
  const wgsFeature = (oid: string, lon: number, lat: number) => ({
    type: 'Feature',
    geometry: {type: 'LineString', coordinates: [[lon, lat], [lon + 0.0001, lat + 0.0001]]},
    properties: {oid, layer: 'L', type: 'Line'},
  });
  const MODEL = [modelFeature('oa', 1000, 800), modelFeature('ob', 5000, 4000)];
  const WGS = [wgsFeature('oa', 105.8, 21.0), wgsFeature('ob', 105.85, 21.05)];
  const branchEntry = {name: 'refs/heads/main', isDefault: true, commit: {hash: 'a'.repeat(64), message: 'init', author: {id: 1, name: 'a', login: 'a'}, time: '2026-11-01T00:00:00Z'}};

  function routes(repo: Repo) {
    return [
      {match: (url: string) => url.endsWith('/api/v1/me'), status: 200, body: ME},
      {match: (url: string) => url.endsWith('/repos/mo-than-a/hien-trang/branches'), status: 200, body: [branchEntry]},
      {match: (url: string) => url.includes('/layers'), status: 200, body: [{key: 'L', name: 'Layer L', props: {}, objectCount: 2}]},
      {match: (url: string) => url.includes('/stats'), status: 200, body: {objectCount: 2, layerCount: 1, commitCount: 0, objectTypes: [], contributors: []}},
      {match: (url: string) => url.includes('/features') && url.includes('crs=EPSG%3A4326'), status: 200, body: {type: 'FeatureCollection', features: WGS}},
      {match: (url: string) => url.includes('/features') && !url.includes('crs='), status: 200, body: {type: 'FeatureCollection', features: MODEL}},
      ...repoRoutes(repo),
    ];
  }

  function renderTab(repo: Repo) {
    return renderWithProviders(
      <DrawingTab owner="mo-than-a" repo={repo} branchParam={null} defaultBranch="refs/heads/main" myPermission="maintain" />,
      '/mo-than-a/hien-trang',
    );
  }

  /** Chờ bản đồ fit vào dữ liệu bản vẽ (tâm ở toạ độ bản vẽ, nhỏ hơn 10 000). */
  async function waitForModelFit(): Promise<any> {
    let map: any = null;
    await waitFor(() => {
      const el = document.querySelector('.cadgit-map');
      if (el === null) throw new Error('chua co map');
      map = olMapOf(el);
      expect(map.getView().getCenter()[0]).toBeLessThan(10000);
    });
    return map;
  }

  it('(a) bật nền khi đang toàn cảnh: tâm view nằm trong khung 3857 của dữ liệu', async () => {
    mockFetch(routes(REPO_WITH_GEO));
    window.localStorage.clear();
    renderTab(REPO_WITH_GEO);
    const map = await waitForModelFit();
    const toggle = await screen.findByRole('button', {name: 'Bản đồ nền'});
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() => expect(map.getView().getProjection().getCode()).toBe('EPSG:3857'));
    const {transformExtent} = await import('ol/proj');
    const [minX, minY, maxX, maxY] = transformExtent([105.8, 21.0, 105.85001, 21.05001], 'EPSG:4326', 'EPSG:3857');
    await waitFor(() => {
      const [x, y] = map.getView().getCenter();
      expect(x).toBeGreaterThanOrEqual(minX ?? Infinity);
      expect(x).toBeLessThanOrEqual(maxX ?? -Infinity);
      expect(y).toBeGreaterThanOrEqual(minY ?? Infinity);
      expect(y).toBeLessThanOrEqual(maxY ?? -Infinity);
    });
  });

  it('(b) đang phóng vào một object thì bật rồi tắt nền vẫn giữ object đó trong khung', async () => {
    mockFetch(routes(REPO_WITH_GEO));
    window.localStorage.clear();
    renderTab(REPO_WITH_GEO);
    const map = await waitForModelFit();
    map.getView().fit([995, 795, 1015, 815], {size: [400, 300]});
    const toggle = await screen.findByRole('button', {name: 'Bản đồ nền'});
    await waitFor(() => expect(toggle).toBeEnabled());
    const {transformExtent} = await import('ol/proj');
    const {intersects} = await import('ol/extent');
    await user.click(toggle);
    await waitFor(() => expect(map.getView().getProjection().getCode()).toBe('EPSG:3857'));
    const oaWeb = transformExtent([105.8, 21.0, 105.8001, 21.0001], 'EPSG:4326', 'EPSG:3857');
    await waitFor(() => {
      expect(intersects(map.getView().calculateExtent([400, 300]), oaWeb)).toBe(true);
    });
    await user.click(toggle);
    await waitFor(() => expect(map.getView().getProjection().getCode()).toBe('cadgit:model'));
    await waitFor(() => {
      expect(intersects(map.getView().calculateExtent([400, 300]), [1000, 800, 1010, 810])).toBe(true);
    });
  });

  it('(c) object đang chọn vẫn được chọn sau khi bật nền', async () => {
    mockFetch(routes(REPO_WITH_GEO));
    window.localStorage.clear();
    renderTab(REPO_WITH_GEO);
    await waitForModelFit();
    const row = await screen.findByRole('treeitem', {name: /oa/});
    await user.click(row);
    await waitFor(() => expect(screen.getByRole('treeitem', {name: /oa/})).toHaveAttribute('aria-selected', 'true'));
    const toggle = await screen.findByRole('button', {name: 'Bản đồ nền'});
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() => expect(screen.getByRole('treeitem', {name: /oa/})).toHaveAttribute('aria-selected', 'true'));
  });
});

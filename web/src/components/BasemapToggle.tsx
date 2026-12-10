import {useEffect, useState} from 'react';
import {Box, Link, Text, ToggleSwitch} from '@primer/react';
import type Feature from 'ol/Feature';
import type OlMap from 'ol/Map';
import View from 'ol/View';
import ScaleLine from 'ol/control/ScaleLine';
import TileLayer from 'ol/layer/Tile';
import VectorLayer from 'ol/layer/Vector';
import OSM from 'ol/source/OSM';

import {MODEL_PROJECTION} from '../lib/modelProjection';
import {oidsInView, type KeepItem} from '../lib/viewKeep';

/** Vị trí địa lý của repo (schema `Georef` trong spec/openapi.yaml, P3-14). */
export interface Georef {
  epsg: number;
  originX: number;
  originY: number;
  rotationDeg: number;
  scale: number;
}

/**
 * Đọc georef từ payload repo. Schema web do `openapi-typescript` sinh ra có thể
 * chưa kịp cập nhật sau P3-14, nên đọc phòng thủ thay vì ép kiểu mù.
 */
export function repoGeoref(repo: unknown): Georef | null {
  if (typeof repo !== 'object' || repo === null) return null;
  const raw = (repo as {georef?: unknown}).georef;
  if (typeof raw !== 'object' || raw === null) return null;
  const g = raw as Record<string, unknown>;
  const fields = ['epsg', 'originX', 'originY', 'rotationDeg', 'scale'] as const;
  for (const field of fields) {
    if (typeof g[field] !== 'number' || !Number.isFinite(g[field] as number)) return null;
  }
  return {
    epsg: g.epsg as number,
    originX: g.originX as number,
    originY: g.originY as number,
    rotationDeg: g.rotationDeg as number,
    scale: g.scale as number,
  };
}

const STORAGE_KEY = 'cadgit:basemap:enabled';

function prefKey(owner: string, repo: string): string {
  return `${STORAGE_KEY}:${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

/** Lựa chọn bật nền theo repo; mặc định tắt, không được ném lỗi khi chặn storage. */
export function readBasemapPref(owner: string, repo: string): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(prefKey(owner, repo)) === '1';
  } catch {
    return false;
  }
}

export function writeBasemapPref(owner: string, repo: string, on: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(prefKey(owner, repo), on ? '1' : '0');
  } catch {
    // localStorage bị chặn (private mode, quota): chỉ mất lựa chọn giữa các phiên.
  }
}

/** State của công tắc + ghi nhớ theo repo (bọc try/catch ở hàm đọc/ghi). */
export function useBasemapPref(owner: string, repo: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => readBasemapPref(owner, repo));
  useEffect(() => {
    setOn(readBasemapPref(owner, repo));
  }, [owner, repo]);
  return [
    on,
    (next: boolean) => {
      writeBasemapPref(owner, repo, next);
      setOn(next);
    },
  ];
}

/** Tỉ lệ mặc nhiên: mét trên một đơn vị bản vẽ (D45, sửa 16/11). */
export const UNIT_SCALE: Readonly<Record<string, number>> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
};

export function scaleForUnits(units: string): number | null {
  return UNIT_SCALE[units] ?? null;
}

function decimal(V: number): string {
  return String(V).replace('.', ',');
}

/** Cảnh báo (không chặn lưu) khi tỉ lệ lệch quá 1% so với đơn vị của kho. */
export function scaleWarning(units: string, scale: number): string | null {
  const expected = scaleForUnits(units);
  if (expected === null || !Number.isFinite(scale)) return null;
  if (Math.abs(scale - expected) / expected > 0.01) {
    return `Kho này dùng đơn vị ${units}; tỉ lệ thông thường là ${decimal(expected)}`;
  }
  return null;
}

/**
 * Mã EPSG gợi ý. Tên và kinh tuyến trục lấy đúng từ `spatial_ref_sys`
 * (truy vấn SQL trong báo cáo P6-14); 9205–9218 không có trong DB nên bỏ.
 */
export interface EpsgSuggestion {
  epsg: number;
  label: string;
  centralMeridian: number;
}

export const EPSG_SUGGESTIONS: readonly EpsgSuggestion[] = [
  {epsg: 32648, label: 'WGS 84 / UTM zone 48N', centralMeridian: 105},
  {epsg: 3405, label: 'VN-2000 / UTM zone 48N', centralMeridian: 105},
  {epsg: 3406, label: 'VN-2000 / UTM zone 49N', centralMeridian: 111},
  {epsg: 5896, label: 'VN-2000 / TM-3 zone 481', centralMeridian: 102},
  {epsg: 5897, label: 'VN-2000 / TM-3 zone 482', centralMeridian: 105},
  {epsg: 5898, label: 'VN-2000 / TM-3 zone 491', centralMeridian: 108},
  {epsg: 5899, label: 'VN-2000 / TM-3 Da Nang zone', centralMeridian: 107.75},
];

export function BasemapToggle({
  checked,
  onChange,
  disabled = false,
  loading = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <Box sx={{display: 'flex', alignItems: 'center', gap: 2}}>
      <Text id="cadgit-basemap-label" sx={{fontSize: 1, color: 'fg.muted', whiteSpace: 'nowrap'}}>
        Bản đồ nền
      </Text>
      <Box className="cadgit-basemap-switch" sx={{display: 'inline-flex'}}>
        <ToggleSwitch
          checked={checked}
          onClick={() => {
            onChange(!checked);
          }}
          disabled={disabled || loading}
          aria-labelledby="cadgit-basemap-label"
        />
      </Box>
      <Text sx={{fontSize: 1, color: 'fg.muted', minWidth: '2.5em'}}>{checked ? 'Bật' : 'Tắt'}</Text>
      {loading ? (
        <Text sx={{fontSize: 0, color: 'fg.muted'}}>Đang tải nền…</Text>
      ) : null}
    </Box>
  );
}

/** Ghi công OSM (bắt buộc theo chính sách ô bản đồ) + lưu ý đo khoảng cách. */
export function BasemapAttribution() {
  return (
    <Box sx={{display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', mt: 1}}>
      <Text sx={{fontSize: 0, color: 'fg.muted'}}>
        ©{' '}
        <Link href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </Link>
      </Text>
      <Text sx={{fontSize: 0, color: 'fg.muted'}}>
        Đo khoảng cách trong AutoCAD, không đo trên bản đồ nền.
      </Text>
    </Box>
  );
}

/** Lớp nền OSM. Chế độ tối được áp qua class trên khung chứa bản đồ. */
export function basemapTileLayer(): TileLayer<OSM> {
  return new TileLayer({source: new OSM(), className: 'cadgit-basemap-osm'});
}

/** CSS lọc riêng lớp nền (không đụng vector của bản vẽ). */
export function BasemapStyles() {
  return (
    <style>
      {'.cadgit-map--dark .cadgit-basemap-osm{filter:brightness(0.62) saturate(0.8);}'}
    </style>
  );
}

const WEB_MERCATOR = 'EPSG:3857';

/** Oid các object đang nằm trong khung nhìn của map (tính trong hệ hiện tại, trước khi đổi nền). */
export function visibleOidsNow(map: OlMap): string[] {
  const size = map.getSize();
  const items: KeepItem[] = [];
  for (const layer of map.getLayers().getArray()) {
    if (!(layer instanceof VectorLayer)) continue;
    const source = (layer as VectorLayer<Feature>).getSource();
    for (const feature of source?.getFeatures() ?? []) {
      const oid = feature.get('oid');
      const geometry = feature.getGeometry();
      if (typeof oid === 'string' && geometry !== undefined) {
        items.push({oid, extent: geometry.getExtent()});
      }
    }
  }
  return oidsInView(map.getView().calculateExtent(size), items);
}

/**
 * Đổi projection của view khi bật/tắt nền. Không chuyển tâm: hệ bản vẽ không
 * có phép chuyển sang EPSG:3857 (đã thử: tâm rơi vào gốc 3857, ngoài biển).
 * Vùng đang xem được khôi phục bằng fit theo object (MapView, keepRef).
 * Thêm/bớt thước tỉ lệ theo chế độ.
 */
export function switchBasemapView(map: OlMap, basemapOn: boolean): void {
  const view = map.getView();
  const code = basemapOn ? WEB_MERCATOR : MODEL_PROJECTION.getCode();
  if (view.getProjection().getCode() === code) return;
  map.setView(
    new View({
      projection: basemapOn ? WEB_MERCATOR : MODEL_PROJECTION,
      center: [0, 0],
      zoom: 2,
    }),
  );
  const scale = map.getControls().getArray().find(control => control instanceof ScaleLine);
  if (basemapOn && scale === undefined) {
    map.addControl(new ScaleLine({bar: true, text: true, minWidth: 90}));
  } else if (!basemapOn && scale !== undefined) {
    map.removeControl(scale);
  }
}

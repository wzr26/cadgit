import {useEffect, useMemo, useRef, useState} from 'react';
import {Box, Text} from '@primer/react';
import GeoJSON from 'ol/format/GeoJSON';
import MVT from 'ol/format/MVT';
import OlMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import View from 'ol/View';
import {defaults as defaultControls} from 'ol/control';
import type Feature from 'ol/Feature';
import type {FeatureLike} from 'ol/Feature';
import type {Geometry} from 'ol/geom';
import VectorLayer from 'ol/layer/Vector';
import VectorImageLayer from 'ol/layer/VectorImage';
import VectorTileLayer from 'ol/layer/VectorTile';
import TileLayer from 'ol/layer/Tile';
import VectorSource from 'ol/source/Vector';
import VectorTileSource from 'ol/source/VectorTile';
import XYZ from 'ol/source/XYZ';
import {Style, Text as OlText} from 'ol/style';

import type {DisplayFeature, LayerSummary} from '../api/client';
import {FIT_MAX_ZOOM, MODEL_PROJECTION, fitTargetOf, mergeExtents, toOlExtent} from '../lib/modelProjection';
import type {DrawingExtent} from '../lib/modelProjection';
import {FALLBACK_STROKE} from '../lib/aciPalette';
import {browserCssVar, layerDisplayColor, type CssVarReader} from '../lib/layerColor';
import {linetypeToDash, makeFeatureStyle, resolveLinetype} from '../lib/featureStyle';
import {FeatureIndex, type IndexItem} from '../lib/featureIndex';
import {paintHighlights, type HighlightSpec} from '../lib/highlightCanvas';
import {createRafThrottle} from '../lib/hoverScheduler';
import {extentOfFeature} from '../lib/mapFocus';
import {extentOfOids} from '../lib/viewKeep';
import {objectRowFromProperties, type ObjectRow} from '../lib/objectList';
import {
  BasemapAttribution,
  BasemapStyles,
  basemapTileLayer,
  switchBasemapView,
  visibleOidsNow,
  type Georef,
} from './BasemapToggle';
import {MapTooltip} from './MapTooltip';

/** Số biểu tượng cảnh báo vẽ tối đa trên một khung hình (giữ canvas nhẹ). */
const MAX_FLAG_MARKERS = 2000;

export interface SelectedObject {
  oid: string;
  layerKey: string;
  layerName: string;
  entityType: string;
  color: string;
  colorRaw: string;
  linetype: string;
  linetypeRaw: string;
  lineweight: string;
}

interface LayerConf {
  color: string;
  linetype: string;
  lineweight: string;
}

/**
 * Màu viền của một layer: màu ACI/RGB thật (chỉnh độ sáng cho đủ tương phản)
 * hoặc màu phân loại ổn định theo khóa layer; khớp ô màu ở bảng layer và
 * chú giải. Không đọc được CSS var (ngoài trình duyệt) thì màu dự phòng.
 */
export function layerStrokeCss(
  layers: LayerSummary[],
  key: string,
  dark: boolean,
  getVar: CssVarReader = browserCssVar,
): string {
  const found = layers.find(layer => layer.key === key);
  return layerDisplayColor(
    {key, props: (found?.props ?? {}) as {color?: unknown}},
    {dark, getVar},
  );
}

/** Đọc CSS var từ một phần tử trong cây theme (Primer đặt var theo cây, không ở document). */
export function elementCssVar(element: Element | null): CssVarReader {
  return (name: string) => {
    const target =
      element ?? (typeof document !== 'undefined' ? document.documentElement : null);
    if (target === null) return null;
    const value = getComputedStyle(target).getPropertyValue(name).trim();
    return value === '' ? null : value;
  };
}

function layerConf(layers: LayerSummary[], key: string): LayerConf {
  const found = layers.find(layer => layer.key === key);
  const props = (found?.props ?? {}) as Record<string, unknown>;
  return {
    color: typeof props.color === 'string' ? props.color : 'aci:7',
    linetype: typeof props.linetype === 'string' ? props.linetype : 'continuous',
    lineweight: typeof props.lineweight === 'string' ? props.lineweight : 'default',
  };
}

/** Dòng danh sách -> panel thông tin (dùng chung cho bấm bản đồ và bấm dòng). */
export function selectedObjectFromRow(
  row: ObjectRow,
  layers: LayerSummary[],
  dark: boolean,
  getVar: CssVarReader = browserCssVar,
): SelectedObject {
  const layer = layers.find(item => item.key === row.layerKey);
  const conf = layerConf(layers, row.layerKey);
  return {
    oid: row.oid,
    layerKey: row.layerKey,
    layerName: layer?.name ?? row.layerName,
    entityType: row.entityType,
    color: layerStrokeCss(layers, row.layerKey, dark, getVar),
    colorRaw: row.colorRaw,
    linetype: resolveLinetype(row.linetypeRaw, conf.linetype),
    linetypeRaw: row.linetypeRaw,
    lineweight: row.lineweightRaw !== '' ? row.lineweightRaw : conf.lineweight,
  };
}

function featureInfo(
  feature: Feature<Geometry>,
  layers: LayerSummary[],
  dark: boolean,
  getVar: CssVarReader,
): SelectedObject | null {
  const row = objectRowFromProperties(
    feature.getProperties() as Record<string, unknown>,
    layers,
  );
  if (row === null) return null;
  return selectedObjectFromRow(row, layers, dark, getVar);
}

/**
 * Bản đồ không gian mẫu bằng OpenLayers (P6-02): projection riêng không
 * chiếu, Y hướng lên, tự co khung theo hình học, kéo/phóng/cảm ứng, hiển
 * thị theo layer, bấm object. Không bản đồ nền (chưa georeference).
 */
export function MapView({
  layers,
  features,
  visible,
  selectedOid,
  hoveredOid,
  dark,
  onSelect,
  onHover,
  mapRef,
  fitSignal,
  focusOid,
  focusSignal,
  basemapOn,
  georef,
  flaggedOids,
  displayMode = 'vector',
  colorOverrides = {},
  mvtUrl,
  rasterUrl,
  opacityOverrides = {},
  simplifyTolerance = 0,
  showLabels = false,
  showRasterTiles,
  showVectorTiles,
}: {
  layers: LayerSummary[];
  features: DisplayFeature[];
  visible: ReadonlySet<string>;
  selectedOid: string | null;
  /** Object đang rê chuột (từ bản đồ hoặc từ danh sách — hai chiều). */
  hoveredOid: string | null;
  dark: boolean;
  onSelect: (info: SelectedObject | null) => void;
  onHover: (info: SelectedObject | null) => void;
  mapRef: React.MutableRefObject<OlMap | null>;
  /** Tăng để đưa khung hình về toàn cảnh (nút "Về toàn cảnh"). */
  fitSignal?: number;
  /** Object cần zoom tới; `focusSignal` tăng để zoom lại cùng một oid. */
  focusOid?: string | null;
  focusSignal?: number;
  /** Bật nền OSM (chỉ có tác dụng khi repo có georef). */
  basemapOn?: boolean;
  georef?: Georef | null;
  /** Object "Cần xem lại" (P7-07): vẽ viền cảnh báo kèm biểu tượng; rỗng hoặc bỏ qua thì không vẽ. */
  flaggedOids?: ReadonlySet<string>;
  displayMode?: 'vector' | 'raster' | 'vector-tile';
  colorOverrides?: Readonly<Record<string, string>>;
  mvtUrl?: string;
  rasterUrl?: string;
  opacityOverrides?: Readonly<Record<string, number>>;
  simplifyTolerance?: number;
  showLabels?: boolean;
  showRasterTiles?: boolean;
  showVectorTiles?: boolean;
}) {
  const useBasemap = basemapOn === true && georef !== null && georef !== undefined;
  const rasterTilesOn = showRasterTiles ?? displayMode === 'raster';
  const vectorTilesOn = showVectorTiles ?? displayMode === 'vector-tile';
  const lastBasemapRef = useRef(false);
  const loadedOnceRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const highlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const hoverRef = useRef(onHover);
  hoverRef.current = onHover;
  const layersRef = useRef(layers);
  layersRef.current = layers;
  const selectedRef = useRef<string | null>(selectedOid);
  selectedRef.current = selectedOid;
  const hoveredRef = useRef<string | null>(hoveredOid);
  hoveredRef.current = hoveredOid;
  const darkRef = useRef(dark);
  darkRef.current = dark;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const colorOverridesRef = useRef(colorOverrides);
  colorOverridesRef.current = colorOverrides;
  const extentRef = useRef<DrawingExtent | null>(null);
  // Màu CSS từng layer (tính một lần khi nạp, vẽ lại khi đổi chế độ sáng/tối).
  const layerTokenRef = useRef(new Map<string, string>());
  const hoverStrokeRef = useRef('#0969DA');
  const warnStrokeRef = useRef('#9A6700');
  const warnInkRef = useRef('#FFFFFF');
  const flaggedRef = useRef<ReadonlySet<string> | undefined>(flaggedOids);
  flaggedRef.current = flaggedOids;
  const featureByOidRef = useRef(new Map<string, Feature<Geometry>>());
  const featureIndexRef = useRef<FeatureIndex<string> | null>(null);
  // Oid các object đang nằm trong khung nhìn lúc đổi chế độ nền; dùng để fit lại sau khi nạp dữ liệu mới.
  const keepRef = useRef<{oids: string[]} | null>(null);
  const [tooltip, setTooltip] = useState<{
    info: SelectedObject;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  /** Vẽ object chọn/rê chuột lên canvas phủ; bỏ qua layer đang ẩn. */
  function drawHighlights(): void {
    const map = mapRef.current;
    if (map === null) return;
    const specs: HighlightSpec[] = [];
    const push = (oid: string | null, width: number) => {
      if (oid === null) return;
      const feature = featureByOidRef.current.get(oid);
      if (feature === undefined) return;
      const layerKey = feature.getProperties().layer;
      if (typeof layerKey === 'string' && !visibleRef.current.has(layerKey)) return;
      specs.push({
        feature,
        stroke: hoverStrokeRef.current,
        width,
        closed: feature.getProperties().closed === true,
      });
    };
    const flagged = flaggedRef.current;
    if (flagged !== undefined) {
      let drawn = 0;
      for (const oid of flagged) {
        if (drawn >= MAX_FLAG_MARKERS) break;
        const feature = featureByOidRef.current.get(oid);
        if (feature === undefined) continue;
        const layerKey = feature.getProperties().layer;
        if (typeof layerKey === 'string' && !visibleRef.current.has(layerKey)) continue;
        specs.push({
          feature,
          stroke: warnStrokeRef.current,
          width: 3,
          dash: [8, 5],
          closed: feature.getProperties().closed === true,
          marker: true,
          markerInk: warnInkRef.current,
        });
        drawn += 1;
      }
    }
    push(selectedRef.current, 5);
    if (hoveredRef.current !== selectedRef.current) push(hoveredRef.current, 4);
    paintHighlights(highlightCanvasRef.current, map, specs);
  }

  /** Màu layer theo ACI/RGB thật hoặc bảng phân loại (đọc nền của theme). */
  function refreshLayerCss(): Map<string, string> {
    const getVar = elementCssVar(containerRef.current);
    // Canvas không hiểu CSS var, nên đọc giá trị thật của theme. Fallback là
    // màu accent Primer sáng/tối (cùng ngoại lệ đã ghi ở diffStyle.ts).
    hoverStrokeRef.current = getVar('--fgColor-accent') ?? (darkRef.current ? '#2F81F7' : '#0969DA');
    // Cùng ngoại lệ: canvas không hiểu CSS var nên dự phòng là màu attention của Primer.
    warnStrokeRef.current = getVar('--fgColor-attention') ?? (darkRef.current ? '#D29922' : '#9A6700');
    warnInkRef.current = getVar('--bgColor-default') ?? (darkRef.current ? '#0D1117' : '#FFFFFF');
    const css = new Map<string, string>();
    for (const layer of layersRef.current) {
      css.set(
        layer.key,
        colorOverridesRef.current[layer.key] ?? layerDisplayColor(
          {key: layer.key, props: (layer.props ?? {}) as {color?: unknown}},
          {dark: darkRef.current, getVar},
        ),
      );
    }
    layerTokenRef.current = css;
    return css;
  }

  const byLayer = useMemo(() => {
    const grouped = new Map<string, DisplayFeature[]>();
    for (const feature of features) {
      const key = typeof feature.properties.layer === 'string' ? feature.properties.layer : '';
      const list = grouped.get(key);
      if (list === undefined) grouped.set(key, [feature]);
      else list.push(feature);
    }
    return grouped;
  }, [features]);

  // Dựng map một lần.
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return;
    const map = new OlMap({
      target: container,
      controls: defaultControls({attribution: false}),
      view: new View({projection: MODEL_PROJECTION, center: [0, 0], zoom: 2}),
    });
    mapRef.current = map;

    const visibleLayer = (item: IndexItem<string>): boolean => {
      const key = item.feature.getProperties().layer;
      return typeof key !== 'string' || visibleRef.current.has(key);
    };
    const onClick = (event: MapBrowserEvent<UIEvent>) => {
      const resolution = map.getView().getResolution() ?? 0;
      const hit =
        featureIndexRef.current?.closest(event.coordinate, resolution * 2, visibleLayer) ?? null;
      if (hit === null) {
        selectRef.current(null);
        return;
      }
      selectRef.current(
        featureInfo(hit.item.feature, layersRef.current, darkRef.current, elementCssVar(container)),
      );
    };
    map.on('click', onClick);

    // Rê chuột: gộp theo khung hình, hitTolerance nhỏ (bẫy P6-15). Chỉ báo
    // `onHover` khi oid đổi, còn di chuyển trong cùng object chỉ dời chú thích.
    const scheduleHover = createRafThrottle<{
      coordinate: number[];
      x: number;
      y: number;
      width: number;
      height: number;
    }>(({coordinate, x, y, width, height}) => {
      const resolution = map.getView().getResolution() ?? 0;
      const hit =
        featureIndexRef.current?.closest(coordinate, resolution * 2, visibleLayer) ?? null;
      if (hit === null) {
        setTooltip(null);
        if (hoveredRef.current !== null) hoverRef.current(null);
        return;
      }
      const info = featureInfo(hit.item.feature, layersRef.current, darkRef.current, elementCssVar(container));
      if (info === null) {
        setTooltip(null);
        if (hoveredRef.current !== null) hoverRef.current(null);
        return;
      }
      setTooltip({info, x, y, width, height});
      if (hoveredRef.current !== info.oid) hoverRef.current(info);
    });
    const onPointerMove = (event: MapBrowserEvent<UIEvent>) => {
      if (event.dragging) return;
      const original = event.originalEvent as MouseEvent;
      const rect = container.getBoundingClientRect();
      scheduleHover({
        coordinate: event.coordinate,
        x: original.clientX - rect.left,
        y: original.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      });
    };
    map.on('pointermove', onPointerMove);
    map.on('postrender', drawHighlights);

    const resize = new ResizeObserver(() => {
      map.updateSize();
    });
    resize.observe(container);
    return () => {
      resize.disconnect();
      map.un('pointermove', onPointerMove);
      map.un('postrender', drawHighlights);
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, [mapRef]);

  // Đổi chế độ nền: ghi lại object đang trong khung nhìn (hệ cũ), rồi chuyển projection.
  // Effect nạp feature ngay sau đó fit lại vào các object này ở hệ mới.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    if (lastBasemapRef.current === useBasemap) return;
    keepRef.current = {oids: visibleOidsNow(map)};
    switchBasemapView(map, useBasemap);
  }, [mapRef, useBasemap]);

  // Nạp feature theo layer + co khung khi dữ liệu đổi nhánh.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    for (const layer of map.getLayers().getArray()) {
      map.removeLayer(layer);
    }
    featureByOidRef.current.clear();
    featureIndexRef.current = null;
    // Đổi chế độ thì giữ vùng đang xem (đã chuyển ở effect trước); chỉ tự fit
    // khi nạp dữ liệu lần đầu hoặc đổi nhánh, không fit lại lúc bật/tắt nền.
    const modeChanged = lastBasemapRef.current !== useBasemap;
    const keep = keepRef.current;
    keepRef.current = null;
    lastBasemapRef.current = useBasemap;
    loadedOnceRef.current = true;
    if (useBasemap) {
      const base = basemapTileLayer();
      base.set('cadgitBasemap', true);
      map.addLayer(base);
    }
    const format = new GeoJSON();
    const dataProjection = useBasemap ? 'EPSG:4326' : MODEL_PROJECTION;
    const featureProjection = useBasemap ? 'EPSG:3857' : MODEL_PROJECTION;
    let combined: DrawingExtent | null = null;
    const indexItems: IndexItem<string>[] = [];
    const confs = new Map<string, LayerConf>();
    const css = refreshLayerCss();
    for (const layer of layers) {
      confs.set(layer.key, layerConf(layers, layer.key));
      const list = byLayer.get(layer.key) ?? [];
      const read = format.readFeatures(
        {type: 'FeatureCollection', features: list},
        {dataProjection, featureProjection},
      );
      const source = new VectorSource({features: read});
      const vectorOptions = {
        source,
        visible: visible.has(layer.key) && !vectorTilesOn && !(rasterTilesOn && rasterUrl !== undefined),
        style: (feature: FeatureLike) => {
          const props = feature.getProperties() as Record<string, unknown>;
          const key = typeof props.layer === 'string' ? props.layer : '';
          const conf = confs.get(key) ?? {
            color: 'aci:7',
            linetype: 'continuous',
            lineweight: 'default',
          };
          const rawLinetype = typeof props.linetype === 'string' ? props.linetype : 'bylayer';
          const baseStroke = colorOverridesRef.current[key] ?? css.get(key) ?? layerTokenRef.current.get(key) ?? FALLBACK_STROKE;
          const dash = linetypeToDash(resolveLinetype(rawLinetype, conf.linetype));
          const closed = props.closed === true;
          return makeFeatureStyle({stroke: baseStroke, dash, closed});
        },
      };
      const vector = displayMode === 'raster' && rasterUrl === undefined
        ? new VectorImageLayer(vectorOptions)
        : new VectorLayer(vectorOptions);
      vector.set('cadgitLayer', layer.key);
      map.addLayer(vector);
      for (const feature of read) {
        const props = feature.getProperties() as Record<string, unknown>;
        if (typeof props.oid === 'string') {
          featureByOidRef.current.set(props.oid, feature as Feature<Geometry>);
        }
        if (feature.getGeometry() !== undefined) {
          indexItems.push({
            feature: feature as Feature<Geometry>,
            value: layer.key,
            closed: props.closed === true,
          });
        }
        const geometry = feature.getGeometry();
        if (geometry === undefined) continue;
        const extent = geometry.getExtent();
        combined = mergeExtents(combined, {
          minX: extent[0] ?? 0,
          minY: extent[1] ?? 0,
          maxX: extent[2] ?? 0,
          maxY: extent[3] ?? 0,
        });
      }
    }
    if (rasterTilesOn && rasterUrl !== undefined) {
      const raster = new TileLayer({source: new XYZ({url: rasterUrl, maxZoom: 22, transition: 0})});
      raster.set('cadgitRasterTileLayer', true);
      map.addLayer(raster);
    }
    if (vectorTilesOn && mvtUrl !== undefined) {
      const tiles = new VectorTileLayer({
        source: new VectorTileSource({format: new MVT(), url: mvtUrl}),
        style: feature => {
          const props = feature.getProperties() as Record<string, unknown>;
          // PostGIS MVT exposes layer metadata as `layer_key`; accept legacy `layer`
          // too. Unknown metadata must not make the feature disappear entirely.
          const key = typeof props.layer_key === 'string'
            ? props.layer_key
            : typeof props.layer === 'string' ? props.layer : '';
          if (key !== '' && !visibleRef.current.has(key)) return undefined;
          const stroke = colorOverridesRef.current[key] ?? css.get(key) ?? FALLBACK_STROKE;
          const alpha = opacityOverrides[key] ?? 1;
          const geometry = feature.getGeometry();
          const styles = makeFeatureStyle({stroke, opacity: alpha, dash: undefined, closed: false}).map(style => {
            const copy = style.clone();
            if (geometry && simplifyTolerance > 0 && 'simplify' in geometry && typeof geometry.simplify === 'function') {
              copy.setGeometry(geometry.simplify(simplifyTolerance));
            }
            return copy;
          });
          if (showLabels) styles.push(new Style({text: new OlText({text: String(props.oid ?? '').slice(0, 8), overflow: true, font: '10px sans-serif', fill: undefined})}));
          return styles;
        },
      });
      tiles.set('cadgitTileLayer', true);
      map.addLayer(tiles);
    }
    featureIndexRef.current = new FeatureIndex(indexItems);
    extentRef.current = combined;
    if (modeChanged) {
      // Đổi nền: fit vào các object đang xem lúc trước (hệ mới); không có thì toàn bộ.
      const kept = keep === null
        ? null
        : extentOfOids(keep.oids, oid => featureByOidRef.current.get(oid)?.getGeometry()?.getExtent());
      if (kept !== null) {
        map.getView().fit(kept, {padding: [40, 40, 40, 40], maxZoom: FIT_MAX_ZOOM});
      } else if (combined !== null) {
        const fit = fitTargetOf(combined);
        map.getView().fit(fit.extent, {padding: [40, 40, 40, 40], maxZoom: fit.maxZoom});
      }
    } else if (combined !== null) {
      // Khung một điểm có kích thước 0: fitTargetOf nới khung và giới hạn zoom (P7-02a).
      const fit = fitTargetOf(combined);
      map.getView().fit(fit.extent, {padding: [40, 40, 40, 40], maxZoom: fit.maxZoom});
    }
    drawHighlights();
    // Cố ý không phụ thuộc `visible`/`selectedOid`/`hoveredOid`/`dark`: các
    // thay đổi đó chỉ cập nhật lớp phủ/style, không nạp lại feature.
  }, [byLayer, layers, mapRef, useBasemap, displayMode, mvtUrl, rasterUrl, opacityOverrides, simplifyTolerance, showLabels, rasterTilesOn, vectorTilesOn]);

  // Bật/tắt layer, đổi sáng/tối: vẽ lại toàn bộ style của layer.
  // Đổi sáng/tối thì tính lại màu (CSS var của theme đã khác).
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    refreshLayerCss();
    for (const layer of map.getLayers().getArray()) {
      const vector = layer as VectorLayer<Feature>;
      if (layer.get('cadgitTileLayer') === true) {
        layer.changed();
        continue;
      }
      const key = vector.get('cadgitLayer') as string | undefined;
      if (typeof key === 'string') vector.setVisible(visible.has(key));
      vector.changed();
    }
    drawHighlights();
  }, [mapRef, visible, dark, colorOverrides]);

  // Đổi chọn/rê chuột: chỉ vẽ lại canvas phủ 1-2 object, không vẽ lại map.
  useEffect(() => {
    drawHighlights();
  }, [selectedOid]);

  useEffect(() => {
    drawHighlights();
  }, [hoveredOid]);

  // Bật/tắt/đổi tập cờ "Cần xem lại": chỉ vẽ lại lớp phủ.
  useEffect(() => {
    drawHighlights();
  }, [flaggedOids]);

  // Nút "Về toàn cảnh": co khung hình về toàn bộ hình học đã nạp.
  useEffect(() => {
    if (fitSignal === undefined) return;
    const map = mapRef.current;
    const extent = extentRef.current;
    if (map === null || extent === null) return;
    const fit = fitTargetOf(extent);
    map.getView().fit(fit.extent, {padding: [40, 40, 40, 40], maxZoom: fit.maxZoom});
  }, [mapRef, fitSignal]);

  // Bấm dòng object hoặc chọn kết quả tìm oid: zoom tới đúng khung object.
  useEffect(() => {
    if (focusOid === undefined || focusOid === null) return;
    const map = mapRef.current;
    const feature = featureByOidRef.current.get(focusOid);
    if (map === null || feature === undefined) return;
    const extent = extentOfFeature(feature);
    if (extent === null) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.getView().fit(toOlExtent(extent), {
      padding: [80, 80, 80, 80],
      maxZoom: 28,
      duration: reduced ? 0 : 250,
    });
  }, [mapRef, focusOid, focusSignal]);

  function onContainerKey(event: React.KeyboardEvent) {
    if (event.key === 'Escape') onSelect(null);
  }

  return (
    <Box>
      <BasemapStyles />
      <Box sx={{position: 'relative'}}>
        <Box
          ref={containerRef}
          tabIndex={0}
          onKeyDown={onContainerKey}
          onPointerLeave={() => {
            setTooltip(null);
            if (hoveredRef.current !== null) hoverRef.current(null);
          }}
          role="application"
          aria-label="Bản đồ bản vẽ (kéo để di chuyển, lăn chuột để phóng)"
          className={useBasemap && dark ? 'cadgit-map cadgit-map--dark' : 'cadgit-map'}
          sx={{
            width: '100%',
            height: ['320px', '420px', '520px'],
            border: 1,
            borderColor: 'border.default',
            borderRadius: 2,
            bg: 'canvas.subtle',
            overflow: 'hidden',
            cursor: 'grab',
            '&:focus-visible': {outline: '2px solid var(--fgColor-accent)', outlineOffset: '2px'},
          }}
        />
        <canvas
          ref={highlightCanvasRef}
          aria-hidden="true"
          className="cadgit-highlight"
          style={{position: 'absolute', top: 0, left: 0, pointerEvents: 'none', zIndex: 1}}
        />
        {tooltip !== null ? (
          <MapTooltip
            info={tooltip.info}
            x={tooltip.x}
            y={tooltip.y}
            containerWidth={tooltip.width}
            containerHeight={tooltip.height}
          />
        ) : null}
      </Box>
      {useBasemap ? <BasemapAttribution /> : null}
      <Text sx={{color: 'fg.muted', fontSize: 1, mt: 1, display: 'block'}}>
        Rê chuột để xem object; bấm một object để xem thông tin, bấm nền trống hoặc phím Escape để bỏ chọn.
      </Text>
    </Box>
  );
}

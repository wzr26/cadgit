import {useEffect, useMemo, useRef, useState} from 'react';
import {Box, Text} from '@primer/react';
import {useParams} from 'react-router-dom';
import GeoJSON from 'ol/format/GeoJSON';
import OlMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import View from 'ol/View';
import {defaults as defaultControls} from 'ol/control';
import type Feature from 'ol/Feature';
import type {FeatureLike} from 'ol/Feature';
import type {Geometry} from 'ol/geom';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';

import {api, type DiffGeoJSON, type DisplayFeature} from '../api/client';
import {useRepo} from '../api/queries';
import {FIT_MAX_ZOOM, MODEL_PROJECTION, fitTargetOf, mergeExtents, toOlExtent} from '../lib/modelProjection';
import type {DrawingExtent} from '../lib/modelProjection';
import {DIFF_STYLE, type DiffKind} from '../lib/diffStyle';
import {makeFeatureStyle} from '../lib/featureStyle';
import {FeatureIndex, type IndexItem} from '../lib/featureIndex';
import {paintHighlights} from '../lib/highlightCanvas';
import {createRafThrottle} from '../lib/hoverScheduler';
import {useColorMode} from '../theme/ColorMode';
import {
  BasemapAttribution,
  BasemapStyles,
  BasemapToggle,
  basemapTileLayer,
  repoGeoref,
  switchBasemapView,
  useBasemapPref,
  visibleOidsNow,
} from './BasemapToggle';
import {extentOfOids} from '../lib/viewKeep';
import type {ChangeSelection} from './ChangeList';
import {MapTooltip} from './MapTooltip';

const SETS: DiffKind[] = ['added', 'removed', 'modifiedOld', 'modifiedNew', 'moved'];

function setFeatures(diff: DiffGeoJSON, kind: DiffKind): DisplayFeature[] {
  const collection = diff[kind];
  if (collection === undefined || collection === null) return [];
  return (collection.features ?? []) as DisplayFeature[];
}

function oidOf(feature: Feature<Geometry>): string | null {
  const props = feature.getProperties() as Record<string, unknown>;
  return typeof props.oid === 'string' ? props.oid : null;
}

/**
 * Bản đồ diff của commit (P6-03): 5 tập tô màu theo `DIFF_STYLE`, bấm
 * object ↔ chọn dòng thay đổi, chọn dòng thì tô sáng + zoom. Chú giải màu
 * nằm ở `DiffLegend` (màu + nét + biểu tượng + nhãn chữ).
 */
export function DiffMap({
  diff,
  selection,
  onSelectChange,
}: {
  diff: DiffGeoJSON;
  selection: ChangeSelection;
  onSelectChange: (selection: ChangeSelection) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const highlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mapRef = useRef<OlMap | null>(null);
  const selectRef = useRef(onSelectChange);
  selectRef.current = onSelectChange;
  const selectionRef = useRef<ChangeSelection>(selection);
  selectionRef.current = selection;
  const hoveredRef = useRef<{oid: string; kind: DiffKind} | null>(null);
  const hoveredFeatureRef = useRef<Feature<Geometry> | null>(null);
  const featureIndexRef = useRef<FeatureIndex<DiffKind> | null>(null);

  const params = useParams();
  const owner = params.owner ?? '';
  const repoName = params.repo ?? '';
  const repoQuery = useRepo(owner, repoName);
  const georef = useMemo(() => repoGeoref(repoQuery.data), [repoQuery.data]);
  const [basemapOn, setBasemapOn] = useBasemapPref(owner, repoName);
  const [wgsDiff, setWgsDiff] = useState<DiffGeoJSON | null>(null);
  const {dark} = useColorMode();
  const lastBasemapRef = useRef(false);
  // Oid các object trong khung nhìn lúc đổi chế độ nền; fit lại sau khi nạp dữ liệu mới.
  const keepRef = useRef<{oids: string[]} | null>(null);

  // Đường dẫn diff của đúng trang đang xem (commit hoặc compare) để xin bản WGS 84.
  const diffPath = useMemo(() => {
    if (params.hash !== undefined) {
      const hash = decodeURIComponent(params.hash);
      return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/commits/${encodeURIComponent(hash)}/diff`;
    }
    if (params.range !== undefined) {
      const range = decodeURIComponent(params.range);
      return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/compare/${encodeURIComponent(range)}`;
    }
    return null;
  }, [owner, repoName, params.hash, params.range]);

  useEffect(() => {
    if (georef === null || diffPath === null) {
      setWgsDiff(null);
      return;
    }
    let cancelled = false;
    const query =
      params.hash !== undefined
        ? {crs: 'EPSG:4326'}
        : {format: 'geojson', crs: 'EPSG:4326'};
    void api<DiffGeoJSON>(diffPath, {query})
      .then(value => {
        if (!cancelled) setWgsDiff(value);
      })
      .catch(() => {
        if (!cancelled) setWgsDiff(null);
      });
    return () => {
      cancelled = true;
    };
  }, [georef, diffPath, diff, params.hash]);

  const useBasemap = basemapOn && georef !== null && wgsDiff !== null;
  const shownDiff = useBasemap && wgsDiff !== null ? wgsDiff : diff;

  const [tooltip, setTooltip] = useState<{
    oid: string;
    kind: DiffKind;
    entityType: string;
    layerName: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const counts = useMemo(() => {
    const result = new Map<DiffKind, number>();
    for (const kind of SETS) result.set(kind, setFeatures(shownDiff, kind).length);
    return result;
  }, [shownDiff]);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  /** Vẽ object diff đang rê chuột lên canvas phủ (1 feature, không đụng layer). */
  function drawHover(): void {
    const map = mapRef.current;
    if (map === null) return;
    const hovered = hoveredRef.current;
    const feature = hoveredFeatureRef.current;
    if (hovered === null || feature === null) {
      paintHighlights(highlightCanvasRef.current, map, []);
      return;
    }
    const style = DIFF_STYLE[hovered.kind];
    paintHighlights(highlightCanvasRef.current, map, [
      {
        feature,
        stroke: style.stroke,
        dash: style.dash,
        width: 4,
        closed: feature.getProperties().closed === true,
      },
    ]);
  }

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

    const onClick = (event: MapBrowserEvent<UIEvent>) => {
      const resolution = map.getView().getResolution() ?? 0;
      const hit = featureIndexRef.current?.closest(event.coordinate, resolution * 2) ?? null;
      if (hit === null) {
        selectRef.current(null);
        return;
      }
      const oid = oidOf(hit.item.feature);
      selectRef.current(oid === null ? null : {kind: 'change', oid});
    };
    map.on('click', onClick);

    const clearHover = () => {
      hoveredRef.current = null;
      hoveredFeatureRef.current = null;
      drawHover();
    };
    const scheduleHover = createRafThrottle<{
      coordinate: number[];
      x: number;
      y: number;
      width: number;
      height: number;
    }>(({coordinate, x, y, width, height}) => {
      const resolution = map.getView().getResolution() ?? 0;
      const hit = featureIndexRef.current?.closest(coordinate, resolution * 2) ?? null;
      if (hit === null) {
        clearHover();
        setTooltip(null);
        return;
      }
      const found = hit.item.feature;
      const hitKind = hit.item.value;
      const oid = oidOf(found);
      if (oid === null) {
        clearHover();
        setTooltip(null);
        return;
      }
      const props = found.getProperties() as Record<string, unknown>;
      if (hoveredRef.current?.oid !== oid || hoveredRef.current?.kind !== hitKind) {
        hoveredRef.current = {oid, kind: hitKind};
        hoveredFeatureRef.current = found;
        drawHover();
      }
      setTooltip({
        oid,
        kind: hitKind,
        entityType: typeof props.type === 'string' ? props.type : '?',
        layerName: typeof props.layer === 'string' ? props.layer : '',
        x,
        y,
        width,
        height,
      });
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
    map.on('postrender', drawHover);

    const resize = new ResizeObserver(() => {
      map.updateSize();
    });
    resize.observe(container);
    return () => {
      resize.disconnect();
      map.un('pointermove', onPointerMove);
      map.un('postrender', drawHover);
      map.setTarget(undefined);
      mapRef.current = null;
    };
  }, []);

  // Đổi chế độ nền: ghi lại object đang trong khung nhìn (hệ cũ), rồi chuyển projection.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    if (lastBasemapRef.current === useBasemap) return;
    keepRef.current = {oids: visibleOidsNow(map)};
    switchBasemapView(map, useBasemap);
  }, [useBasemap]);

  // Nạp 5 tập + co khung khi diff đổi.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    for (const layer of map.getLayers().getArray()) {
      map.removeLayer(layer);
    }
    hoveredRef.current = null;
    hoveredFeatureRef.current = null;
    featureIndexRef.current = null;
    setTooltip(null);
    const modeChanged = lastBasemapRef.current !== useBasemap;
    const keep = keepRef.current;
    keepRef.current = null;
    lastBasemapRef.current = useBasemap;
    if (useBasemap) {
      const base = basemapTileLayer();
      base.set('cadgitBasemap', true);
      map.addLayer(base);
    }
    const format = new GeoJSON();
    const dataProjection = useBasemap ? 'EPSG:4326' : MODEL_PROJECTION;
    const featureProjection = useBasemap ? 'EPSG:3857' : MODEL_PROJECTION;
    let combined: DrawingExtent | null = null;
    const indexItems: IndexItem<DiffKind>[] = [];
    const extentByOid = new Map<string, number[]>();
    for (const kind of SETS) {
      const list = setFeatures(shownDiff, kind);
      if (list.length === 0) continue;
      const style = DIFF_STYLE[kind];
      const read = format.readFeatures(
        {type: 'FeatureCollection', features: list},
        {dataProjection, featureProjection},
      );
      const source = new VectorSource({features: read});
      const vector = new VectorLayer({
        source,
        style: (feature: FeatureLike) => {
          const oid = oidOf(feature as Feature<Geometry>);
          const selected =
            selectionRef.current?.kind === 'change' && oid === selectionRef.current.oid;
          return makeFeatureStyle({
            stroke: style.stroke,
            dash: style.dash,
            closed: (feature.getProperties() as Record<string, unknown>).closed === true,
            width: style.width,
            selected,
          });
        },
      });
      vector.set('cadgitDiffKind', kind);
      map.addLayer(vector);
      for (const feature of read) {
        if (feature.getGeometry() !== undefined) {
          indexItems.push({
            feature: feature as Feature<Geometry>,
            value: kind,
            closed: (feature.getProperties() as Record<string, unknown>).closed === true,
          });
        }
        const geometry = feature.getGeometry();
        if (geometry === undefined) continue;
        const extent = geometry.getExtent();
        const oid = oidOf(feature as Feature<Geometry>);
        if (oid !== null) extentByOid.set(oid, extent);
        combined = mergeExtents(combined, {
          minX: extent[0] ?? 0,
          minY: extent[1] ?? 0,
          maxX: extent[2] ?? 0,
          maxY: extent[3] ?? 0,
        });
      }
    }
    featureIndexRef.current = new FeatureIndex(indexItems);
    if (modeChanged) {
      // Đổi nền: fit vào các object đang xem lúc trước (hệ mới); không có thì toàn bộ.
      const kept = keep === null ? null : extentOfOids(keep.oids, oid => extentByOid.get(oid));
      if (kept !== null) {
        map.getView().fit(kept, {padding: [40, 40, 40, 40], maxZoom: FIT_MAX_ZOOM});
      } else if (combined !== null) {
        const fit = fitTargetOf(combined);
        map.getView().fit(fit.extent, {padding: [40, 40, 40, 40], maxZoom: fit.maxZoom});
      }
    } else if (combined !== null) {
      const fit = fitTargetOf(combined);
      map.getView().fit(fit.extent, {padding: [40, 40, 40, 40], maxZoom: fit.maxZoom});
    }
    drawHover();
  }, [shownDiff, useBasemap]);

  // Chọn dòng thì tô sáng + zoom tới object.
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    for (const layer of map.getLayers().getArray()) {
      (layer as VectorLayer<Feature>).changed();
    }
    if (selection?.kind !== 'change') return;
    let target: DrawingExtent | null = null;
    for (const layer of map.getLayers().getArray()) {
      const source = (layer as VectorLayer<Feature>).getSource();
      if (source === null) continue;
      for (const feature of source.getFeatures()) {
        if (oidOf(feature) !== selection.oid) continue;
        const geometry = feature.getGeometry();
        if (geometry === undefined) continue;
        const extent = geometry.getExtent();
        target = mergeExtents(target, {
          minX: extent[0] ?? 0,
          minY: extent[1] ?? 0,
          maxX: extent[2] ?? 0,
          maxY: extent[3] ?? 0,
        });
      }
    }
    if (target !== null) {
      map.getView().fit(toOlExtent(target), {padding: [80, 80, 80, 80], maxZoom: 28, duration: 250});
    }
  }, [selection]);

  if (total === 0) return null;

  return (
    <Box>
      <BasemapStyles />
      {georef !== null ? (
        <Box sx={{display: 'flex', justifyContent: 'flex-end', mb: 1}}>
          <BasemapToggle
            checked={useBasemap}
            onChange={setBasemapOn}
            loading={wgsDiff === null}
          />
        </Box>
      ) : null}
      <Box sx={{position: 'relative'}}>
        <Box
          ref={containerRef}
          tabIndex={0}
          onKeyDown={event => {
            if (event.key === 'Escape') selectRef.current(null);
          }}
          onPointerLeave={() => {
            hoveredRef.current = null;
            hoveredFeatureRef.current = null;
            drawHover();
            setTooltip(null);
          }}
          role="application"
          aria-label="Bản đồ diff của commit"
          className={useBasemap && dark ? 'cadgit-map cadgit-map--dark' : 'cadgit-map'}
          sx={{
            width: '100%',
            height: ['320px', '420px', '520px'],
            border: 1,
            borderColor: 'border.default',
            borderRadius: 2,
            bg: 'canvas.subtle',
            overflow: 'hidden',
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
            info={{
              oid: tooltip.oid,
              entityType: tooltip.entityType,
              layerName: tooltip.layerName,
              status: DIFF_STYLE[tooltip.kind].label,
            }}
            x={tooltip.x}
            y={tooltip.y}
            containerWidth={tooltip.width}
            containerHeight={tooltip.height}
          />
        ) : null}
      </Box>
      {useBasemap ? <BasemapAttribution /> : null}
      <Text sx={{color: 'fg.muted', fontSize: 1, mt: 1, display: 'block'}}>
        Rê chuột để xem trạng thái object; bấm một object để chọn dòng thay đổi tương ứng.
      </Text>
    </Box>
  );
}

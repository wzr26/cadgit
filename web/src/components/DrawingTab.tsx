import {useEffect, useMemo, useRef, useState} from 'react';
import type OlMap from 'ol/Map';
import {Box, Button, Checkbox, Heading, Link, RelativeTime, Text, TextInput, Truncate} from '@primer/react';
import {Link as RouterLink} from 'react-router-dom';
import {AlertIcon, SearchIcon} from '@primer/octicons-react';

import {api, type DisplayFeature, type FeatureCollection, type Repo} from '../api/client';
import {useImpactFlags} from '../api/impactQueries';
import {useBranches, useCommitDetail, useFeatures, useLayers, useStats} from '../api/queries';
import {Avatar} from '../components/Avatar';
import {BasemapToggle, repoGeoref, useBasemapPref} from '../components/BasemapToggle';
import {BranchSelector} from '../components/BranchSelector';
import {CloneBox} from '../components/CloneBox';
import {LayerList} from '../components/LayerList';
import {LayerWatchPanel} from '../components/LayerWatchPanel';
import {MapView, selectedObjectFromRow, type SelectedObject} from '../components/MapView';
import {ObjectPanel} from '../components/ObjectPanel';
import {ObjectSearch} from '../components/ObjectSearch';
import {ObjectTree} from '../components/ObjectTree';
import {ImpactFlagsPanel} from '../components/ImpactFlagsPanel';
import {EmptyState, ErrorState, LoadingState} from '../components/states';
import {formatPercent} from '../lib/formatPercent';
import {LAYER_COLOR_TOKENS, layerDisplayColor} from '../lib/layerColor';
import {buildObjectRows, type ObjectRow} from '../lib/objectList';
import {shortBranchName} from '../lib/modelProjection';
import {useColorMode} from '../theme/ColorMode';
import {readMapStyles, writeMapStyles, simplificationTolerance} from '../lib/mapStyles';

const WRITABLE = new Set(['write', 'maintain', 'admin']);
const LEGEND_LIMIT = 12;

/**
 * Tab Bản vẽ theo bố cục trang repo của GitHub (P6-10, P6-13).
 *
 * - Thanh: chọn nhánh, "N nhánh" (liên kết tới Branches), ô "Lọc layer…",
 *   nút Clone.
 * - Cột chính (3/4): dòng commit mới nhất, rồi **bản vẽ** (để bản đồ nằm
 *   trong màn hình đầu kể cả khi repo có 70 layer), rồi khung danh sách layer
 *   thu gọn 10 dòng (P6-13).
 * - Cột phải (1/4): Giới thiệu, Người đóng góp, Kiểu object. Khổ dưới
 *   1012px thì cột phải xuống dưới.
 */
export function DrawingTab({
  owner,
  repo,
  branchParam,
  defaultBranch,
  myPermission,
}: {
  owner: string;
  repo: Repo;
  branchParam: string | null;
  defaultBranch: string;
  myPermission: string;
}) {
  const branchesQuery = useBranches(owner, repo.name);
  const {dark} = useColorMode();
  const mapRef = useRef<OlMap | null>(null);
  const georef = useMemo(() => repoGeoref(repo), [repo]);
  const [basemapOn, setBasemapOn] = useBasemapPref(owner, repo.name);
  const [wgsFeatures, setWgsFeatures] = useState<DisplayFeature[] | null>(null);

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);
  const resolvedBranch = useMemo(() => {
    if (branchParam !== null) return branchParam;
    return defaultBranch;
  }, [branchParam, defaultBranch]);

  const ready = branchesQuery.isSuccess;
  const hasBranches = ready && (branchesQuery.data?.length ?? 0) > 0;
  const isHash = /^[0-9a-f]{64}$/i.test(resolvedBranch);
  const hashDetailQuery = useCommitDetail(owner, repo.name, resolvedBranch, isHash && ready);
  const layersQuery = useLayers(owner, repo.name, resolvedBranch, ready && (hasBranches || isHash));
  const featuresQuery = useFeatures(owner, repo.name, resolvedBranch, ready && (hasBranches || isHash));
  const statsQuery = useStats(owner, repo.name, resolvedBranch, ready);
  // P7-07: cờ "Cần xem lại" của nhánh đang xem (server chỉ ghi cờ cho nhánh mặc định).
  const flagsQuery = useImpactFlags(owner, repo.name, resolvedBranch, 'open', ready && (hasBranches || isHash));
  const [showFlagged, setShowFlagged] = useState(true);
  const [flagLayer, setFlagLayer] = useState('');

  const [checked, setChecked] = useState<ReadonlySet<string> | null>(null);
  const [soloKey, setSoloKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedObject | null>(null);
  const [hoveredOid, setHoveredOid] = useState<string | null>(null);
  const [focus, setFocus] = useState<{oid: string; signal: number} | null>(null);
  const [layerFilter, setLayerFilter] = useState('');
  const [fitKey, setFitKey] = useState(0);
  const [displayMode, setDisplayMode] = useState<'raster' | 'vector-tile'>('raster');
  const [styleLayer, setStyleLayer] = useState('');
  const [colorOverrides, setColorOverrides] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(readMapStyles(owner, repo.name).layers).map(([key, style]) => [key, style.color])));
  const [opacityOverrides, setOpacityOverrides] = useState<Record<string, number>>(() => Object.fromEntries(Object.entries(readMapStyles(owner, repo.name).layers).map(([key, style]) => [key, style.opacity])));
  const [mapStylePrefs] = useState(() => readMapStyles(owner, repo.name));

  // Đổi nhánh thì bỏ chọn/solo, hiện lại đủ layer, xóa lọc.
  useEffect(() => {
    setChecked(null);
    setSoloKey(null);
    setSelected(null);
    setHoveredOid(null);
    setFocus(null);
    setLayerFilter('');
    setFlagLayer('');
  }, [owner, repo, resolvedBranch]);

  // Nạp sẵn GeoJSON WGS 84 (repo có georef mới gọi) để bật nền ngay, không đợi
  // mạng lúc người dùng bấm công tắc. Tắt nền thì dùng dữ liệu bản vẽ như cũ.
  useEffect(() => {
    if (georef === null || !ready || !(hasBranches || isHash)) {
      setWgsFeatures(null);
      return;
    }
    let cancelled = false;
    void api<FeatureCollection>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/features`,
      {query: {ref: resolvedBranch, crs: 'EPSG:4326'}},
    )
      .then(collection => {
        if (!cancelled) setWgsFeatures(collection.features);
      })
      .catch(() => {
        if (!cancelled) setWgsFeatures(null);
      });
    return () => {
      cancelled = true;
    };
  }, [georef, owner, repo.name, resolvedBranch, ready, hasBranches, isHash]);

  const activeBasemap = basemapOn && georef !== null && wgsFeatures !== null;
  useEffect(() => {
    if (!activeBasemap && displayMode === 'vector-tile') setDisplayMode('raster');
  }, [activeBasemap, displayMode]);
  const layers = useMemo(() => layersQuery.data ?? [], [layersQuery.data]);
  const features = useMemo(
    () => (activeBasemap ? wgsFeatures : (featuresQuery.data?.features ?? [])),
    [activeBasemap, wgsFeatures, featuresQuery.data],
  );
  const objectRows = useMemo(() => buildObjectRows(features, layers), [features, layers]);
  const openFlags = useMemo(() => flagsQuery.data?.flags ?? [], [flagsQuery.data]);
  const flaggedOids = useMemo<ReadonlySet<string>>(
    () =>
      new Set(
        showFlagged
          ? openFlags.filter(flag => flagLayer === '' || (flag.targetLayer ?? '') === flagLayer).map(flag => flag.targetOid)
          : [],
      ),
    [openFlags, showFlagged, flagLayer],
  );
  const layerNames = useMemo(() => new Map(layers.map(layer => [layer.key, layer.name])), [layers]);
  const stats = statsQuery.data ?? null;

  const needle = layerFilter.trim().toLowerCase();
  const shownLayers = useMemo(
    () =>
      needle === ''
        ? layers
        : layers.filter(
            layer =>
              layer.name.toLowerCase().includes(needle) || layer.key.toLowerCase().includes(needle),
          ),
    [layers, needle],
  );

  const visible: ReadonlySet<string> = useMemo(() => {
    if (checked !== null) return checked;
    return new Set(layers.map(layer => layer.key));
  }, [checked, layers]);

  // Chú giải: chỉ layer đang hiện, nhiều object trước, tối đa 12 chip để không
  // đẩy bản đồ và danh sách layer xuống quá xa khi có 70 layer.
  const legendLayers = useMemo(() => {
    const shown = layers.filter(layer =>
      soloKey === null ? visible.has(layer.key) : soloKey === layer.key,
    );
    return [...shown]
      .sort((left, right) => right.objectCount - left.objectCount || left.name.localeCompare(right.name))
      .slice(0, LEGEND_LIMIT);
  }, [layers, visible, soloKey]);
  const legendShownCount = layers.filter(layer =>
    soloKey === null ? visible.has(layer.key) : soloKey === layer.key,
  ).length;
  const legendHidden = legendShownCount - legendLayers.length;

  if (branchesQuery.isLoading) return <LoadingState label="Đang tải nhánh…" />;
  if (branchesQuery.isError) {
    return (
      <ErrorState
        message="Không tải được danh sách nhánh."
        onRetry={() => {
          void branchesQuery.refetch();
        }}
      />
    );
  }
  if (branches.length === 0) {
    return WRITABLE.has(myPermission) ? (
      <EmptyState
        title="Kho bản vẽ chưa có commit nào"
        description="Trong AutoCAD: CG_INIT để tạo bản vẽ, CG_COMMIT để commit, CG_PUSH để đẩy lên."
      />
    ) : (
      <EmptyState title="Kho bản vẽ chưa có nội dung" description="Chủ kho bản vẽ chưa đẩy commit nào lên." />
    );
  }

  const headCommit = isHash
    ? (hashDetailQuery.data ?? undefined)
    : (branches.find(branch => shortBranchName(branch.name) === shortBranchName(resolvedBranch))?.commit ??
      branches.find(branch => branch.isDefault)?.commit ??
      branches[0]?.commit);
  if (isHash && hashDetailQuery.isLoading) return <LoadingState label="Đang tải commit…" />;
  if (isHash && hashDetailQuery.isError) {
    return (
      <ErrorState
        message="Không tải được commit (có thể sai mã hash)."
        onRetry={() => {
          void hashDetailQuery.refetch();
        }}
      />
    );
  }
  const loadingData = layersQuery.isLoading || featuresQuery.isLoading;
  const dataError = layersQuery.isError || featuresQuery.isError;

  function toggleLayer(key: string) {
    setSoloKey(null);
    setChecked(prev => {
      const base = prev ?? new Set(layers.map(layer => layer.key));
      const next = new Set(base);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function soloLayer(key: string) {
    setSoloKey(prev => (prev === key ? null : key));
    setChecked(null);
  }

  function hideAllLayers() {
    setSoloKey(null);
    setChecked(new Set());
  }

  function showAllLayers() {
    setSoloKey(null);
    setChecked(new Set(layers.map(layer => layer.key)));
  }

  /** Bấm dòng/tìm oid: mở panel + zoom bản đồ tới đúng object. */
  function pickObject(row: ObjectRow) {
    setSelected(selectedObjectFromRow(row, layers, dark));
    setHoveredOid(row.oid);
    setFocus(previous => ({oid: row.oid, signal: (previous?.signal ?? 0) + 1}));
  }

  const totalObjects = stats?.objectCount ?? 0;
  const objectTypes = stats?.objectTypes ?? [];

  return (
    <Box>
      <Box sx={{display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', mb: 3}}>
        <BranchSelector
          owner={owner}
          repo={repo.name}
          branches={branches}
          current={resolvedBranch}
          defaultBranch={defaultBranch}
        />
        <Box sx={{flexGrow: 1}} />
        <TextInput
          leadingVisual={SearchIcon}
          aria-label="Lọc layer theo tên"
          placeholder="Lọc layer…"
          value={layerFilter}
          onChange={e => {
            setLayerFilter(e.target.value);
          }}
          sx={{width: ['100%', '240px']}}
        />
        <CloneBox owner={owner} repo={repo.name} serverUrl={window.location.origin} />
      </Box>
      {loadingData ? (
        <LoadingState label="Đang tải layer và hình học…" />
      ) : dataError ? (
        <ErrorState
          message="Không tải được dữ liệu bản vẽ (có thể nhánh không tồn tại)."
          onRetry={() => {
            void layersQuery.refetch();
            void featuresQuery.refetch();
          }}
        />
      ) : layers.length === 0 ? (
        <EmptyState title="Chưa có layer nào" description="Nhánh này chưa theo dõi layer nào." />
      ) : (
        <Box
          sx={{
            display: 'flex',
            flexDirection: ['column', 'column', 'row'],
            gap: 3,
            alignItems: 'flex-start',
          }}
        >
          <Box sx={{flexGrow: 1, minWidth: 0, width: ['100%', '100%', 'auto']}}>
            {headCommit !== undefined ? (
              <Box
                as="section"
                aria-label="Commit mới nhất"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  p: 2,
                  bg: 'canvas.subtle',
                  border: 1,
                  borderColor: 'border.default',
                  borderRadius: 2,
                  mb: 3,
                  flexWrap: 'wrap',
                }}
              >
                <Avatar login={headCommit.author.login ?? headCommit.author.name} kind="user" size={20} />
                <Text sx={{fontWeight: '600', fontSize: 1}}>{headCommit.author.name}</Text>
                <Truncate title={headCommit.message} sx={{fontSize: 1, maxWidth: '320px'}}>
                  <Link as={RouterLink} to={`/${owner}/${repo.name}/commit/${headCommit.hash}`}>
                    {headCommit.message}
                  </Link>
                </Truncate>
                <Text className="mono" sx={{fontSize: 1, color: 'fg.muted'}}>
                  {headCommit.hash.slice(0, 8)}
                </Text>
                <Text sx={{color: 'fg.muted', fontSize: 1}}>
                  <RelativeTime datetime={headCommit.time} />
                </Text>
                <Box sx={{flexGrow: 1}} />
                {statsQuery.isSuccess && stats !== null ? (
                  <Link
                    as={RouterLink}
                    to={`/${owner}/${repo.name}/commits/${encodeURIComponent(resolvedBranch)}`}
                    sx={{fontSize: 1, fontWeight: '600', whiteSpace: 'nowrap'}}
                  >
                    {stats.commitCount} commits
                  </Link>
                ) : null}
              </Box>
            ) : null}
            <Box
              as="section"
              aria-label={`Bản vẽ ${resolvedBranch}`}
              sx={{border: 1, borderColor: 'border.default', borderRadius: 2, mb: 3}}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  p: 2,
                  borderBottom: 1,
                  borderColor: 'border.default',
                  flexWrap: 'wrap',
                }}
              >
                <Heading as="h2" sx={{fontSize: 1}}>
                  Bản vẽ · {shortBranchName(resolvedBranch)}
                </Heading>
                <Text sx={{color: 'fg.muted', fontSize: 1}}>
                  {layers.length} layer · {totalObjects} object
                </Text>
                <Box sx={{flexGrow: 1}} />
                {openFlags.length > 0 ? (
                  <Box as="label" sx={{display: 'flex', alignItems: 'center', gap: 1, fontSize: 1, cursor: 'pointer'}}>
                    <Checkbox
                      checked={showFlagged}
                      onChange={event => {
                        setShowFlagged(event.target.checked);
                      }}
                    />
                    <Box sx={{color: 'attention.fg', display: 'flex'}}>
                      <AlertIcon size={16} aria-hidden="true" />
                    </Box>
                    Cần xem lại ({openFlags.length})
                  </Box>
                ) : null}
                {georef !== null ? (
                  <BasemapToggle
                    checked={activeBasemap}
                    onChange={setBasemapOn}
                    loading={wgsFeatures === null}
                  />
                ) : (
                  <Text sx={{fontSize: 1, color: 'fg.muted', maxWidth: '320px'}}>
                    Muốn xem bản vẽ phủ lên OpenStreetMap? Hãy cấu hình vị trí địa lý cho kho trong{' '}
                    <Link as={RouterLink} to={`/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/settings`}>
                      cài đặt kho
                    </Link>
                    . Cần quyền maintain để thay đổi cấu hình này.
                  </Text>
                )}
                <label style={{display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12}}>
                  Render
                  <select value={displayMode} onChange={event => setDisplayMode(event.target.value as typeof displayMode)}>
                    <option value="raster" disabled={georef === null || !activeBasemap}>Raster tiles (PNG)</option>
                    <option value="vector-tile" disabled={georef === null || !activeBasemap}>Vector tiles</option>
                  </select>
                </label>
                {layers.length > 0 ? (
                  <label style={{display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12}}>
                    Style
                    <select value={styleLayer || layers[0]?.key || ''} onChange={event => setStyleLayer(event.target.value)}>
                      {layers.map(layer => <option key={layer.key} value={layer.key}>{layer.name}</option>)}
                    </select>
                    <input
                      aria-label="Layer color"
                      type="color"
                      value={colorOverrides[styleLayer || layers[0]?.key || ''] ?? '#3388ff'}
                      onChange={event => setColorOverrides(previous => ({...previous, [styleLayer || layers[0]?.key || '']: event.target.value}))}
                    />
                  </label>
                ) : null}
                <Link href={`${window.location.protocol}//${window.location.hostname}:3100/viewer/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}?ref=${encodeURIComponent(resolvedBranch)}`} target="_blank" rel="noreferrer">
                  Open map viewer
                </Link>
                <Link as={RouterLink} to={`/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/map-styles?ref=${encodeURIComponent(resolvedBranch)}`}>
                  Styles
                </Link>
                <Button
                  size="small"
                  variant="invisible"
                  onClick={() => {
                    setFitKey(key => key + 1);
                  }}
                >
                  Về toàn cảnh
                </Button>
              </Box>
              <Box sx={{p: 2}}>
                {features.length === 0 ? (
                  <EmptyState title="Nhánh này chưa có object nào" />
                ) : (
                  <MapView
                    layers={layers}
                    features={features}
                    visible={soloKey === null ? visible : new Set([soloKey])}
                    selectedOid={selected?.oid ?? null}
                    hoveredOid={hoveredOid}
                    dark={dark}
                    onSelect={setSelected}
                    onHover={info => {
                      setHoveredOid(info?.oid ?? null);
                    }}
                    mapRef={mapRef}
                    fitSignal={fitKey}
                    focusOid={focus?.oid ?? null}
                    focusSignal={focus?.signal ?? 0}
                    basemapOn={activeBasemap}
                    georef={georef}
                    flaggedOids={flaggedOids}
                    displayMode={displayMode}
                    colorOverrides={colorOverrides}
                    opacityOverrides={opacityOverrides}
                    simplifyTolerance={simplificationTolerance(mapStylePrefs.simplification)}
                    showLabels={mapStylePrefs.showLabels}
                    mvtUrl={activeBasemap ? `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/tiles/{z}/{x}/{y}.mvt?ref=${encodeURIComponent(resolvedBranch)}` : undefined}
                    rasterUrl={activeBasemap ? `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo.name)}/raster/{z}/{x}/{y}.png?ref=${encodeURIComponent(resolvedBranch)}&colors=${encodeURIComponent(JSON.stringify(colorOverrides))}` : undefined}
                  />
                )}
                <Box
                  sx={{display: 'flex', gap: 2, mt: 2, flexWrap: 'wrap', alignItems: 'center'}}
                  aria-label="Chú giải màu layer"
                >
                  {legendLayers.map(layer => (
                    <Box key={layer.key} sx={{display: 'flex', alignItems: 'center', gap: 1}}>
                      <Box
                        aria-hidden="true"
                        sx={{
                          width: 12,
                          height: 12,
                          borderRadius: '3px',
                          flexShrink: 0,
                          bg: colorOverrides[layer.key] ?? layerDisplayColor(
                            {key: layer.key, props: (layer.props ?? {}) as {color?: unknown}},
                            {dark},
                          ),
                        }}
                      />
                      <Text sx={{fontSize: 1, color: 'fg.muted'}}>{layer.name}</Text>
                    </Box>
                  ))}
                  {legendHidden > 0 ? (
                    <Text sx={{fontSize: 1, color: 'fg.muted'}}>và {legendHidden} layer khác</Text>
                  ) : null}
                </Box>
                {selected !== null ? (
                  <Box sx={{mt: 2}}>
                    <ObjectPanel
                      info={selected}
                      owner={owner}
                      repo={repo.name}
                      onClose={() => {
                        setSelected(null);
                      }}
                    />
                  </Box>
                ) : null}
              </Box>
            </Box>
            {openFlags.length > 0 ? (
              <ImpactFlagsPanel
                owner={owner}
                repo={repo.name}
                units={repo.units}
                flags={openFlags}
                layerNames={layerNames}
                layerFilter={flagLayer}
                onLayerFilter={setFlagLayer}
                canWrite={WRITABLE.has(myPermission)}
                onShowOnMap={oid => {
                  setFocus(previous => ({oid, signal: (previous?.signal ?? 0) + 1}));
                  setHoveredOid(oid);
                }}
              />
            ) : null}
            <Box
              as="section"
              aria-label="Danh sách layer"
              sx={{border: 1, borderColor: 'border.default', borderRadius: 2}}
            >
              <Box sx={{p: 2}}>
                <Box sx={{display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: 2}}>
                  <Heading as="h2" sx={{fontSize: 1}}>
                    Layer ({shownLayers.length}/{layers.length})
                  </Heading>
                  <Box sx={{flexGrow: 1}} />
                  <Button size="small" variant="invisible" onClick={hideAllLayers}>
                    Ẩn tất cả
                  </Button>
                  <Button size="small" variant="invisible" onClick={showAllLayers}>
                    Hiện tất cả
                  </Button>
                </Box>
                {shownLayers.length === 0 ? (
                  <Text sx={{color: 'fg.muted', fontSize: 1}}>
                    Không có layer nào khớp “{layerFilter.trim()}”.
                  </Text>
                ) : (
                  <LayerList
                    layers={shownLayers}
                    visible={visible}
                    soloKey={soloKey}
                    dark={dark}
                    onToggle={toggleLayer}
                    onSolo={soloLayer}
                    watch={{owner, repo: repo.name}}
                  />
                )}
                <LayerWatchPanel owner={owner} repo={repo.name} />
              </Box>
            </Box>
          </Box>
          <Box sx={{width: ['100%', '100%', '300px'], flexShrink: 0}}>
            <Box
              key={resolvedBranch}
              as="section"
              aria-label="Object trong bản vẽ"
              sx={{mb: 3}}
            >
              <Heading as="h2" sx={{fontSize: 1, mb: 1}}>
                Object ({objectRows.length})
              </Heading>
              <ObjectSearch rows={objectRows} onPick={pickObject} />
              <Box sx={{mt: 2}}>
                <ObjectTree
                  rows={objectRows}
                  layers={layers}
                  dark={dark}
                  hoveredOid={hoveredOid}
                  selectedOid={selected?.oid ?? null}
                  onHover={setHoveredOid}
                  onPick={pickObject}
                />
              </Box>
            </Box>
            <Box sx={{mb: 3}}>
              <Heading as="h2" sx={{fontSize: 1, mb: 1}}>
                Giới thiệu
              </Heading>
              {repo.description !== null && repo.description !== undefined && repo.description !== '' ? (
                <Text sx={{fontSize: 1, display: 'block', mb: 1}}>{repo.description}</Text>
              ) : (
                <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block', mb: 1}}>
                  Chưa có mô tả.
                </Text>
              )}
              <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block'}}>Đơn vị bản vẽ: {repo.units}</Text>
              <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block'}}>
                {totalObjects} object · {stats?.layerCount ?? layers.length} layer
              </Text>
              <Text sx={{fontSize: 1, color: 'fg.muted', display: 'block'}}>
                Nhánh mặc định: {defaultBranch}
              </Text>
            </Box>
            <Box sx={{mb: 3}}>
              <Heading as="h2" sx={{fontSize: 1, mb: 1}}>
                Người đóng góp
              </Heading>
              {stats === null || stats.contributors.length === 0 ? (
                <Text sx={{fontSize: 1, color: 'fg.muted'}}>Chưa có commit nào.</Text>
              ) : (
                <Box
                  as="ul"
                  sx={{listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1}}
                >
                  {stats.contributors.map(entry => (
                    <Box as="li" key={entry.user.id} sx={{display: 'flex', alignItems: 'center', gap: 2}}>
                      <Avatar login={entry.user.login ?? entry.user.name} kind="user" size={20} />
                      <Text sx={{fontSize: 1, fontWeight: '600'}}>{entry.user.login ?? entry.user.name}</Text>
                      <Box sx={{flexGrow: 1}} />
                      <Text sx={{fontSize: 1, color: 'fg.muted'}}>
                        {entry.commitCount} commit
                      </Text>
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
            <Box>
              <Heading as="h2" sx={{fontSize: 1, mb: 2}}>
                Kiểu object
              </Heading>
              {stats === null || totalObjects === 0 ? (
                <Text sx={{fontSize: 1, color: 'fg.muted'}}>Chưa có object nào.</Text>
              ) : (
                <>
                  <Box sx={{display: 'flex', height: 8, borderRadius: 2, overflow: 'hidden', mb: 2}} aria-hidden="true">
                    {objectTypes.map(entry => (
                      <Box
                        key={entry.type}
                        title={`${entry.type}: ${entry.count}`}
                        sx={{
                          width: `${(entry.count / totalObjects) * 100}%`,
                          minWidth: entry.count > 0 ? 2 : 0,
                          bg: objectTypeToken(entry.type, objectTypes.map(item => item.type)),
                        }}
                      />
                    ))}
                  </Box>
                  <Box
                    as="ul"
                    sx={{listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 1}}
                  >
                    {objectTypes.map(entry => (
                      <Box as="li" key={entry.type} sx={{display: 'flex', alignItems: 'center', gap: 2}}>
                        <Box
                          aria-hidden="true"
                          sx={{
                            width: 12,
                            height: 12,
                            borderRadius: 2,
                            flexShrink: 0,
                            bg: objectTypeToken(entry.type, objectTypes.map(item => item.type)),
                          }}
                        />
                        <Text sx={{fontSize: 1, fontWeight: '600'}}>{entry.type}</Text>
                        <Box sx={{flexGrow: 1}} />
                        <Text sx={{fontSize: 1, color: 'fg.muted'}}>
                          {formatPercent(entry.count, totalObjects)}
                        </Text>
                      </Box>
                    ))}
                  </Box>
                </>
              )}
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
}

/** Token màu cho một kiểu entity: chia đều theo thứ tự tên (ổn định). */
function objectTypeToken(type: string, ordered: readonly string[]): string {
  const position = ordered.indexOf(type);
  return LAYER_COLOR_TOKENS[(position === -1 ? 0 : position) % LAYER_COLOR_TOKENS.length] as string;
}

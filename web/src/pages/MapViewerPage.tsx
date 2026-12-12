import {useEffect, useMemo, useRef, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useNavigate, useParams, useSearchParams} from 'react-router-dom';
import OlMap from 'ol/Map';
import {Box, Button, Heading, Text, TextInput} from '@primer/react';

import {api, ApiError, type DisplayFeature, type FeatureCollection} from '../api/client';
import {useBranches, useFeatures, useLayers, useRepo} from '../api/queries';
import {MapView, type SelectedObject} from '../components/MapView';
import {ObjectPanel} from '../components/ObjectPanel';
import {repoGeoref} from '../components/BasemapToggle';
import {readMapStyles, simplificationTolerance} from '../lib/mapStyles';
import {LoadingState, ErrorState, NoAccessState} from '../components/states';

export function MapViewerLandingPage() {
  const navigate = useNavigate();
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  return <Box sx={{minHeight: '100vh', display: 'grid', placeItems: 'center', bg: 'canvas.default', color: 'fg.default', p: 3}}>
    <Box as="form" onSubmit={event => {event.preventDefault(); if (owner.trim() && repo.trim()) navigate(`/viewer/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}`);}} sx={{width: 'min(560px, 100%)', border: 1, borderColor: 'border.default', borderRadius: 2, p: 4}}>
      <Heading as="h1" sx={{fontSize: 4, mb: 2}}>CADGit Map Viewer</Heading>
      <Text sx={{display: 'block', color: 'fg.muted', mb: 3}}>Open a read-only map for a public repository or one you can access.</Text>
      <TextInput aria-label="Repository owner" placeholder="Owner or organization" value={owner} onChange={event => setOwner(event.target.value)} sx={{width: '100%', mb: 2}} />
      <TextInput aria-label="Repository name" placeholder="Repository name" value={repo} onChange={event => setRepo(event.target.value)} sx={{width: '100%', mb: 3}} />
      <Button type="submit" variant="primary" disabled={!owner.trim() || !repo.trim()}>Open map</Button>
    </Box>
  </Box>;
}

/** Public, read-only, map-first route that can also be exposed on localhost:3100. */
export function MapViewerPage() {
  const {owner = '', repo: repoName = ''} = useParams();
  const [search, setSearch] = useSearchParams();
  const repoQuery = useRepo(owner, repoName);
  const branchesQuery = useBranches(owner, repoName);
  const branches = branchesQuery.data ?? [];
  const repo = repoQuery.data;
  const ref = search.get('ref') ?? repo?.defaultBranch ?? 'main';
  const layersQuery = useLayers(owner, repoName, ref, branches.length > 0);
  const featuresQuery = useFeatures(owner, repoName, ref, branches.length > 0);
  const georef = repo ? repoGeoref(repo) : null;
  const basemapOn = georef !== null;
  const wgsQuery = useQuery({
    queryKey: ['viewer-wgs84', owner, repoName, ref],
    queryFn: () => api<FeatureCollection>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/features`, {query: {ref, crs: 'EPSG:4326'}}),
    enabled: basemapOn,
    retry: false,
  });
  const layers = layersQuery.data ?? [];
  const features: DisplayFeature[] = basemapOn ? (wgsQuery.data?.features ?? []) : (featuresQuery.data?.features ?? []);
  const [enabledLayers, setEnabledLayers] = useState<Set<string> | null>(null);
  const visible = useMemo(() => enabledLayers ?? new Set(layers.map(layer => layer.key)), [enabledLayers, layers]);
  const mapRef = useRef<OlMap | null>(null);
  const [showRasterTiles, setShowRasterTiles] = useState(true);
  const [showVectorTiles, setShowVectorTiles] = useState(false);
  const [mapStyles] = useState(() => readMapStyles(owner, repoName));
  const colors = useMemo(() => Object.fromEntries(Object.entries(mapStyles.mvtLayers).map(([key, style]) => [key, style.color])), [mapStyles]);
  const opacities = useMemo(() => Object.fromEntries(Object.entries(mapStyles.mvtLayers).map(([key, style]) => [key, style.opacity])), [mapStyles]);
  const [fit, setFit] = useState(0);
  const [selected, setSelected] = useState<SelectedObject | null>(null);

  useEffect(() => {if (!basemapOn) {setShowRasterTiles(false); setShowVectorTiles(false);}}, [basemapOn]);
  useEffect(() => {setEnabledLayers(null); setSelected(null);}, [owner, repoName, ref]);

  if (repoQuery.isLoading || branchesQuery.isLoading) return <LoadingState label="Loading map…" />;
  if (repoQuery.isError) {
    const error = repoQuery.error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 401)) return <NoAccessState title="Repository not found" hint="This repository is unavailable or private." />;
    return <ErrorState message="Could not load the repository." onRetry={() => void repoQuery.refetch()} />;
  }
  if (!repo) return <LoadingState label="Loading map…" />;
  const tileUrl = `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/tiles/{z}/{x}/{y}.mvt?ref=${encodeURIComponent(ref)}`;
  const viewerOrigin = window.location.port === '3400' ? `${window.location.protocol}//${window.location.hostname}:3100` : window.location.origin;

  return (
    <Box sx={{minHeight: '100vh', bg: 'canvas.default', color: 'fg.default', p: [2, 3]}}>
      <Box sx={{display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap', mb: 3}}>
        <Box sx={{flexGrow: 1}}>
          <Heading as="h1" sx={{fontSize: 3, m: 0}}>{owner}/{repoName}</Heading>
          <Text sx={{color: 'fg.muted'}}>Read-only drawing map · {repo.description || 'CADGit repository'}</Text>
        </Box>
        <label>Branch <select value={ref} onChange={event => setSearch({ref: event.target.value})}>
          {branches.map(branch => <option key={branch.name} value={branch.name}>{branch.name}</option>)}
        </select></label>
        <label><input type="checkbox" checked={showRasterTiles} disabled={!basemapOn} onChange={event => setShowRasterTiles(event.target.checked)} /> Raster tiles (PNG)</label>
        <label><input type="checkbox" checked={showVectorTiles} disabled={!basemapOn} onChange={event => setShowVectorTiles(event.target.checked)} /> Vector tiles (MVT)</label>
        {basemapOn ? <Text sx={{color: 'fg.muted'}}>OpenStreetMap basemap enabled</Text> : <Text sx={{color: 'fg.muted'}}>Set repository georeferencing to enable map tiles.</Text>}
        <Button onClick={() => setFit(value => value + 1)}>Fit drawing</Button>
        <Button onClick={() => {window.location.href = `/viewer/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/styles?ref=${encodeURIComponent(ref)}`;}}>Styles</Button>
      </Box>
      <Box sx={{display: 'grid', gridTemplateColumns: ['1fr', '1fr', 'minmax(0, 1fr) 280px'], gap: 3}}>
        <Box>
          {featuresQuery.isError || (basemapOn && wgsQuery.isError) ? <ErrorState message="Could not load map features." onRetry={() => {void featuresQuery.refetch(); void wgsQuery.refetch();}} /> :
            <MapView layers={layers} features={features} visible={visible} selectedOid={selected?.oid ?? null} hoveredOid={null} dark={false} onSelect={setSelected} onHover={() => undefined} mapRef={mapRef} fitSignal={fit} basemapOn={basemapOn} georef={georef} displayMode="vector" colorOverrides={colors} opacityOverrides={opacities} simplifyTolerance={simplificationTolerance(mapStyles.simplification)} showLabels={mapStyles.showLabels} showRasterTiles={showRasterTiles} showVectorTiles={showVectorTiles} mvtUrl={tileUrl} rasterUrl={basemapOn ? `/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/raster/{z}/{x}/{y}.png?ref=${encodeURIComponent(ref)}&colors=${encodeURIComponent(JSON.stringify(Object.fromEntries(Object.entries(mapStyles.rasterLayers).map(([key, value]) => [key, value.color]))))}&opacities=${encodeURIComponent(JSON.stringify(Object.fromEntries(Object.entries(mapStyles.rasterLayers).map(([key, value]) => [key, value.opacity]))))}` : undefined} />}
          <Text sx={{fontSize: 0, color: 'fg.muted', mt: 2}}>© OpenStreetMap contributors · Read-only view</Text>
          {selected !== null ? <ObjectPanel info={selected} owner={owner} repo={repoName} onClose={() => setSelected(null)} /> : null}
        </Box>
        <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3}}>
          <Heading as="h2" sx={{fontSize: 2, mb: 2}}>Layers and styling</Heading>
          {layers.map(layer => <Box key={layer.key} sx={{display: 'flex', alignItems: 'center', gap: 2, py: 2, borderBottom: 1, borderColor: 'border.muted'}}>
            <input type="checkbox" aria-label={`Show ${layer.name}`} checked={visible.has(layer.key)} onChange={event => setEnabledLayers(previous => {const next = new Set(previous ?? layers.map(item => item.key)); if (event.target.checked) next.add(layer.key); else next.delete(layer.key); return next;})} />
            <Text sx={{flexGrow: 1}}>{layer.name}</Text>
          </Box>)}
          <Text sx={{display: 'block', color: 'fg.muted', fontSize: 0, mt: 3}}>Color changes apply to this map view.</Text>
          <Button variant="invisible" sx={{mt: 3}} onClick={() => {window.location.href = `${viewerOrigin}/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`;}}>Open repository</Button>
        </Box>
      </Box>
    </Box>
  );
}

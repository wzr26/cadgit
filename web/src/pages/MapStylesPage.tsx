import {useEffect, useState} from 'react';
import {useParams, useSearchParams, Link as RouterLink} from 'react-router-dom';
import {Box, Button, Heading, Link, Text} from '@primer/react';

import {useLayers, useRepo} from '../api/queries';
import {ErrorState, LoadingState} from '../components/states';
import {readMapStyles, writeMapStyles, type MapStyleSettings} from '../lib/mapStyles';

/** Per-browser map styling controls for both the repository map and public viewer. */
export function MapStylesPage() {
  const {owner = '', repo: repoName = ''} = useParams();
  const [search] = useSearchParams();
  const repoQuery = useRepo(owner, repoName);
  const ref = search.get('ref') ?? repoQuery.data?.defaultBranch ?? 'main';
  const layersQuery = useLayers(owner, repoName, ref, repoQuery.isSuccess);
  const [styles, setStyles] = useState<MapStyleSettings>(() => readMapStyles(owner, repoName));
  useEffect(() => setStyles(readMapStyles(owner, repoName)), [owner, repoName]);

  if (repoQuery.isLoading || layersQuery.isLoading) return <LoadingState label="Loading map styles…" />;
  if (repoQuery.isError || layersQuery.isError) return <ErrorState message="Could not load repository layers." onRetry={() => {void repoQuery.refetch(); void layersQuery.refetch();}} />;
  const layers = layersQuery.data ?? [];
  const href = `${window.location.port === '3100' ? '/viewer/' : '/'}${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}${window.location.port === '3100' ? '' : ''}`;
  return <Box sx={{maxWidth: 1000, mx: 'auto', p: 3}}>
    <Heading as="h1" sx={{fontSize: 3, mb: 1}}>Styles</Heading>
    <Text sx={{display: 'block', color: 'fg.muted', mb: 3}}>Drawing: <strong>{repoName}</strong> · {ref}</Text>
    <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
      <Heading as="h2" sx={{fontSize: 2}}>Vector layers (MVT)</Heading>
      <Text sx={{display: 'block', color: 'fg.muted', mb: 3}}>Colours, labels, and simplification are applied in the browser on vector tiles.</Text>
      {layers.map(layer => {
        const style = styles.mvtLayers[layer.key] ?? {color: '#3388ff', opacity: 1};
        return <Box key={layer.key} sx={{display: 'grid', gridTemplateColumns: '1fr 100px 1fr', alignItems: 'center', gap: 3, py: 2, borderTop: 1, borderColor: 'border.muted'}}>
          <Text>{layer.name}</Text>
          <input aria-label={`${layer.name} vector color`} type="color" value={style.color} onChange={event => setStyles(previous => ({...previous, mvtLayers: {...previous.mvtLayers, [layer.key]: {...style, color: event.target.value}}}))} />
          <label>Opacity <input type="range" min="0" max="1" step="0.05" value={style.opacity} onChange={event => setStyles(previous => ({...previous, mvtLayers: {...previous.mvtLayers, [layer.key]: {...style, opacity: Number(event.target.value)}}}))} /> {Math.round(style.opacity * 100)}%</label>
        </Box>;
      })}
      <label style={{display: 'block', marginTop: 16}}><input type="checkbox" checked={styles.showLabels} onChange={event => setStyles(previous => ({...previous, showLabels: event.target.checked}))} /> Show labels</label>
      <label style={{display: 'block', marginTop: 12}}>Simplification (Douglas–Peucker) {' '}
        <select value={styles.simplification} onChange={event => setStyles(previous => ({...previous, simplification: event.target.value as MapStyleSettings['simplification']}))}>
          <option value="off">Off</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
        </select>
      </label>
    </Box>
    <Box sx={{border: 1, borderColor: 'border.default', borderRadius: 2, p: 3, mb: 3}}>
      <Heading as="h2" sx={{fontSize: 2}}>Raster layers (PNG)</Heading>
      <Text sx={{display: 'block', color: 'fg.muted', mb: 3}}>Colours, opacity, and simplification are applied server-side when PNG tiles are rendered.</Text>
      {layers.map(layer => {
        const style = styles.rasterLayers[layer.key] ?? {color: '#3388ff', opacity: 1};
        return <Box key={layer.key} sx={{display: 'grid', gridTemplateColumns: '1fr 100px 1fr', alignItems: 'center', gap: 3, py: 2, borderTop: 1, borderColor: 'border.muted'}}>
          <Text>{layer.name}</Text>
          <input aria-label={`${layer.name} raster color`} type="color" value={style.color} onChange={event => setStyles(previous => ({...previous, rasterLayers: {...previous.rasterLayers, [layer.key]: {...style, color: event.target.value}}}))} />
          <label>Opacity <input type="range" min="0" max="1" step="0.05" value={style.opacity} onChange={event => setStyles(previous => ({...previous, rasterLayers: {...previous.rasterLayers, [layer.key]: {...style, opacity: Number(event.target.value)}}}))} /> {Math.round(style.opacity * 100)}%</label>
        </Box>;
      })}
      <label style={{display: 'block', marginTop: 12}}>Simplification (Douglas–Peucker) {' '}
        <select value={styles.simplification} onChange={event => setStyles(previous => ({...previous, simplification: event.target.value as MapStyleSettings['simplification']}))}>
          <option value="off">Off</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
        </select>
      </label>
    </Box>
    <Button variant="primary" onClick={() => {writeMapStyles(owner, repoName, styles); window.location.href = href;}}>Apply</Button>{' '}
    <Link as={RouterLink} to={window.location.port === '3100' ? `/viewer/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}?ref=${encodeURIComponent(ref)}` : `/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/tree/${encodeURIComponent(ref)}`}>Back to map</Link>
  </Box>;
}

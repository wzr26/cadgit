export type SimplificationLevel = 'off' | 'low' | 'medium' | 'high';
export interface LayerMapStyle { color: string; opacity: number }
export interface MapStyleSettings {
  layers: Record<string, LayerMapStyle>;
  showLabels: boolean;
  simplification: SimplificationLevel;
}

const defaults: MapStyleSettings = {layers: {}, showLabels: false, simplification: 'off'};
function key(owner: string, repo: string): string { return `cadgit:map-styles:${owner.toLowerCase()}/${repo.toLowerCase()}`; }

export function readMapStyles(owner: string, repo: string): MapStyleSettings {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key(owner, repo)) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return defaults;
    const value = parsed as Partial<MapStyleSettings>;
    const layers: Record<string, LayerMapStyle> = {};
    if (typeof value.layers === 'object' && value.layers !== null) for (const [name, style] of Object.entries(value.layers)) {
      if (typeof style === 'object' && style !== null && /^#[0-9a-f]{6}$/i.test(style.color) && Number.isFinite(style.opacity)) {
        layers[name] = {color: style.color, opacity: Math.max(0, Math.min(1, style.opacity))};
      }
    }
    const simplification: SimplificationLevel = ['off', 'low', 'medium', 'high'].includes(value.simplification ?? '') ? value.simplification as SimplificationLevel : 'off';
    return {layers, showLabels: value.showLabels === true, simplification};
  } catch { return defaults; }
}

export function writeMapStyles(owner: string, repo: string, styles: MapStyleSettings): void {
  try { window.localStorage.setItem(key(owner, repo), JSON.stringify(styles)); } catch { /* Storage may be unavailable in private browsing. */ }
}

export function simplificationTolerance(level: SimplificationLevel): number {
  return level === 'low' ? 0.5 : level === 'medium' ? 2 : level === 'high' ? 6 : 0;
}

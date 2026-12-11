type Position = readonly [number, number, ...number[]];
type GeometryJson = { type?: string; coordinates?: unknown; geometries?: GeometryJson[] };

function isPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number';
}

function colorBytes(value: string | undefined): [number, number, number] {
  const hex = value && /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1) : '3388ff';
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

export function rasterizeFeatures(
  features: readonly { layer: string; geometry: GeometryJson }[],
  colors: Record<string, string>,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  size = 256,
  opacities: Record<string, number> = {},
): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const put = (x: number, y: number, rgb: [number, number, number], opacity: number) => {
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const px = x + ox, py = y + oy;
      if (px < 0 || py < 0 || px >= size || py >= size) continue;
      const i = (py * size + px) * 4;
      pixels[i] = rgb[0]; pixels[i + 1] = rgb[1]; pixels[i + 2] = rgb[2]; pixels[i + 3] = Math.round(opacity * 255);
    }
  };
  const pixel = ([x, y]: Position): [number, number] => [
    Math.round((x - bounds.minX) / (bounds.maxX - bounds.minX) * size),
    Math.round((bounds.maxY - y) / (bounds.maxY - bounds.minY) * size),
  ];
  const line = (positions: Position[], rgb: [number, number, number], opacity: number) => {
    for (let i = 1; i < positions.length; i++) {
      const start = pixel(positions[i - 1]!); const end = pixel(positions[i]!);
      let x = start[0], y = start[1];
      const dx = Math.abs(end[0] - x), sx = x < end[0] ? 1 : -1;
      const dy = -Math.abs(end[1] - y), sy = y < end[1] ? 1 : -1;
      let error = dx + dy;
      for (;;) {
        put(x, y, rgb, opacity);
        if (x === end[0] && y === end[1]) break;
        const twice = 2 * error;
        if (twice >= dy) { error += dy; x += sx; }
        if (twice <= dx) { error += dx; y += sy; }
      }
    }
  };
  const visit = (geometry: GeometryJson, rgb: [number, number, number], opacity: number) => {
    const c = geometry.coordinates;
    switch (geometry.type) {
      case 'Point': if (isPosition(c)) put(...pixel(c), rgb, opacity); break;
      case 'MultiPoint': if (Array.isArray(c)) for (const p of c) if (isPosition(p)) put(...pixel(p), rgb, opacity); break;
      case 'LineString': if (Array.isArray(c)) line(c.filter(isPosition), rgb, opacity); break;
      case 'MultiLineString': if (Array.isArray(c)) for (const path of c) if (Array.isArray(path)) line(path.filter(isPosition), rgb, opacity); break;
      case 'Polygon': if (Array.isArray(c)) for (const ring of c) if (Array.isArray(ring)) line(ring.filter(isPosition), rgb, opacity); break;
      case 'MultiPolygon': if (Array.isArray(c)) for (const polygon of c) if (Array.isArray(polygon)) for (const ring of polygon) if (Array.isArray(ring)) line(ring.filter(isPosition), rgb, opacity); break;
      case 'GeometryCollection': for (const child of geometry.geometries ?? []) visit(child, rgb, opacity); break;
    }
  };
  for (const feature of features) visit(feature.geometry, colorBytes(colors[feature.layer]), Math.max(0, Math.min(1, opacities[feature.layer] ?? 1)));
  return pixels;
}

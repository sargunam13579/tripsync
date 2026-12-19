import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export const OPENFREEMAP_LIBERTY_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const CARTO_VOYAGER_STYLE_URL = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';

let cachedBaseStyle: { kind: 'openfreemap' | 'carto'; style: StyleSpecification } | null = null;
let inflightBasePromise: Promise<{ kind: 'openfreemap' | 'carto'; style: StyleSpecification } | null> | null = null;

export function getFallbackRasterStyle(mode: 'standard' | 'satellite'): StyleSpecification {
  if (mode === 'satellite') {
    return {
      version: 8,
      sources: {
        'esri-satellite': {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          // Cap at z17 so rural India never hits Esri's blank white z18/z19 placeholder tiles
          maxzoom: 17
        },
        'esri-transportation': {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 17
        },
        'esri-places': {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 17
        }
      },
      layers: [
        {
          id: 'esri-satellite-layer',
          type: 'raster',
          source: 'esri-satellite',
          minzoom: 0,
          maxzoom: 22
        },
        {
          id: 'esri-transportation-layer',
          type: 'raster',
          source: 'esri-transportation',
          minzoom: 0,
          maxzoom: 22
        },
        {
          id: 'esri-places-layer',
          type: 'raster',
          source: 'esri-places',
          minzoom: 0,
          maxzoom: 22
        }
      ]
    };
  }

  return {
    version: 8,
    sources: {
      'carto-voyager-raster': {
        type: 'raster',
        tiles: [
          'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
          'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
          'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'
        ],
        tileSize: 256,
        maxzoom: 18
      }
    },
    layers: [
      {
        id: 'carto-voyager-raster-layer',
        type: 'raster',
        source: 'carto-voyager-raster',
        minzoom: 0,
        maxzoom: 22
      }
    ]
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<StyleSpecification | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) return null;
    const json = (await resp.json()) as StyleSpecification;
    if (json && json.version === 8 && Array.isArray(json.layers)) {
      return json;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBaseVectorStyle(): Promise<{ kind: 'openfreemap' | 'carto'; style: StyleSpecification } | null> {
  if (cachedBaseStyle) return cachedBaseStyle;
  if (inflightBasePromise) return inflightBasePromise;

  inflightBasePromise = (async () => {
    try {
      const ofm = await fetchJsonWithTimeout(OPENFREEMAP_LIBERTY_URL, 6000);
      if (ofm) {
        cachedBaseStyle = { kind: 'openfreemap', style: ofm };
        return cachedBaseStyle;
      }
      const carto = await fetchJsonWithTimeout(CARTO_VOYAGER_STYLE_URL, 5000);
      if (carto) {
        cachedBaseStyle = { kind: 'carto', style: carto };
        return cachedBaseStyle;
      }
      return null;
    } finally {
      inflightBasePromise = null;
    }
  })();

  return inflightBasePromise;
}

function cloneStyle(style: StyleSpecification): StyleSpecification {
  return JSON.parse(JSON.stringify(style)) as StyleSpecification;
}

function lowerPoiMinzoom(layer: LayerSpecification): LayerSpecification {
  const id = layer.id.toLowerCase();
  if (id === 'poi_r1') return { ...layer, minzoom: 13 } as LayerSpecification;
  if (id === 'poi_r7') return { ...layer, minzoom: 14 } as LayerSpecification;
  if (id === 'poi_r20') return { ...layer, minzoom: 15 } as LayerSpecification;
  return layer;
}

function transformToCrispStandard(base: StyleSpecification): StyleSpecification {
  const style = cloneStyle(base);
  const layers: LayerSpecification[] = [];

  for (const rawLayer of style.layers || []) {
    // Drop the blurry low-res Natural Earth shaded raster that creates the foggy/misty haze
    if (rawLayer.type === 'raster') {
      continue;
    }

    const id = rawLayer.id.toLowerCase();
    const layer = lowerPoiMinzoom(rawLayer);

    if (layer.type === 'background') {
      layers.push({
        ...layer,
        paint: { ...((layer.paint as Record<string, any>) || {}), 'background-color': '#e8edf2' }
      } as LayerSpecification);
      continue;
    }

    if (layer.type === 'fill') {
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      if (id === 'water') {
        paint['fill-color'] = '#93c5fd';
      } else if (id === 'park' || id.includes('grass') || id.includes('pitch')) {
        paint['fill-color'] = '#bbf7d0';
      } else if (id.includes('wood')) {
        paint['fill-color'] = '#a7f3d0';
      } else if (id.includes('residential')) {
        paint['fill-color'] = '#dfe6ed';
        // Keep residential tint visible at high zooms so urban areas stay distinct from white roads
        const updated: any = { ...layer, paint };
        delete updated.maxzoom;
        layers.push(updated as LayerSpecification);
        continue;
      } else if (id === 'building') {
        paint['fill-color'] = '#cbd5e1';
        paint['fill-outline-color'] = '#94a3b8';
      }
      layers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    if (layer.type === 'fill-extrusion') {
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      if (id.includes('building')) {
        paint['fill-extrusion-color'] = '#cbd5e1';
        paint['fill-extrusion-opacity'] = 0.78;
      }
      layers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    if (layer.type === 'line') {
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      const isCasing = id.includes('casing');
      if (id.includes('motorway')) {
        paint['line-color'] = isCasing ? '#b45309' : '#f59e0b';
      } else if (id.includes('trunk') || id.includes('primary')) {
        paint['line-color'] = isCasing ? '#ca8a04' : '#fde047';
      } else if (
        id.includes('secondary') ||
        id.includes('tertiary') ||
        id.includes('minor') ||
        id.includes('street') ||
        id.includes('service') ||
        id.includes('road_link')
      ) {
        paint['line-color'] = isCasing ? '#94a3b8' : '#ffffff';
      } else if (id.includes('waterway')) {
        paint['line-color'] = '#60a5fa';
      }
      layers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    if (layer.type === 'symbol') {
      const layout = (layer.layout as Record<string, any>) || {};
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      if (layout['text-field'] !== undefined) {
        paint['text-halo-blur'] = 0;
        if (id.startsWith('label_') || id.startsWith('place_') || id.startsWith('poi_') || id.includes('road_name')) {
          paint['text-color'] = '#0f172a';
          paint['text-halo-color'] = '#ffffff';
          paint['text-halo-width'] = 1.6;
        }
      }
      layers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    layers.push(layer);
  }

  style.layers = layers;
  return style;
}

function transformToHybridSatellite(base: StyleSpecification): StyleSpecification {
  const style = cloneStyle(base);

  style.sources = {
    ...(style.sources || {}),
    'esri-satellite': {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      // Cap at z17 so rural India never hits Esri's blank white z18/z19 placeholder tiles
      maxzoom: 17
    }
  };

  // Keep ONLY vector lines (roads, highways, streets, boundaries, railways) and symbols (labels, shields, POIs).
  // Drop background, foggy Natural Earth raster, fill, and fill-extrusion so satellite imagery is crystal clear.
  const overlayLayers: LayerSpecification[] = [];
  for (const rawLayer of style.layers || []) {
    if (
      rawLayer.type === 'background' ||
      rawLayer.type === 'raster' ||
      rawLayer.type === 'fill' ||
      rawLayer.type === 'fill-extrusion'
    ) {
      continue;
    }

    const id = rawLayer.id.toLowerCase();
    const layer = lowerPoiMinzoom(rawLayer);

    if (layer.type === 'line') {
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      const isCasing = id.includes('casing');
      if (id.includes('motorway')) {
        paint['line-color'] = isCasing ? '#0f172a' : '#f59e0b';
        paint['line-opacity'] = isCasing ? 0.85 : 0.96;
      } else if (id.includes('trunk') || id.includes('primary')) {
        paint['line-color'] = isCasing ? '#1e293b' : '#fde047';
        paint['line-opacity'] = isCasing ? 0.85 : 0.96;
      } else if (id.includes('secondary') || id.includes('tertiary')) {
        paint['line-color'] = isCasing ? '#0f172a' : '#f8fafc';
        paint['line-opacity'] = isCasing ? 0.8 : 0.94;
      } else if (id.includes('minor') || id.includes('street') || id.includes('service') || id.includes('road_link')) {
        paint['line-color'] = isCasing ? '#0f172a' : '#e2e8f0';
        paint['line-opacity'] = isCasing ? 0.75 : 0.88;
      }
      overlayLayers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    if (layer.type === 'symbol') {
      const layout = (layer.layout as Record<string, any>) || {};
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      if (layout['text-field'] !== undefined) {
        paint['text-color'] = '#ffffff';
        paint['text-halo-color'] = 'rgba(8, 13, 24, 0.96)';
        paint['text-halo-width'] = 2;
        paint['text-halo-blur'] = 0;
      }
      overlayLayers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    overlayLayers.push(layer);
  }

  style.layers = [
    {
      id: 'esri-satellite-layer',
      type: 'raster',
      source: 'esri-satellite',
      minzoom: 0,
      maxzoom: 22
    },
    ...overlayLayers
  ];

  return style;
}

export async function getVectorMapStyle(mode: 'standard' | 'satellite'): Promise<StyleSpecification> {
  const base = await fetchBaseVectorStyle();
  if (!base) {
    return getFallbackRasterStyle(mode);
  }
  return mode === 'satellite' ? transformToHybridSatellite(base.style) : transformToCrispStandard(base.style);
}

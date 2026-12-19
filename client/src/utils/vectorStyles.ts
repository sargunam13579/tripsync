import type { StyleSpecification, LayerSpecification } from 'maplibre-gl';

export const OPENFREEMAP_LIBERTY_URL = 'https://tiles.openfreemap.org/styles/liberty';

let cachedLibertyStyle: StyleSpecification | null = null;
let inflightLibertyPromise: Promise<StyleSpecification | null> | null = null;

export function getFallbackRasterStyle(mode: 'standard' | 'satellite'): StyleSpecification {
  if (mode === 'satellite') {
    return {
      version: 8,
      sources: {
        'esri-satellite': {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: 19
        }
      },
      layers: [
        {
          id: 'esri-satellite-layer',
          type: 'raster',
          source: 'esri-satellite',
          minzoom: 0,
          maxzoom: 22
        }
      ]
    };
  }

  return {
    version: 8,
    sources: {
      'osm-raster': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19
      }
    },
    layers: [
      {
        id: 'osm-raster-layer',
        type: 'raster',
        source: 'osm-raster',
        minzoom: 0,
        maxzoom: 22
      }
    ]
  };
}

async function fetchLibertyStyle(): Promise<StyleSpecification | null> {
  if (cachedLibertyStyle) return cachedLibertyStyle;
  if (inflightLibertyPromise) return inflightLibertyPromise;

  inflightLibertyPromise = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const resp = await fetch(OPENFREEMAP_LIBERTY_URL, { signal: ctrl.signal });
      if (!resp.ok) return null;
      const json = (await resp.json()) as StyleSpecification;
      if (json && json.version === 8 && Array.isArray(json.layers)) {
        cachedLibertyStyle = json;
        return json;
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      inflightLibertyPromise = null;
    }
  })();

  return inflightLibertyPromise;
}

function cloneStyle(style: StyleSpecification): StyleSpecification {
  return JSON.parse(JSON.stringify(style)) as StyleSpecification;
}

function transformToHybridSatellite(base: StyleSpecification): StyleSpecification {
  const style = cloneStyle(base);

  style.sources = {
    ...(style.sources || {}),
    'esri-satellite': {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 19
    }
  };

  // Keep roads, highways, railways, boundaries (lines) and all labels/shields/POIs (symbols).
  // Drop opaque fill/background/3D extrusion layers so real satellite imagery shows cleanly underneath.
  const overlayLayers: LayerSpecification[] = [];
  for (const layer of style.layers || []) {
    if (layer.type === 'background' || layer.type === 'fill' || layer.type === 'fill-extrusion') {
      continue;
    }

    if (layer.type === 'line') {
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      if (layer.id.toLowerCase().includes('casing')) {
        paint['line-opacity'] = 0.85;
      }
      overlayLayers.push({ ...layer, paint } as LayerSpecification);
      continue;
    }

    if (layer.type === 'symbol') {
      const layout = (layer.layout as Record<string, any>) || {};
      const paint = { ...((layer.paint as Record<string, any>) || {}) };
      if (layout['text-field'] !== undefined) {
        paint['text-color'] = '#ffffff';
        paint['text-halo-color'] = 'rgba(8, 13, 24, 0.92)';
        paint['text-halo-width'] = 1.8;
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
  const liberty = await fetchLibertyStyle();
  if (!liberty) {
    return getFallbackRasterStyle(mode);
  }
  return mode === 'satellite' ? transformToHybridSatellite(liberty) : cloneStyle(liberty);
}

import L from 'leaflet';

export const OFFLINE_TILE_CACHE_NAME = 'tripsync-offline-tiles-v1';
const OFFLINE_REGIONS_KEY = 'tripsync_offline_regions';

let tileCachePromise: Promise<Cache> | null = null;
function getTileCache(): Promise<Cache> | null {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  if (!tileCachePromise) {
    tileCachePromise = caches.open(OFFLINE_TILE_CACHE_NAME);
  }
  return tileCachePromise;
}

export interface OfflineMapRegion {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
  tileCount: number;
  createdAt: string;
}

export function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y))
  };
}

export function getSavedOfflineRegions(): OfflineMapRegion[] {
  try {
    const raw = localStorage.getItem(OFFLINE_REGIONS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveOfflineRegionRecord(region: OfflineMapRegion) {
  const current = getSavedOfflineRegions().filter((r) => r.id !== region.id);
  localStorage.setItem(OFFLINE_REGIONS_KEY, JSON.stringify([region, ...current].slice(0, 12)));
}

export function removeOfflineRegionRecord(id: string) {
  const remaining = getSavedOfflineRegions().filter((r) => r.id !== id);
  localStorage.setItem(OFFLINE_REGIONS_KEY, JSON.stringify(remaining));
}

export async function clearOfflineTilesAndRegions() {
  if ('caches' in window) {
    try {
      tileCachePromise = null;
      await caches.delete(OFFLINE_TILE_CACHE_NAME);
    } catch {}
  }
  localStorage.removeItem(OFFLINE_REGIONS_KEY);
}

export async function getCachedTileCount(): Promise<number> {
  if (!('caches' in window)) return 0;
  try {
    const cache = await caches.open(OFFLINE_TILE_CACHE_NAME);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

/** Downloads OpenStreetMap tiles across z12-z15 into browser CacheStorage for offline use. */
export async function downloadRegionTiles(params: {
  name: string;
  lat: number;
  lng: number;
  radiusKm?: number;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<OfflineMapRegion> {
  const { name, lat, lng, radiusKm = 4, onProgress, signal } = params;
  const urls: string[] = [];

  // Tighter radius at higher zooms keeps total download fast (~120-200 tiles)
  const zoomRadii: { zoom: number; degRadius: number }[] = [
    { zoom: 12, degRadius: (radiusKm / 111) * 1.4 },
    { zoom: 13, degRadius: radiusKm / 111 },
    { zoom: 14, degRadius: (radiusKm * 0.65) / 111 },
    { zoom: 15, degRadius: (radiusKm * 0.35) / 111 }
  ];

  const subDomains = ['a', 'b', 'c'];
  for (const { zoom, degRadius } of zoomRadii) {
    const minT = latLngToTile(lat + degRadius, lng - degRadius, zoom);
    const maxT = latLngToTile(lat - degRadius, lng + degRadius, zoom);
    for (let x = minT.x; x <= maxT.x; x++) {
      for (let y = minT.y; y <= maxT.y; y++) {
        const sub = subDomains[(x + y) % 3];
        urls.push(`https://${sub}.tile.openstreetmap.org/${zoom}/${x}/${y}.png`);
        if (urls.length >= 240) break;
      }
      if (urls.length >= 240) break;
    }
    if (urls.length >= 240) break;
  }

  let cache: Cache | null = null;
  if ('caches' in window) {
    cache = await caches.open(OFFLINE_TILE_CACHE_NAME);
  }

  let done = 0;
  let stored = 0;
  const total = urls.length;
  onProgress?.(0, total);

  // Download in batches of 6 so UI updates smoothly without throttling
  for (let i = 0; i < urls.length; i += 6) {
    if (signal?.aborted) break;
    const batch = urls.slice(i, i + 6);
    await Promise.all(
      batch.map(async (tileUrl) => {
        try {
          if (cache) {
            const already = await cache.match(tileUrl);
            if (already) {
              stored += 1;
              return;
            }
          }
          const resp = await fetch(tileUrl, { signal, mode: 'cors' });
          if (resp.ok && cache) {
            await cache.put(tileUrl, resp.clone());
            stored += 1;
          }
        } catch {}
      })
    );
    done += batch.length;
    onProgress?.(Math.min(done, total), total);
  }

  const region: OfflineMapRegion = {
    id: 'off-' + Date.now(),
    name: name || 'Downloaded Map Area',
    lat,
    lng,
    radiusKm,
    tileCount: stored,
    createdAt: new Date().toISOString()
  };
  saveOfflineRegionRecord(region);
  return region;
}

/** Creates a Leaflet TileLayer backed by Browser CacheStorage so cached tiles work offline. */
export function createCachedOsmTileLayer(
  tileUrlTemplate: string,
  attribution: string,
  extraOptions: L.TileLayerOptions = {}
): L.TileLayer {
  const CachedLayer = L.TileLayer.extend({
    createTile(coords: L.Coords, done: L.DoneCallback) {
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      tile.crossOrigin = 'anonymous';
      const url = this.getTileUrl(coords);

      const cachePromise = getTileCache();

      const loadOnlineAndCache = () => {
        fetch(url, { mode: 'cors' })
          .then(async (resp) => {
            if (!resp.ok) throw new Error('Tile fetch error');
            const respForCache = resp.clone();
            if (cachePromise) {
              cachePromise
                .then((c) => c.put(url, respForCache))
                .catch(() => {});
            }
            const blob = await resp.blob();
            const objUrl = URL.createObjectURL(blob);
            tile.onload = () => {
              URL.revokeObjectURL(objUrl);
              done(undefined, tile);
            };
            tile.onerror = () => done(undefined, tile);
            tile.src = objUrl;
          })
          .catch(() => {
            tile.onload = () => done(undefined, tile);
            tile.onerror = () => done(new Error('Offline tile unavailable'), tile);
            tile.src = url;
          });
      };

      if (cachePromise) {
        cachePromise
          .then((cache) => cache.match(url))
          .then(async (cached) => {
            if (cached) {
              const blob = await cached.blob();
              const objUrl = URL.createObjectURL(blob);
              tile.onload = () => {
                URL.revokeObjectURL(objUrl);
                done(undefined, tile);
              };
              tile.onerror = () => done(undefined, tile);
              tile.src = objUrl;
            } else {
              loadOnlineAndCache();
            }
          })
          .catch(() => loadOnlineAndCache());
      } else {
        tile.onload = () => done(undefined, tile);
        tile.onerror = () => done(undefined, tile);
        tile.src = url;
      }

      return tile;
    }
  });

  return new (CachedLayer as any)(tileUrlTemplate, {
    attribution,
    maxNativeZoom: 19,
    maxZoom: 20,
    updateWhenZooming: false,
    keepBuffer: 2,
    ...extraOptions
  });
}

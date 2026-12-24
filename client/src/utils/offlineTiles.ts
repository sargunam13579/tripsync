import L from 'leaflet';

export const OFFLINE_TILE_CACHE_NAME = 'tripsync-offline-tiles-v1';
const OFFLINE_REGIONS_KEY = 'tripsync_offline_regions';
const TILE_IDB_NAME = 'tripsync-tile-db';
const TILE_IDB_VERSION = 1;
const TILE_STORE_NAME = 'tiles';
const MAX_RAM_TILES = 180;
const MAX_IDB_TILES = 3000;

// Tier-1: Synchronous In-Memory RAM LRU (0ms instant redraw when panning/zooming back)
const memoryTileUrls = new Map<string, string>();

function getRamTileUrl(url: string): string | null {
  const existing = memoryTileUrls.get(url);
  if (!existing) return null;
  memoryTileUrls.delete(url);
  memoryTileUrls.set(url, existing);
  return existing;
}

function setRamTileUrl(url: string, blob: Blob): string {
  const existing = memoryTileUrls.get(url);
  if (existing) {
    memoryTileUrls.delete(url);
    memoryTileUrls.set(url, existing);
    return existing;
  }
  const objUrl = URL.createObjectURL(blob);
  memoryTileUrls.set(url, objUrl);
  while (memoryTileUrls.size > MAX_RAM_TILES) {
    const oldestKey = memoryTileUrls.keys().next().value;
    if (oldestKey === undefined) break;
    const oldUrl = memoryTileUrls.get(oldestKey);
    memoryTileUrls.delete(oldestKey);
    if (oldUrl) {
      // Delay revoking so any still-mounted Leaflet <img> finishes painting without going blank
      setTimeout(() => {
        try {
          URL.revokeObjectURL(oldUrl);
        } catch {}
      }, 10000);
    }
  }
  return objUrl;
}

function clearRamTileUrls() {
  memoryTileUrls.forEach((objUrl) => {
    try {
      URL.revokeObjectURL(objUrl);
    } catch {}
  });
  memoryTileUrls.clear();
}

// Tier-2: Persistent IndexedDB Tile Store (works on Android http://localhost AND https://, survives app restarts)
let tileDbPromise: Promise<IDBDatabase | null> | null = null;
let idbWriteCount = 0;

function openTileDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (!tileDbPromise) {
    tileDbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(TILE_IDB_NAME, TILE_IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(TILE_STORE_NAME)) {
            const store = db.createObjectStore(TILE_STORE_NAME, { keyPath: 'url' });
            store.createIndex('ts', 'ts', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return tileDbPromise;
}

async function idbGetTile(url: string): Promise<Blob | null> {
  const db = await openTileDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TILE_STORE_NAME, 'readonly');
      const req = tx.objectStore(TILE_STORE_NAME).get(url);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val && val.blob instanceof Blob ? val.blob : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function pruneOldIdbTiles(db: IDBDatabase) {
  try {
    const tx = db.transaction(TILE_STORE_NAME, 'readwrite');
    const store = tx.objectStore(TILE_STORE_NAME);
    const countReq = store.count();
    countReq.onsuccess = () => {
      const excess = countReq.result - MAX_IDB_TILES;
      if (excess <= 0) return;
      const idx = store.index('ts');
      let deleted = 0;
      const cursorReq = idx.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor && deleted < excess) {
          cursor.delete();
          deleted += 1;
          cursor.continue();
        }
      };
    };
  } catch {}
}

function idbPutTile(url: string, blob: Blob): void {
  openTileDb()
    .then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(TILE_STORE_NAME, 'readwrite');
        tx.objectStore(TILE_STORE_NAME).put({ url, blob, ts: Date.now() });
        idbWriteCount += 1;
        if (idbWriteCount % 40 === 0) {
          pruneOldIdbTiles(db);
        }
      } catch {}
    })
    .catch(() => {});
}

async function idbCountTiles(): Promise<number> {
  const db = await openTileDb();
  if (!db) return 0;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TILE_STORE_NAME, 'readonly');
      const req = tx.objectStore(TILE_STORE_NAME).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    } catch {
      resolve(0);
    }
  });
}

async function idbClearTiles(): Promise<void> {
  const db = await openTileDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TILE_STORE_NAME, 'readwrite');
      const req = tx.objectStore(TILE_STORE_NAME).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

let tileCachePromise: Promise<Cache> | null = null;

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
  clearRamTileUrls();
  await idbClearTiles();
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      tileCachePromise = null;
      await caches.delete(OFFLINE_TILE_CACHE_NAME);
    } catch {}
  }
  localStorage.removeItem(OFFLINE_REGIONS_KEY);
}

export async function getCachedTileCount(): Promise<number> {
  return idbCountTiles();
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
          const already = await idbGetTile(tileUrl);
          if (already) {
            stored += 1;
            return;
          }
          const resp = await fetch(tileUrl, { signal, mode: 'cors' });
          if (resp.ok) {
            const blob = await resp.blob();
            idbPutTile(tileUrl, blob);
            setRamTileUrl(tileUrl, blob);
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

/** Creates a Leaflet TileLayer backed by 3-Tier Cache: RAM LRU (0ms) -> IndexedDB (persistent on Android http://localhost) -> Network. */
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

      // Tier 1: Synchronous RAM LRU hit (0ms instant paint, zero fade-in flash)
      const ramUrl = getRamTileUrl(url);
      if (ramUrl) {
        tile.style.transition = 'none';
        tile.onload = () => done(undefined, tile);
        tile.onerror = () => done(undefined, tile);
        tile.src = ramUrl;
        return tile;
      }

      const loadOnlineAndCache = () => {
        fetch(url, { mode: 'cors' })
          .then(async (resp) => {
            if (!resp.ok) throw new Error('Tile fetch error');
            const blob = await resp.blob();
            const objUrl = setRamTileUrl(url, blob);
            idbPutTile(url, blob);
            tile.onload = () => done(undefined, tile);
            tile.onerror = () => done(undefined, tile);
            tile.src = objUrl;
          })
          .catch(() => {
            tile.onload = () => done(undefined, tile);
            tile.onerror = () => done(new Error('Offline tile unavailable'), tile);
            tile.src = url;
          });
      };

      // Tier 2: Persistent IndexedDB hit (works across pan/zoom AND app restarts on Android)
      idbGetTile(url)
        .then((blob) => {
          if (blob) {
            const objUrl = setRamTileUrl(url, blob);
            tile.style.transition = 'none';
            tile.onload = () => done(undefined, tile);
            tile.onerror = () => done(undefined, tile);
            tile.src = objUrl;
          } else {
            loadOnlineAndCache();
          }
        })
        .catch(() => loadOnlineAndCache());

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

import type { RichPlace } from '../components/PlaceDetailSheet';

export interface CachedViewportLabel {
  id: string;
  name: string;
  placeType: string;
  lat: number;
  lng: number;
}

export type LabelTier = 'country' | 'state' | 'district' | 'city' | 'local';

const LABELS_STORAGE_KEY = 'tripsync_map_labels_v1';
const PLACES_STORAGE_KEY = 'tripsync_inspected_places_v1';

const LABEL_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PLACE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHED_LABELS = 2500;
const MAX_VISITED_CELLS = 500;
const MAX_CACHED_PLACES = 60;
const MAX_CELLS_PER_QUERY = 16;

const LABEL_PRIORITY: Record<string, number> = {
  Country: 7,
  State: 6,
  City: 5,
  District: 4,
  Town: 3,
  Locality: 2,
  Village: 1,
  Neighborhood: 1
};

const TIER_CELL_DEG: Record<LabelTier, number> = {
  country: 16,
  state: 5,
  district: 1.5,
  city: 0.45,
  local: 0.12
};

export function getLabelTier(zoom: number): LabelTier {
  if (zoom <= 4.8) return 'country';
  if (zoom <= 6.8) return 'state';
  if (zoom <= 9.5) return 'district';
  if (zoom <= 12.2) return 'city';
  return 'local';
}

// --- Persistent Spatial Label Store ---

let labelsHydrated = false;
const labelsByTier: Record<LabelTier, Map<string, CachedViewportLabel>> = {
  country: new Map(),
  state: new Map(),
  district: new Map(),
  city: new Map(),
  local: new Map()
};
const visitedCells = new Map<string, number>();
let labelsSaveTimer: ReturnType<typeof setTimeout> | null = null;

function hydrateLabels() {
  if (labelsHydrated) return;
  labelsHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(LABELS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const now = Date.now();
    if (parsed?.labels && typeof parsed.labels === 'object') {
      (Object.keys(labelsByTier) as LabelTier[]).forEach((tier) => {
        const list = parsed.labels[tier];
        if (!Array.isArray(list)) return;
        for (const item of list) {
          if (item && typeof item.name === 'string' && Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
            const key = `${item.placeType || ''}|${item.name.trim().toLowerCase()}`;
            labelsByTier[tier].set(key, item);
          }
        }
      });
    }
    if (parsed?.cells && typeof parsed.cells === 'object') {
      for (const [k, ts] of Object.entries(parsed.cells)) {
        if (typeof ts === 'number' && now - ts < LABEL_TTL_MS) {
          visitedCells.set(k, ts);
        }
      }
    }
  } catch {}
}

function flushLabelsToStorage() {
  if (typeof window === 'undefined') return;
  const serializedLabels: Record<LabelTier, CachedViewportLabel[]> = {
    country: Array.from(labelsByTier.country.values()),
    state: Array.from(labelsByTier.state.values()),
    district: Array.from(labelsByTier.district.values()),
    city: Array.from(labelsByTier.city.values()),
    local: Array.from(labelsByTier.local.values())
  };
  const serializedCells: Record<string, number> = {};
  visitedCells.forEach((ts, key) => {
    serializedCells[key] = ts;
  });
  try {
    localStorage.setItem(
      LABELS_STORAGE_KEY,
      JSON.stringify({ labels: serializedLabels, cells: serializedCells })
    );
  } catch {
    // Prune half on QuotaExceededError
    try {
      (Object.keys(labelsByTier) as LabelTier[]).forEach((tier) => {
        const map = labelsByTier[tier];
        const drop = Math.floor(map.size / 2);
        let i = 0;
        for (const k of map.keys()) {
          if (i++ >= drop) break;
          map.delete(k);
        }
      });
      const cellDrop = Math.floor(visitedCells.size / 2);
      let c = 0;
      for (const k of visitedCells.keys()) {
        if (c++ >= cellDrop) break;
        visitedCells.delete(k);
      }
      const nextLabels: Record<LabelTier, CachedViewportLabel[]> = {
        country: Array.from(labelsByTier.country.values()),
        state: Array.from(labelsByTier.state.values()),
        district: Array.from(labelsByTier.district.values()),
        city: Array.from(labelsByTier.city.values()),
        local: Array.from(labelsByTier.local.values())
      };
      const nextCells: Record<string, number> = {};
      visitedCells.forEach((ts, key) => {
        nextCells[key] = ts;
      });
      localStorage.setItem(
        LABELS_STORAGE_KEY,
        JSON.stringify({ labels: nextLabels, cells: nextCells })
      );
    } catch {}
  }
}

function scheduleLabelsPersist() {
  if (labelsSaveTimer) clearTimeout(labelsSaveTimer);
  labelsSaveTimer = setTimeout(() => {
    labelsSaveTimer = null;
    flushLabelsToStorage();
  }, 600);
}

function getViewportCellKeys(
  tier: LabelTier,
  south: number,
  west: number,
  north: number,
  east: number
): string[] {
  const step = TIER_CELL_DEG[tier];
  const minR = Math.floor(Math.max(-85, south) / step);
  const maxR = Math.floor(Math.min(85, north) / step);
  const minC = Math.floor(Math.max(-180, west) / step);
  const maxC = Math.floor(Math.min(180, east) / step);

  const keys: string[] = [];
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      keys.push(`${tier}:${r}:${c}`);
      if (keys.length >= MAX_CELLS_PER_QUERY) return keys;
    }
  }
  return keys;
}

function declutterLabels(
  candidates: CachedViewportLabel[],
  south: number,
  north: number,
  maxCount = 18
): CachedViewportLabel[] {
  const seenNames = new Set<string>();
  const sorted = [...candidates].sort(
    (a, b) => (LABEL_PRIORITY[b.placeType] || 0) - (LABEL_PRIORITY[a.placeType] || 0)
  );
  const minDeg = Math.max(0.008, (north - south) * 0.13);
  const kept: CachedViewportLabel[] = [];

  for (const item of sorted) {
    const nameKey = String(item.name || '').trim().toLowerCase();
    if (!nameKey || seenNames.has(nameKey)) continue;
    const cosLat = Math.max(0.35, Math.cos((item.lat * Math.PI) / 180));
    const tooClose = kept.some(
      (k) => Math.hypot(k.lat - item.lat, (k.lng - item.lng) * cosLat) < minDeg
    );
    if (tooClose) continue;
    seenNames.add(nameKey);
    kept.push(item);
    if (kept.length >= maxCount) break;
  }
  return kept;
}

function totalCachedLabelCount(): number {
  return (
    labelsByTier.country.size +
    labelsByTier.state.size +
    labelsByTier.district.size +
    labelsByTier.city.size +
    labelsByTier.local.size
  );
}

export function getCachedViewportLabels(
  south: number,
  west: number,
  north: number,
  east: number,
  zoom: number
): { labels: CachedViewportLabel[]; isAreaCached: boolean } {
  hydrateLabels();
  const tier = getLabelTier(zoom);
  const latPad = Math.max(0.01, (north - south) * 0.05);
  const lngPad = Math.max(0.01, (east - west) * 0.05);
  const s = Math.max(-85, south - latPad);
  const n = Math.min(85, north + latPad);
  const w = Math.max(-180, west - lngPad);
  const e = Math.min(180, east + lngPad);

  const candidates: CachedViewportLabel[] = [];
  labelsByTier[tier].forEach((lbl) => {
    if (lbl.lat >= s && lbl.lat <= n && lbl.lng >= w && lbl.lng <= e) {
      candidates.push(lbl);
    }
  });

  const cellKeys = getViewportCellKeys(tier, south, west, north, east);
  const now = Date.now();
  const isAreaCached =
    cellKeys.length > 0 &&
    cellKeys.length < MAX_CELLS_PER_QUERY &&
    cellKeys.every((k) => {
      const ts = visitedCells.get(k);
      return ts !== undefined && now - ts < LABEL_TTL_MS;
    });

  return {
    labels: declutterLabels(candidates, s, n, 18),
    isAreaCached
  };
}

export function saveViewportLabelsToCache(
  south: number,
  west: number,
  north: number,
  east: number,
  zoom: number,
  labels: CachedViewportLabel[]
): void {
  hydrateLabels();
  const tier = getLabelTier(zoom);
  const tierMap = labelsByTier[tier];

  for (const lbl of labels) {
    if (!lbl || !lbl.name || !Number.isFinite(lbl.lat) || !Number.isFinite(lbl.lng)) continue;
    const key = `${lbl.placeType || ''}|${lbl.name.trim().toLowerCase()}`;
    if (tierMap.has(key)) tierMap.delete(key);
    tierMap.set(key, lbl);
  }

  // Keep total cached labels bounded (trim local/city first)
  const trimOrder: LabelTier[] = ['local', 'city', 'district', 'state', 'country'];
  while (totalCachedLabelCount() > MAX_CACHED_LABELS) {
    let trimmed = false;
    for (const t of trimOrder) {
      const m = labelsByTier[t];
      if (m.size > 0) {
        const oldest = m.keys().next().value;
        if (oldest !== undefined) m.delete(oldest);
        trimmed = true;
        break;
      }
    }
    if (!trimmed) break;
  }

  const now = Date.now();
  const cellKeys = getViewportCellKeys(tier, south, west, north, east);
  if (cellKeys.length < MAX_CELLS_PER_QUERY) {
    for (const k of cellKeys) {
      if (visitedCells.has(k)) visitedCells.delete(k);
      visitedCells.set(k, now);
    }
    while (visitedCells.size > MAX_VISITED_CELLS) {
      const oldest = visitedCells.keys().next().value;
      if (oldest === undefined) break;
      visitedCells.delete(oldest);
    }
  }

  scheduleLabelsPersist();
}

// --- Persistent Inspected Place & GeoJSON Boundary Cache ---

interface CachedPlaceEntry {
  ts: number;
  place: RichPlace;
}

let placesHydrated = false;
const inspectedPlacesCache = new Map<string, CachedPlaceEntry>();
let placesSaveTimer: ReturnType<typeof setTimeout> | null = null;

function hydratePlaces() {
  if (placesHydrated) return;
  placesHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(PLACES_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const now = Date.now();
    if (parsed && typeof parsed === 'object') {
      for (const [key, entry] of Object.entries(parsed as Record<string, CachedPlaceEntry>)) {
        if (entry && typeof entry.ts === 'number' && entry.place && now - entry.ts < PLACE_TTL_MS) {
          inspectedPlacesCache.set(key, entry);
        }
      }
    }
  } catch {}
}

function flushPlacesToStorage() {
  if (typeof window === 'undefined') return;
  const obj: Record<string, CachedPlaceEntry> = {};
  inspectedPlacesCache.forEach((v, k) => {
    obj[k] = v;
  });
  try {
    localStorage.setItem(PLACES_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    try {
      const drop = Math.floor(inspectedPlacesCache.size / 2);
      let i = 0;
      for (const k of inspectedPlacesCache.keys()) {
        if (i++ >= drop) break;
        inspectedPlacesCache.delete(k);
      }
      const smaller: Record<string, CachedPlaceEntry> = {};
      inspectedPlacesCache.forEach((v, k) => {
        smaller[k] = v;
      });
      localStorage.setItem(PLACES_STORAGE_KEY, JSON.stringify(smaller));
    } catch {}
  }
}

function schedulePlacesPersist() {
  if (placesSaveTimer) clearTimeout(placesSaveTimer);
  placesSaveTimer = setTimeout(() => {
    placesSaveTimer = null;
    flushPlacesToStorage();
  }, 600);
}

export interface InspectCacheParams {
  lat: number;
  lng: number;
  name?: string;
  zoom?: number;
  placeType?: string;
}

function buildInspectCacheKey({ lat, lng, name, zoom, placeType }: InspectCacheParams): string {
  if (placeType && name && name.trim()) {
    return `exact|${placeType.trim().toLowerCase()}|${name.trim().toLowerCase()}`;
  }
  const z = zoom != null && Number.isFinite(zoom) ? Math.round(zoom) : 'x';
  return `pt|${z}|${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export function getCachedInspectedPlace(params: InspectCacheParams): RichPlace | null {
  hydratePlaces();
  const key = buildInspectCacheKey(params);
  const entry = inspectedPlacesCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts >= PLACE_TTL_MS) {
    inspectedPlacesCache.delete(key);
    return null;
  }
  // Refresh LRU position
  inspectedPlacesCache.delete(key);
  inspectedPlacesCache.set(key, entry);
  return entry.place;
}

export function saveInspectedPlaceToCache(params: InspectCacheParams, place: RichPlace): void {
  if (!place || !place.name || place.isLoading) return;
  hydratePlaces();
  const key = buildInspectCacheKey(params);
  if (inspectedPlacesCache.has(key)) inspectedPlacesCache.delete(key);
  inspectedPlacesCache.set(key, { ts: Date.now(), place });
  while (inspectedPlacesCache.size > MAX_CACHED_PLACES) {
    const oldest = inspectedPlacesCache.keys().next().value;
    if (oldest === undefined) break;
    inspectedPlacesCache.delete(oldest);
  }
  schedulePlacesPersist();
}

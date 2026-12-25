import { CommutePlace, CommuteSlotKey, TripItineraryItem, TripPackingItem } from '../types';
import { getDistanceKm } from './geo';

const COMMUTE_KEY_PREFIX = 'tripsync_commute_places_';
const SOLO_PLANNER_KEY_PREFIX = 'tripsync_solo_planner_';

export type CommuteMap = Partial<Record<CommuteSlotKey, CommutePlace>>;

export function getSavedCommutePlaces(userId: string): CommuteMap {
  try {
    const raw = localStorage.getItem(`${COMMUTE_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCommutePlaces(userId: string, map: CommuteMap): void {
  try {
    localStorage.setItem(`${COMMUTE_KEY_PREFIX}${userId}`, JSON.stringify(map));
  } catch {}
}

export function getSoloPlannerData(userId: string): {
  itinerary: TripItineraryItem[];
  packing: TripPackingItem[];
} {
  try {
    const raw = localStorage.getItem(`${SOLO_PLANNER_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed) {
      return {
        itinerary: Array.isArray(parsed.itinerary) ? parsed.itinerary : [],
        packing: Array.isArray(parsed.packing) ? parsed.packing : []
      };
    }
  } catch {}
  return { itinerary: [], packing: [] };
}

export function saveSoloPlannerData(
  userId: string,
  itinerary: TripItineraryItem[],
  packing: TripPackingItem[]
): void {
  try {
    localStorage.setItem(`${SOLO_PLANNER_KEY_PREFIX}${userId}`, JSON.stringify({ itinerary, packing }));
  } catch {}
}

export interface CommuteLiveEta {
  distanceKm: number;
  durationMins: number;
  trafficState: 'smooth' | 'moderate' | 'heavy';
  trafficLabel: string;
}

const ETA_CACHE = new Map<
  string,
  { originLat: number; originLng: number; ts: number; data: CommuteLiveEta }
>();

/**
 * Fetches shortest OSRM driving ETA + estimated speed-based traffic status with 3-min cache.
 */
export async function fetchCommuteLiveEta(
  origin: { lat: number; lng: number },
  dest: CommutePlace
): Promise<CommuteLiveEta | null> {
  const key = `${dest.slot}:${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}`;
  const cached = ETA_CACHE.get(key);
  if (cached && Date.now() - cached.ts < 180000) {
    const movedKm = getDistanceKm(origin.lat, origin.lng, cached.originLat, cached.originLng);
    if (movedKm < 0.4) return cached.data;
  }

  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${origin.lng.toFixed(5)},${origin.lat.toFixed(5)};${dest.lng.toFixed(5)},${dest.lat.toFixed(5)}?overview=false`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    const route = json?.routes?.[0];
    if (!route) return null;

    const distanceKm = Math.round((Number(route.distance || 0) / 1000) * 10) / 10;
    const durationMins = Math.max(1, Math.round(Number(route.duration || 0) / 60));
    const avgKmh = durationMins > 0 ? distanceKm / (durationMins / 60) : 35;

    let trafficState: CommuteLiveEta['trafficState'] = 'smooth';
    let trafficLabel = 'Light';
    if (avgKmh < 18 && distanceKm > 1.5) {
      trafficState = 'heavy';
      trafficLabel = 'Heavy traffic';
    } else if (avgKmh < 30 && distanceKm > 1.5) {
      trafficState = 'moderate';
      trafficLabel = 'Moderate';
    }

    const data: CommuteLiveEta = { distanceKm, durationMins, trafficState, trafficLabel };
    ETA_CACHE.set(key, { originLat: origin.lat, originLng: origin.lng, ts: Date.now(), data });
    return data;
  } catch {
    // Offline fallback estimate
    const straightKm = Math.round(getDistanceKm(origin.lat, origin.lng, dest.lat, dest.lng) * 10) / 10;
    const roadKm = Math.round(straightKm * 1.28 * 10) / 10;
    const mins = Math.max(2, Math.round((roadKm / 30) * 60));
    return { distanceKm: roadKm, durationMins: mins, trafficState: 'smooth', trafficLabel: 'Est.' };
  }
}

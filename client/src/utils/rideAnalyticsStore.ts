import { RideLogRecord, TripHistoryItem } from '../types';

const RIDE_LOGS_KEY_PREFIX = 'tripsync_ride_logs_';

export function extractCityTag(rawName?: string): string {
  const clean = (rawName || '').trim();
  if (!clean) return 'Explore';
  const parts = clean.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    // Prefer city/town component over full street address if multi-part
    const candidate = parts.length >= 3 ? parts[parts.length - 2] : parts[1];
    if (candidate && !/^\d{5,6}$/.test(candidate)) {
      return candidate.slice(0, 26);
    }
  }
  return parts[0].slice(0, 26);
}

export function getRideLogs(userId: string): RideLogRecord[] {
  try {
    const raw = localStorage.getItem(`${RIDE_LOGS_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRideLog(userId: string, record: RideLogRecord): RideLogRecord[] {
  const current = getRideLogs(userId);
  const next = [record, ...current.filter((r) => r.id !== record.id)].slice(0, 250);
  try {
    localStorage.setItem(`${RIDE_LOGS_KEY_PREFIX}${userId}`, JSON.stringify(next));
  } catch {}
  return next;
}

export function deleteRideLog(userId: string, logId: string): RideLogRecord[] {
  const next = getRideLogs(userId).filter((r) => r.id !== logId);
  try {
    localStorage.setItem(`${RIDE_LOGS_KEY_PREFIX}${userId}`, JSON.stringify(next));
  } catch {}
  return next;
}

export interface PassportUnifiedEntry {
  id: string;
  source: 'ride' | 'history';
  kind: 'solo' | 'group' | 'commute';
  title: string;
  cityTag: string;
  travelMode: string;
  distanceKm: number;
  durationMins: number;
  avgSpeedKmh: number;
  carbonSavedKg: number;
  timestamp: string;
}

export interface TravelPassportSummary {
  totalKm: number;
  soloKm: number;
  groupKm: number;
  commuteKm: number;
  totalTripsAndRides: number;
  totalDurationMins: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  carbonSavedKg: number;
  uniqueCitiesCount: number;
  topPlaces: { city: string; visits: number; km: number }[];
  entries: PassportUnifiedEntry[];
}

function estimateCarbonSavedKg(distanceKm: number, travelMode: string): number {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return 0;
  // Compared against solo petrol car baseline (~0.15 kg CO2 / km)
  if (travelMode === 'walking' || travelMode === 'cycling') return distanceKm * 0.15;
  if (travelMode === 'transit') return distanceKm * 0.1;
  if (travelMode === 'two_wheeler') return distanceKm * 0.08;
  return distanceKm * 0.015; // Efficient / shared routing savings
}

export function computeTravelPassportSummary(
  rideLogs: RideLogRecord[],
  tripHistory: TripHistoryItem[],
  timeframe: 'month' | 'all'
): TravelPassportSummary {
  const now = new Date();
  const curMonth = now.getMonth();
  const curYear = now.getFullYear();

  const matchesTimeframe = (iso?: string) => {
    if (timeframe === 'all') return true;
    if (!iso) return false;
    const d = new Date(iso);
    return Number.isFinite(d.getTime()) && d.getMonth() === curMonth && d.getFullYear() === curYear;
  };

  const entries: PassportUnifiedEntry[] = [];
  let maxSpeedKmh = 0;

  for (const r of rideLogs) {
    if (!matchesTimeframe(r.endedAt || r.startedAt)) continue;
    const dist = Number(r.distanceKm || 0);
    if (r.topSpeedKmh > maxSpeedKmh) maxSpeedKmh = Math.round(r.topSpeedKmh);
    entries.push({
      id: r.id,
      source: 'ride',
      kind: r.kind || 'solo',
      title: r.destinationName || r.cityTag || 'Navigation Ride',
      cityTag: r.cityTag || extractCityTag(r.destinationName),
      travelMode: r.travelMode || 'driving',
      distanceKm: Math.round(dist * 10) / 10,
      durationMins: Math.max(1, Math.round(r.durationMins || 1)),
      avgSpeedKmh: Math.round(r.avgSpeedKmh || 0),
      carbonSavedKg: estimateCarbonSavedKg(dist, r.travelMode),
      timestamp: r.endedAt || r.startedAt
    });
  }

  for (const h of tripHistory) {
    const ts = h.finished_at || h.created_at || '';
    if (!matchesTimeframe(ts)) continue;
    const dist = Math.max(0, Number(h.distance_km || 0));
    const estMins = dist > 0 ? Math.max(15, Math.round((dist / 42) * 60)) : 20;
    const cityTag = extractCityTag(h.destination);
    // Avoid duplicating if a group ride with same destination within 20m was already logged
    const tsMs = new Date(ts).getTime();
    const alreadyLoggedNear = entries.some(
      (e) =>
        e.kind === 'group' &&
        e.cityTag.toLowerCase() === cityTag.toLowerCase() &&
        Number.isFinite(tsMs) &&
        Math.abs(new Date(e.timestamp).getTime() - tsMs) < 20 * 60000
    );
    if (alreadyLoggedNear) continue;

    entries.push({
      id: h.id,
      source: 'history',
      kind: 'group',
      title: h.trip_name || h.destination || 'Group Trip',
      cityTag,
      travelMode: 'driving',
      distanceKm: Math.round(dist * 10) / 10,
      durationMins: estMins,
      avgSpeedKmh: dist > 0 ? Math.round((dist / (estMins / 60)) * 10) / 10 : 0,
      // Group carpool / shared ride saves extra ~0.07 kg CO2/km per trip
      carbonSavedKg: Math.max(0, dist * 0.07),
      timestamp: ts || new Date().toISOString()
    });
  }

  entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  let totalKm = 0;
  let soloKm = 0;
  let groupKm = 0;
  let commuteKm = 0;
  let totalDurationMins = 0;
  let speedSumWeighted = 0;
  let speedWeightTotal = 0;
  let carbonSavedKg = 0;

  const cityMap = new Map<string, { city: string; visits: number; km: number }>();

  for (const e of entries) {
    totalKm += e.distanceKm;
    totalDurationMins += e.durationMins;
    carbonSavedKg += e.carbonSavedKg;
    if (e.kind === 'solo') soloKm += e.distanceKm;
    else if (e.kind === 'group') groupKm += e.distanceKm;
    else if (e.kind === 'commute') commuteKm += e.distanceKm;

    if (e.avgSpeedKmh > 0) {
      speedSumWeighted += e.avgSpeedKmh * Math.max(1, e.durationMins);
      speedWeightTotal += Math.max(1, e.durationMins);
      if (e.avgSpeedKmh > maxSpeedKmh) maxSpeedKmh = Math.round(e.avgSpeedKmh);
    }

    const key = e.cityTag.toLowerCase();
    const prev = cityMap.get(key);
    if (prev) {
      prev.visits += 1;
      prev.km += e.distanceKm;
    } else {
      cityMap.set(key, { city: e.cityTag, visits: 1, km: e.distanceKm });
    }
  }

  const topPlaces = Array.from(cityMap.values())
    .sort((a, b) => b.visits - a.visits || b.km - a.km)
    .map((p) => ({ ...p, km: Math.round(p.km * 10) / 10 }))
    .slice(0, 10);

  return {
    totalKm: Math.round(totalKm * 10) / 10,
    soloKm: Math.round(soloKm * 10) / 10,
    groupKm: Math.round(groupKm * 10) / 10,
    commuteKm: Math.round(commuteKm * 10) / 10,
    totalTripsAndRides: entries.length,
    totalDurationMins: Math.round(totalDurationMins),
    avgSpeedKmh: speedWeightTotal > 0 ? Math.round((speedSumWeighted / speedWeightTotal) * 10) / 10 : 0,
    maxSpeedKmh: Math.round(maxSpeedKmh),
    carbonSavedKg: Math.round(carbonSavedKg * 10) / 10,
    uniqueCitiesCount: cityMap.size,
    topPlaces,
    entries
  };
}

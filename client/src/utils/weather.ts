import { getDistanceKm } from './geo';

export interface RouteWeather {
  tempC: number;
  label: string;
  emoji: string;
  rainProbPct: number;
  isRainAlert: boolean;
  isFogAlert: boolean;
  isHazardWeather: boolean;
  windKmh: number;
}

export interface RouteWeatherCheckpoint {
  id: string;
  kmMark: number;
  label: string;
  lat: number;
  lng: number;
  weather: RouteWeather;
}

const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
const weatherCache = new Map<string, { data: RouteWeather; ts: number }>();

function mapWmoCode(code: number): { label: string; emoji: string; isRainy: boolean; isFoggy: boolean } {
  if (code === 0) return { label: 'Clear', emoji: '☀️', isRainy: false, isFoggy: false };
  if (code === 1 || code === 2) return { label: 'Partly Cloudy', emoji: '⛅', isRainy: false, isFoggy: false };
  if (code === 3) return { label: 'Cloudy', emoji: '☁️', isRainy: false, isFoggy: false };
  if (code === 45 || code === 48) return { label: 'Fog', emoji: '🌫️', isRainy: false, isFoggy: true };
  if (code >= 51 && code <= 57) return { label: 'Drizzle', emoji: '🌦️', isRainy: true, isFoggy: false };
  if (code >= 61 && code <= 67) return { label: 'Rain', emoji: '🌧️', isRainy: true, isFoggy: false };
  if (code >= 71 && code <= 77) return { label: 'Snow', emoji: '❄️', isRainy: true, isFoggy: false };
  if (code >= 80 && code <= 82) return { label: 'Showers', emoji: '🌧️', isRainy: true, isFoggy: false };
  if (code >= 85 && code <= 86) return { label: 'Snow Showers', emoji: '🌨️', isRainy: true, isFoggy: false };
  if (code >= 95 && code <= 99) return { label: 'Thunderstorm', emoji: '⛈️', isRainy: true, isFoggy: false };
  return { label: 'Fair', emoji: '🌤️', isRainy: false, isFoggy: false };
}

/** Fetches live weather from Open-Meteo (100% free, no API key required) with 10-min cache. */
export async function fetchPointWeather(lat: number, lng: number): Promise<RouteWeather | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.ts < WEATHER_CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&current=temperature_2m,weather_code,wind_speed_10m,precipitation` +
      `&hourly=precipitation_probability&forecast_days=1&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    const cur = json?.current;
    if (!cur || typeof cur.temperature_2m !== 'number') return null;

    const mapped = mapWmoCode(Number(cur.weather_code ?? 0));
    const probs: number[] = Array.isArray(json?.hourly?.precipitation_probability)
      ? json.hourly.precipitation_probability
      : [];
    const curHour = new Date().getHours();
    const upcomingSlice = probs.slice(curHour, Math.min(probs.length, curHour + 4));
    const rainProbPct = upcomingSlice.length > 0 ? Math.max(...upcomingSlice.map((n) => Number(n) || 0)) : 0;
    const hasCurrentPrecip = Number(cur.precipitation || 0) > 0.1;
    const isRainAlert = mapped.isRainy || hasCurrentPrecip || rainProbPct >= 50;
    const isFogAlert = mapped.isFoggy;

    const data: RouteWeather = {
      tempC: Math.round(cur.temperature_2m),
      label: mapped.label,
      emoji: mapped.emoji,
      rainProbPct: Math.round(rainProbPct),
      isRainAlert,
      isFogAlert,
      isHazardWeather: isRainAlert || isFogAlert,
      windKmh: Math.round(Number(cur.wind_speed_10m || 0))
    };

    weatherCache.set(key, { data, ts: Date.now() });
    return data;
  } catch {
    return null;
  }
}

/**
 * Samples 25 km / 50 km route weather checkpoints along a route polyline (plus Start & Destination)
 * so riders can check Rain/Fog along the whole corridor, not just the endpoint.
 */
export async function fetchRouteWeatherCheckpoints(
  coords: [number, number][],
  totalDistanceKm?: number
): Promise<RouteWeatherCheckpoint[]> {
  if (!Array.isArray(coords) || coords.length < 2) return [];

  // Compute cumulative distances along polyline
  const cumKm: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const seg = getDistanceKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
    cumKm.push(cumKm[i - 1] + seg);
  }
  const routeKm = totalDistanceKm && totalDistanceKm > 0 ? totalDistanceKm : cumKm[cumKm.length - 1];
  if (routeKm < 4) return [];

  // Choose clean step: 25km for medium highways, 50km for long trips, midpoint for short suburban rides
  const intervalKm = routeKm >= 160 ? 50 : routeKm >= 22 ? 25 : Math.max(8, Math.round(routeKm / 2));
  const rawTargets: { kmMark: number; label: string; lat: number; lng: number }[] = [
    { kmMark: 0, label: 'Start', lat: coords[0][0], lng: coords[0][1] }
  ];

  let nextMark = intervalKm;
  for (let i = 1; i < coords.length - 1 && rawTargets.length < 6; i++) {
    if (cumKm[i] >= nextMark && routeKm - cumKm[i] >= Math.min(10, intervalKm * 0.45)) {
      rawTargets.push({
        kmMark: Math.round(nextMark),
        label: `${Math.round(nextMark)} km`,
        lat: coords[i][0],
        lng: coords[i][1]
      });
      nextMark += intervalKm;
    }
  }

  const lastPt = coords[coords.length - 1];
  rawTargets.push({
    kmMark: Math.round(routeKm),
    label: `Dest (${Math.round(routeKm)} km)`,
    lat: lastPt[0],
    lng: lastPt[1]
  });

  const results = await Promise.all(
    rawTargets.map(async (pt, idx) => {
      const w = await fetchPointWeather(pt.lat, pt.lng);
      if (!w) return null;
      return {
        id: `rw-${idx}-${pt.kmMark}`,
        kmMark: pt.kmMark,
        label: pt.label,
        lat: pt.lat,
        lng: pt.lng,
        weather: w
      } as RouteWeatherCheckpoint;
    })
  );

  return results.filter((r): r is RouteWeatherCheckpoint => r !== null);
}

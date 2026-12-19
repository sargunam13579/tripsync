export interface RouteWeather {
  tempC: number;
  label: string;
  emoji: string;
  rainProbPct: number;
  isRainAlert: boolean;
  windKmh: number;
}

const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
const weatherCache = new Map<string, { data: RouteWeather; ts: number }>();

function mapWmoCode(code: number): { label: string; emoji: string; isRainy: boolean } {
  if (code === 0) return { label: 'Clear', emoji: '☀️', isRainy: false };
  if (code === 1 || code === 2) return { label: 'Partly Cloudy', emoji: '⛅', isRainy: false };
  if (code === 3) return { label: 'Cloudy', emoji: '☁️', isRainy: false };
  if (code === 45 || code === 48) return { label: 'Fog', emoji: '🌫️', isRainy: false };
  if (code >= 51 && code <= 57) return { label: 'Drizzle', emoji: '🌦️', isRainy: true };
  if (code >= 61 && code <= 67) return { label: 'Rain', emoji: '🌧️', isRainy: true };
  if (code >= 71 && code <= 77) return { label: 'Snow', emoji: '❄️', isRainy: true };
  if (code >= 80 && code <= 82) return { label: 'Showers', emoji: '🌧️', isRainy: true };
  if (code >= 85 && code <= 86) return { label: 'Snow Showers', emoji: '🌨️', isRainy: true };
  if (code >= 95 && code <= 99) return { label: 'Thunderstorm', emoji: '⛈️', isRainy: true };
  return { label: 'Fair', emoji: '🌤️', isRainy: false };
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

    const data: RouteWeather = {
      tempC: Math.round(cur.temperature_2m),
      label: mapped.label,
      emoji: mapped.emoji,
      rainProbPct: Math.round(rainProbPct),
      isRainAlert: mapped.isRainy || hasCurrentPrecip || rainProbPct >= 50,
      windKmh: Math.round(Number(cur.wind_speed_10m || 0))
    };

    weatherCache.set(key, { data, ts: Date.now() });
    return data;
  } catch {
    return null;
  }
}

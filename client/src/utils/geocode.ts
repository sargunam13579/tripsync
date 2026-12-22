import { getDistanceKm } from './geo';
import { api } from '../services/api';

export interface GeocodeCandidate {
  lat: string;
  lon: string;
  display_name: string;
  score?: number;
  category?: string;
  distanceKm?: number;
  matchedBy?: string;
}

const CLIENT_ALIAS_MAP: Record<string, string> = {
  kovai: 'Coimbatore',
  cbe: 'Coimbatore',
  trichy: 'Tiruchirappalli',
  tiruchi: 'Tiruchirappalli',
  tiruchirapalli: 'Tiruchirappalli',
  pondy: 'Puducherry',
  pondi: 'Puducherry',
  pondicherry: 'Puducherry',
  pondichery: 'Puducherry',
  madura: 'Madurai',
  maduri: 'Madurai',
  madras: 'Chennai',
  chenai: 'Chennai',
  velore: 'Vellore',
  vellur: 'Vellore',
  nellai: 'Tirunelveli',
  tuticorin: 'Thoothukudi',
  tanjore: 'Thanjavur',
  kanchi: 'Kanchipuram',
  tirupur: 'Tiruppur',
  mamallapuram: 'Mahabalipuram',
  mahabs: 'Mahabalipuram',
  kodai: 'Kodaikanal',
  udhagamandalam: 'Ooty',
  ootacamund: 'Ooty',
  tambarm: 'Tambaram',
  tnagar: 'T Nagar',
  't.nagar': 'T Nagar',
  cmbt: 'Koyambedu',
  omr: 'Sholinganallur',
  ecr: 'East Coast Road Chennai',
  blr: 'Bengaluru',
  bangalore: 'Bengaluru',
  hyd: 'Hyderabad',
  cochin: 'Kochi',
  trivandrum: 'Thiruvananthapuram',
  tvm: 'Thiruvananthapuram',
  mysore: 'Mysuru',
  bombay: 'Mumbai',
  vizag: 'Visakhapatnam',
  '\u0BAE\u0BA4\u0BC1\u0BB0\u0BC8': 'Madurai',
  '\u0B9A\u0BC6\u0BA9\u0BCD\u0BA9\u0BC8': 'Chennai',
  '\u0BA4\u0BBF\u0BB0\u0BC1\u0B9A\u0BCD\u0B9A\u0BBF': 'Tiruchirappalli',
  '\u0B95\u0BCB\u0BAF\u0BAE\u0BCD\u0BAA\u0BC1\u0BA4\u0BCD\u0BA4\u0BC2\u0BB0\u0BCD': 'Coimbatore',
  '\u0BAA\u0BC1\u0BA4\u0BC1\u0B9A\u0BCD\u0B9A\u0BC7\u0BB0\u0BBF': 'Puducherry',
  '\u0B8A\u0B9F\u0BCD\u0B9F\u0BBF': 'Ooty',
  '\u0B95\u0BCA\u0B9F\u0BC8\u0B95\u0BCD\u0B95\u0BBE\u0BA9\u0BB2\u0BCD': 'Kodaikanal',
  '\u0BA4\u0BBE\u0BAE\u0BCD\u0BAA\u0BB0\u0BAE\u0BCD': 'Tambaram'
};

function cleanPlaceQuery(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  const exactAlias = CLIENT_ALIAS_MAP[trimmed.toLowerCase()];
  if (exactAlias) return exactAlias;

  return trimmed
    .replace(/\bstaion\b/gi, 'station')
    .replace(/\bstaton\b/gi, 'station')
    .replace(/\brailwy\b/gi, 'railway')
    .replace(/\barport\b/gi, 'airport')
    .replace(/\bairpot\b/gi, 'airport')
    .replace(/\bhotl\b/gi, 'hotel')
    .replace(/\bresturant\b/gi, 'restaurant')
    .replace(/\bhospitl\b/gi, 'hospital')
    .replace(/\bpetrl\b/gi, 'petrol')
    .replace(/\btempl\b/gi, 'temple')
    .replace(/\bbeech\b/gi, 'beach')
    .replace(/\bbustand\b/gi, 'bus stand')
    .replace(/\bjunshin\b/gi, 'junction');
}

function normalizeStr(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function fuzzySimilarity(a: string, b: string): number {
  const na = normalizeStr(a);
  const nb = normalizeStr(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (nb.startsWith(na)) return 0.9;
  const d = levenshtein(na, nb);
  return Math.max(0, 1 - d / Math.max(na.length, nb.length));
}

function formatPhotonFeature(feat: any): GeocodeCandidate | null {
  const coords = feat?.geometry?.coordinates;
  const props = feat?.properties;
  if (!Array.isArray(coords) || coords.length < 2 || !props) return null;

  const parts = [
    props.name,
    props.street,
    props.suburb || props.district,
    props.city || props.town || props.village || props.county,
    props.state,
    props.country
  ].filter(Boolean);

  const uniqueParts = Array.from(new Set(parts.map((p: any) => String(p).trim())));
  if (uniqueParts.length === 0) return null;

  const type = String(props.osm_value || props.type || '').toLowerCase();
  const baseBoost =
    type === 'city' || type === 'town' || type === 'village'
      ? 35
      : type === 'suburb' || type === 'locality' || type === 'station' || type === 'bus_station'
        ? 25
        : 10;

  return {
    lon: String(coords[0]),
    lat: String(coords[1]),
    display_name: uniqueParts.join(', '),
    category: type || undefined,
    score: baseBoost,
    matchedBy: 'photon'
  };
}

async function fetchPhoton(q: string, near?: { lat: number; lng: number } | null): Promise<GeocodeCandidate[]> {
  try {
    const params = new URLSearchParams({ q, limit: '6', lang: 'en' });
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      params.set('lat', String(near.lat));
      params.set('lon', String(near.lng));
    }
    const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    const feats = Array.isArray(data?.features) ? data.features : [];
    return feats.map(formatPhotonFeature).filter((x: GeocodeCandidate | null): x is GeocodeCandidate => Boolean(x));
  } catch {
    return [];
  }
}

async function fetchNominatim(q: string, near?: { lat: number; lng: number } | null): Promise<GeocodeCandidate[]> {
  try {
    const params = new URLSearchParams({
      format: 'json',
      q,
      limit: '6',
      'accept-language': 'en',
      addressdetails: '1'
    });
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      const pad = 1.5;
      params.set('viewbox', `${near.lng - pad},${near.lat + pad},${near.lng + pad},${near.lat - pad}`);
      if (near.lat >= 6 && near.lat <= 37 && near.lng >= 68 && near.lng <= 98) {
        params.set('countrycodes', 'in');
      }
    }
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .filter((d: any) => d?.lat && d?.lon && d?.display_name)
      .map((d: any) => ({
        lat: String(d.lat),
        lon: String(d.lon),
        display_name: String(d.display_name),
        category: d.type || d.class || undefined,
        score: Math.round((Number(d.importance) || 0.3) * 50) + 15,
        matchedBy: 'nominatim'
      }));
  } catch {
    return [];
  }
}

function rankAndDedupe(
  candidates: GeocodeCandidate[],
  cleanedQuery: string,
  near?: { lat: number; lng: number } | null
): GeocodeCandidate[] {
  const qLower = normalizeStr(cleanedQuery);
  const tokens = qLower.split(' ').filter((t) => t.length >= 2);

  const scored = candidates.map((c) => {
    const label = normalizeStr(c.display_name);
    const primary = normalizeStr(c.display_name.split(',')[0]);
    let score = c.score || 10;

    if (primary === qLower) score += 90;
    else if (primary.startsWith(qLower)) score += 60;
    else if (primary.includes(qLower)) score += 35;

    // Levenshtein fuzzy similarity bonus
    score += Math.round(fuzzySimilarity(qLower, primary) * 55);

    let matchedTokens = 0;
    const labelWords = label.split(' ');
    for (const t of tokens) {
      if (label.includes(t)) matchedTokens += 1;
      else if (labelWords.some((lw) => fuzzySimilarity(t, lw) >= 0.78)) matchedTokens += 0.85;
    }
    if (tokens.length > 0) {
      score += (matchedTokens / tokens.length) * 40;
    }

    let distanceKm = c.distanceKm;
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      distanceKm = Math.round(getDistanceKm(near.lat, near.lng, parseFloat(c.lat), parseFloat(c.lon)) * 10) / 10;
      if (distanceKm <= 25) score += 35;
      else if (distanceKm <= 150) score += 22;
      else if (distanceKm <= 600) score += 10;
      else if (distanceKm > 2500) score -= 25;
    }

    return { ...c, distanceKm, score };
  });

  scored.sort((a, b) => (b.score || 0) - (a.score || 0));

  const deduped: GeocodeCandidate[] = [];
  for (const item of scored) {
    const latNum = parseFloat(item.lat);
    const lonNum = parseFloat(item.lon);
    const primaryName = normalizeStr(item.display_name.split(',')[0]);
    const isDuplicate = deduped.some(
      (d) =>
        getDistanceKm(latNum, lonNum, parseFloat(d.lat), parseFloat(d.lon)) < 0.8 &&
        normalizeStr(d.display_name.split(',')[0]) === primaryName
    );
    if (!isDuplicate) deduped.push(item);
    if (deduped.length >= 8) break;
  }
  return deduped;
}

// Client LRU Cache (60 entries, 2 min TTL) for instant repeat typing
const CLIENT_CACHE = new Map<string, { ts: number; data: GeocodeCandidate[] }>();
const MAX_CLIENT_CACHE = 60;
const CLIENT_TTL_MS = 2 * 60 * 1000;

function saveClientCache(key: string, data: GeocodeCandidate[]) {
  if (CLIENT_CACHE.has(key)) CLIENT_CACHE.delete(key);
  CLIENT_CACHE.set(key, { ts: Date.now(), data });
  if (CLIENT_CACHE.size > MAX_CLIENT_CACHE) {
    const oldest = CLIENT_CACHE.keys().next().value;
    if (oldest) CLIENT_CACHE.delete(oldest);
  }
}

export async function geocodeSearch(
  rawQuery: string,
  near?: { lat: number; lng: number } | null
): Promise<GeocodeCandidate[]> {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return [];

  const cacheKey = `${trimmed.toLowerCase()}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : 'none'}`;
  const cached = CLIENT_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.ts < CLIENT_TTL_MS) {
    return cached.data;
  }

  // 1. Primary: Backend Smart Search Engine (NLP + Fuzzy/Levenshtein + Tamil Transliteration + Trigram + Spatial + Proxy)
  try {
    const params: Record<string, string | number> = { q: trimmed };
    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      params.lat = near.lat;
      params.lng = near.lng;
    }
    const res = await api.get('/places/smart-search', { params, timeout: 6000 });
    const serverResults = res.data?.results;
    if (Array.isArray(serverResults) && serverResults.length > 0) {
      saveClientCache(cacheKey, serverResults);
      return serverResults;
    }
  } catch {
    // Fall through to client-side fallback when offline or server waking up
  }

  // 2. Fallback: Direct Photon + Nominatim with client alias/typo normalization & Levenshtein ranking
  const cleaned = cleanPlaceQuery(trimmed);
  const [photonRes, nominatimRes] = await Promise.all([
    fetchPhoton(cleaned, near),
    fetchNominatim(cleaned, near)
  ]);

  let combined = rankAndDedupe([...nominatimRes, ...photonRes], cleaned, near);

  if (combined.length === 0 && cleaned.split(/\s+/).length > 2) {
    const trailing = cleaned.split(/\s+/).slice(-2).join(' ');
    const [p2, n2] = await Promise.all([fetchPhoton(trailing, near), fetchNominatim(trailing, near)]);
    combined = rankAndDedupe([...n2, ...p2], trailing, near);
  }

  if (combined.length > 0) {
    saveClientCache(cacheKey, combined);
  }
  return combined;
}

export async function reverseGeocode(lat: number, lng: number, zoom?: number): Promise<string> {
  try {
    const zoomParam = zoom != null ? `&zoom=${Math.round(zoom)}` : '';
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}${zoomParam}&accept-language=en`
    );
    const data = await res.json();
    if (data?.address) {
      const a = data.address;
      const parts =
        zoom != null && zoom <= 11
          ? [a.city || a.town || a.state_district || a.county, a.state, a.country].filter(Boolean)
          : zoom != null && zoom <= 14
            ? [
                a.suburb || a.town || a.village || a.neighbourhood,
                a.city || a.state_district,
                a.state
              ].filter(Boolean)
            : [
                a.road || a.neighbourhood || a.suburb || a.amenity || a.tourism,
                a.city || a.town || a.village || a.state_district,
                a.state
              ].filter(Boolean);
      const unique = Array.from(new Set(parts));
      if (unique.length > 0) return unique.join(', ');
    }
    if (data?.display_name) {
      return String(data.display_name).split(',').slice(0, 3).join(',').trim();
    }
  } catch {}
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

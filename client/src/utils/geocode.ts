import { getDistanceKm } from './geo';

export interface GeocodeCandidate {
  lat: string;
  lon: string;
  display_name: string;
  score?: number;
}

function cleanPlaceQuery(raw: string): string {
  return raw
    .trim()
    .replace(/\bstaion\b/gi, 'station')
    .replace(/\brailwy\b/gi, 'railway')
    .replace(/\barport\b/gi, 'airport')
    .replace(/\bhotl\b/gi, 'hotel')
    .replace(/\bresturant\b/gi, 'restaurant');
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
    score: baseBoost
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
      // Prioritize India when user is near/in India, without blocking global results elsewhere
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
        score: Math.round((Number(d.importance) || 0.3) * 50) + 15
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
  const qLower = cleanedQuery.toLowerCase();
  const tokens = qLower.split(/[\s,]+/).filter((t) => t.length >= 2);

  const scored = candidates.map((c) => {
    const label = c.display_name.toLowerCase();
    const primary = label.split(',')[0].trim();
    let score = c.score || 10;

    if (primary === qLower) score += 80;
    else if (primary.startsWith(qLower)) score += 55;
    else if (primary.includes(qLower)) score += 35;

    let matchedTokens = 0;
    for (const t of tokens) {
      if (label.includes(t)) matchedTokens += 1;
    }
    if (tokens.length > 0) {
      score += (matchedTokens / tokens.length) * 40;
    }

    if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
      const dist = getDistanceKm(near.lat, near.lng, parseFloat(c.lat), parseFloat(c.lon));
      if (dist <= 25) score += 35;
      else if (dist <= 150) score += 22;
      else if (dist <= 600) score += 10;
      else if (dist > 2500) score -= 25;
    }

    return { ...c, score };
  });

  scored.sort((a, b) => (b.score || 0) - (a.score || 0));

  const deduped: GeocodeCandidate[] = [];
  for (const item of scored) {
    const latNum = parseFloat(item.lat);
    const lonNum = parseFloat(item.lon);
    const primaryName = item.display_name.split(',')[0].trim().toLowerCase();
    const isDuplicate = deduped.some(
      (d) =>
        getDistanceKm(latNum, lonNum, parseFloat(d.lat), parseFloat(d.lon)) < 0.8 &&
        d.display_name.split(',')[0].trim().toLowerCase() === primaryName
    );
    if (!isDuplicate) {
      deduped.push(item);
    }
    if (deduped.length >= 6) break;
  }
  return deduped;
}

export async function geocodeSearch(
  rawQuery: string,
  near?: { lat: number; lng: number } | null
): Promise<GeocodeCandidate[]> {
  const cleaned = cleanPlaceQuery(rawQuery);
  if (!cleaned) return [];

  // Query Photon + Nominatim in parallel and rank jointly for best local accuracy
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

  return combined;
}

export async function reverseGeocode(lat: number, lng: number): Promise<string> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=en`
    );
    const data = await res.json();
    if (data?.address) {
      const a = data.address;
      const parts = [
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

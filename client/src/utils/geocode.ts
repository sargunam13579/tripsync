export interface GeocodeCandidate {
  lat: string;
  lon: string;
  display_name: string;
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

  return {
    lon: String(coords[0]),
    lat: String(coords[1]),
    display_name: uniqueParts.join(', ')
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
        display_name: String(d.display_name)
      }));
  } catch {
    return [];
  }
}

export async function geocodeSearch(
  rawQuery: string,
  near?: { lat: number; lng: number } | null
): Promise<GeocodeCandidate[]> {
  const cleaned = cleanPlaceQuery(rawQuery);
  if (!cleaned) return [];

  // Prefer Photon (fast OSM autocomplete with GPS proximity ranking), fallback to Nominatim
  let results = await fetchPhoton(cleaned, near);
  if (results.length === 0) {
    results = await fetchNominatim(cleaned, near);
  }
  if (results.length === 0 && cleaned.split(/\s+/).length > 1) {
    const shortQ = cleaned.split(/\s+/).slice(0, 2).join(' ');
    results = await fetchPhoton(shortQ, near);
    if (results.length === 0) {
      results = await fetchNominatim(shortQ, near);
    }
  }
  return results;
}

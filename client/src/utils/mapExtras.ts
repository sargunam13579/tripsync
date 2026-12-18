import { getDistanceKm } from './geo';

export interface StreetPhoto {
  id: string;
  title: string;
  url: string;
  thumbUrl: string;
  lat: number;
  lng: number;
  distanceM: number;
  author?: string;
}

/** Fetches real geotagged Wikimedia Commons street & landmark photos near a coordinate. */
export async function fetchStreetPhotos(lat: number, lng: number, radiusM = 1500): Promise<StreetPhoto[]> {
  try {
    const geoUrl = `https://commons.wikimedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat}|${lng}&gsradius=${Math.min(10000, radiusM)}&gsnamespace=6&gslimit=16&format=json&origin=*`;
    const geoRes = await fetch(geoUrl);
    if (!geoRes.ok) return [];
    const geoJson = await geoRes.json();
    const hits: any[] = geoJson?.query?.geosearch || [];
    if (hits.length === 0) return [];

    const pageIds = hits.map((h) => h.pageid).join('|');
    const infoUrl = `https://commons.wikimedia.org/w/api.php?action=query&pageids=${pageIds}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800&format=json&origin=*`;
    const infoRes = await fetch(infoUrl);
    if (!infoRes.ok) return [];
    const infoJson = await infoRes.json();
    const pages = infoJson?.query?.pages || {};

    return hits
      .map((h) => {
        const page = pages[String(h.pageid)];
        const info = page?.imageinfo?.[0];
        if (!info?.url || !/\.(jpe?g|png|webp)$/i.test(info.url)) return null;
        return {
          id: String(h.pageid),
          title: String(h.title || '').replace(/^File:/i, '').replace(/\.[^.]+$/, '').replace(/_/g, ' '),
          url: info.url,
          thumbUrl: info.thumburl || info.url,
          lat: h.lat,
          lng: h.lon,
          distanceM: Math.round(getDistanceKm(lat, lng, h.lat, h.lon) * 1000),
          author: info.extmetadata?.Artist?.value?.replace(/<[^>]*>/g, '')?.trim()
        } as StreetPhoto;
      })
      .filter((x): x is StreetPhoto => Boolean(x))
      .sort((a, b) => a.distanceM - b.distanceM)
      .slice(0, 12);
  } catch {
    return [];
  }
}

/** Computes minimum distance in meters from point (lat, lng) to a route polyline. */
export function minDistanceToPolylineMeters(
  lat: number,
  lng: number,
  polyline: [number, number][]
): number {
  if (!polyline || polyline.length === 0) return Infinity;
  // Sample every vertex (or step=2 for very long polylines) for sub-millisecond performance
  const step = polyline.length > 600 ? 2 : 1;
  let minKm = Infinity;
  for (let i = 0; i < polyline.length; i += step) {
    const d = getDistanceKm(lat, lng, polyline[i][0], polyline[i][1]);
    if (d < minKm) minKm = d;
  }
  return minKm * 1000;
}

export interface NavigationStep {
  instruction: string;
  roadName: string;
  maneuverType: string;
  modifier: string;
  lat: number;
  lng: number;
  distanceM: number;
}

/** Builds clean human-readable turn instruction text from OSRM step fields. */
export function formatOsrmStepInstruction(step: any): string {
  const mType = step?.maneuver?.type || 'continue';
  const mod = step?.maneuver?.modifier || '';
  const road = step?.name ? ` onto ${step.name}` : '';

  if (mType === 'depart') return `Head ${mod || 'straight'}${road}`;
  if (mType === 'arrive') return 'Arrive at destination';
  if (mType === 'roundabout' || mType === 'rotary') {
    const exit = step?.maneuver?.exit ? ` take exit ${step.maneuver.exit}` : '';
    return `Enter roundabout${exit}${road}`;
  }
  if (mType === 'turn' || mType === 'end of road' || mType === 'fork' || mType === 'off ramp') {
    return `Turn ${mod || 'ahead'}${road}`;
  }
  if (mType === 'new name' || mType === 'continue') {
    return mod && mod !== 'straight' ? `Keep ${mod}${road}` : `Continue${road || ' straight'}`;
  }
  return `${mType} ${mod}${road}`.trim();
}

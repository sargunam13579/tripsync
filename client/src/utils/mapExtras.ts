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

export interface PolylineProjection {
  segmentIdx: number;
  projectedPoint: [number, number];
  distanceM: number;
  traveledCoords: [number, number][];
  remainingCoords: [number, number][];
  traveledRatio: number;
}

/**
 * Projects a GPS point onto the closest segment of a route polyline using a local tangent plane (meters).
 * Returns perpendicular distance, split traveled/remaining polylines, and progress ratio (0..1).
 */
export function projectPointOntoPolyline(
  lat: number,
  lng: number,
  polyline: [number, number][]
): PolylineProjection | null {
  if (!polyline || polyline.length === 0) return null;
  if (polyline.length === 1) {
    const dM = getDistanceKm(lat, lng, polyline[0][0], polyline[0][1]) * 1000;
    return {
      segmentIdx: 0,
      projectedPoint: [polyline[0][0], polyline[0][1]],
      distanceM: dM,
      traveledCoords: [polyline[0]],
      remainingCoords: [polyline[0]],
      traveledRatio: 0
    };
  }

  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180));

  let bestDistSq = Infinity;
  let bestSegIdx = 0;
  let bestT = 0;
  let bestProjLat = polyline[0][0];
  let bestProjLng = polyline[0][1];

  for (let i = 0; i < polyline.length - 1; i++) {
    const aLat = polyline[i][0];
    const aLng = polyline[i][1];
    const bLat = polyline[i + 1][0];
    const bLng = polyline[i + 1][1];

    const ax = (aLng - lng) * mPerDegLng;
    const ay = (aLat - lat) * mPerDegLat;
    const bx = (bLng - lng) * mPerDegLng;
    const by = (bLat - lat) * mPerDegLat;

    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;

    let t = 0;
    if (lenSq > 1e-6) {
      t = (-ax * abx - ay * aby) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }

    const px = ax + abx * t;
    const py = ay + aby * t;
    const distSq = px * px + py * py;

    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestSegIdx = i;
      bestT = t;
      bestProjLat = aLat + (bLat - aLat) * t;
      bestProjLng = aLng + (bLng - aLng) * t;
    }
  }

  const projectedPoint: [number, number] = [bestProjLat, bestProjLng];
  const traveledCoords: [number, number][] = polyline.slice(0, bestSegIdx + 1);
  const lastTraveled = traveledCoords[traveledCoords.length - 1];
  if (!lastTraveled || Math.abs(lastTraveled[0] - bestProjLat) > 1e-7 || Math.abs(lastTraveled[1] - bestProjLng) > 1e-7) {
    traveledCoords.push(projectedPoint);
  }

  const remainingCoords: [number, number][] = [projectedPoint];
  const firstRemaining = polyline[bestSegIdx + 1];
  if (firstRemaining && (Math.abs(firstRemaining[0] - bestProjLat) > 1e-7 || Math.abs(firstRemaining[1] - bestProjLng) > 1e-7)) {
    remainingCoords.push(...polyline.slice(bestSegIdx + 1));
  } else {
    remainingCoords.push(...polyline.slice(bestSegIdx + 2));
  }

  const traveledRatio = Math.min(1, Math.max(0, (bestSegIdx + bestT) / Math.max(1, polyline.length - 1)));

  return {
    segmentIdx: bestSegIdx,
    projectedPoint,
    distanceM: Math.sqrt(bestDistSq),
    traveledCoords,
    remainingCoords,
    traveledRatio
  };
}

/** Computes minimum distance in meters from point (lat, lng) to a route polyline (segment-accurate). */
export function minDistanceToPolylineMeters(
  lat: number,
  lng: number,
  polyline: [number, number][]
): number {
  const proj = projectPointOntoPolyline(lat, lng, polyline);
  return proj ? proj.distanceM : Infinity;
}

/** Finds the closest step index near or just ahead of a given GPS point. */
export function findClosestStepIndex(lat: number, lng: number, steps: NavigationStep[]): number {
  if (!steps || steps.length === 0) return 0;
  let bestIdx = 0;
  let bestKm = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const d = getDistanceKm(lat, lng, steps[i].lat, steps[i].lng);
    if (d < bestKm) {
      bestKm = d;
      bestIdx = i;
    }
  }
  return Math.min(steps.length - 1, bestIdx);
}

/** Clips speed/transit segments so only the portion ahead of the projected GPS point remains colored. */
export function sliceRemainingSpeedSegments<T extends { positions: [number, number][]; color: string }>(
  segments: T[],
  splitPoint: [number, number]
): T[] {
  if (!segments || segments.length === 0) return [];
  const [sLat, sLng] = splitPoint;
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.max(0.1, Math.cos((sLat * Math.PI) / 180));

  let bestSegIdx = 0;
  let bestPtIdx = 0;
  let bestDistSq = Infinity;

  for (let si = 0; si < segments.length; si++) {
    const pts = segments[si].positions;
    if (!pts || pts.length < 2) continue;
    for (let pi = 0; pi < pts.length - 1; pi++) {
      const a = pts[pi];
      const b = pts[pi + 1];
      const ax = (a[1] - sLng) * mPerDegLng;
      const ay = (a[0] - sLat) * mPerDegLat;
      const bx = (b[1] - sLng) * mPerDegLng;
      const by = (b[0] - sLat) * mPerDegLat;
      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      let t = 0;
      if (lenSq > 1e-6) {
        t = (-ax * abx - ay * aby) / lenSq;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      const px = ax + abx * t;
      const py = ay + aby * t;
      const distSq = px * px + py * py;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSegIdx = si;
        bestPtIdx = pi;
      }
    }
  }

  const result: T[] = [];
  const hitSeg = segments[bestSegIdx];
  if (hitSeg) {
    const tail: [number, number][] = [splitPoint, ...hitSeg.positions.slice(bestPtIdx + 1)];
    if (tail.length >= 2) {
      result.push({ ...hitSeg, positions: tail });
    }
  }
  for (let si = bestSegIdx + 1; si < segments.length; si++) {
    if (segments[si].positions.length >= 2) {
      result.push(segments[si]);
    }
  }
  return result;
}

/**
 * Clips a group member's selected route right where it merges onto any higher-priority (closer-to-DEST or user) route.
 * Draws ONLY the unique unmerged branch up to the exact junction point on the ahead route (prevents overlapping line clutter).
 */
export function clipRouteBeforeMerge(
  memberCoords: [number, number][],
  aheadRoutes: [number, number][][],
  mergeThresholdM = 45
): [number, number][] {
  if (!memberCoords || memberCoords.length < 2) return [];
  const validAhead = aheadRoutes.filter((r) => Array.isArray(r) && r.length >= 2);
  if (validAhead.length === 0) return memberCoords;

  const findNearestAhead = (pt: [number, number]) => {
    let bestDistM = Infinity;
    let bestPoint: [number, number] | null = null;
    for (const r of validAhead) {
      const proj = projectPointOntoPolyline(pt[0], pt[1], r);
      if (proj && proj.distanceM < bestDistM) {
        bestDistM = proj.distanceM;
        bestPoint = proj.projectedPoint;
      }
    }
    return { distM: bestDistM, point: bestPoint };
  };

  let firstUnmergedIdx = -1;
  for (let i = 0; i < memberCoords.length; i++) {
    const { distM } = findNearestAhead(memberCoords[i]);
    if (distM > mergeThresholdM) {
      firstUnmergedIdx = i;
      break;
    }
  }

  // Entire route lies on an ahead/user route -> no redundant line needed
  if (firstUnmergedIdx === -1) return [];

  const startIdx = firstUnmergedIdx > 0 ? firstUnmergedIdx - 1 : 0;
  const branch: [number, number][] = [];
  if (startIdx > 0) {
    const snapStart = findNearestAhead(memberCoords[startIdx]).point;
    branch.push(snapStart || memberCoords[startIdx]);
  }

  for (let i = startIdx; i < memberCoords.length; i++) {
    const pt = memberCoords[i];
    if (i > firstUnmergedIdx) {
      const nearest = findNearestAhead(pt);
      if (nearest.distM <= mergeThresholdM && nearest.point) {
        branch.push(nearest.point);
        break;
      }
    }
    branch.push(pt);
  }

  return branch.length >= 2 ? branch : [];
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

import { BreadcrumbPoint, BreadcrumbTrailState, ParkedVehicleSpot } from '../types';
import { getDistanceKm } from './geo';

const PARKED_KEY_PREFIX = 'tripsync_parked_vehicle_';
const TRAIL_KEY_PREFIX = 'tripsync_breadcrumb_trail_';

export function getParkedSpot(userId: string): ParkedVehicleSpot | null {
  try {
    const raw = localStorage.getItem(`${PARKED_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ParkedVehicleSpot;
    if (
      parsed &&
      typeof parsed.lat === 'number' &&
      typeof parsed.lng === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveParkedSpot(userId: string, spot: ParkedVehicleSpot | null): void {
  try {
    const key = `${PARKED_KEY_PREFIX}${userId}`;
    if (spot) {
      localStorage.setItem(key, JSON.stringify(spot));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Fallback without photo if localStorage quota is tight
    if (spot?.photoDataUrl) {
      try {
        const { photoDataUrl: _, ...lite } = spot;
        localStorage.setItem(`${PARKED_KEY_PREFIX}${userId}`, JSON.stringify(lite));
      } catch {}
    }
  }
}

export function getBreadcrumbTrail(userId: string): BreadcrumbTrailState | null {
  try {
    const raw = localStorage.getItem(`${TRAIL_KEY_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BreadcrumbTrailState;
    if (parsed && Array.isArray(parsed.points)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveBreadcrumbTrail(userId: string, trail: BreadcrumbTrailState | null): void {
  try {
    const key = `${TRAIL_KEY_PREFIX}${userId}`;
    if (trail) {
      localStorage.setItem(key, JSON.stringify(trail));
    } else {
      localStorage.removeItem(key);
    }
  } catch {}
}

/**
 * Resizes and compresses a parking location photo so it stores reliably offline in localStorage.
 */
export function compressParkingPhoto(dataUrl: string, maxWidth = 720, quality = 0.68): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Initial forward compass bearing in degrees (0 = North, 90 = East, 180 = South, 270 = West).
 */
export function computeBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  const theta = Math.atan2(y, x);
  return ((theta * 180) / Math.PI + 360) % 360;
}

export function formatCardinalDirection(deg: number): string {
  const dirs = ['North', 'North-East', 'East', 'South-East', 'South', 'South-West', 'West', 'North-West'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

export function formatDistanceShort(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '0 m';
  const m = Math.round(km * 1000);
  if (m < 1000) return `${m} m`;
  return `${km.toFixed(2)} km`;
}

export function computeTrailTotalKm(points: BreadcrumbPoint[]): number {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += getDistanceKm(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
  }
  return total;
}

export interface BacktrackTargetInfo {
  targetPoint: BreadcrumbPoint;
  targetIdx: number;
  distToTargetKm: number;
  distAlongTrailToStartKm: number;
  bearingDeg: number;
  arrivedAtStart: boolean;
}

/**
 * Picks the next reverse waypoint along a recorded breadcrumb trail back toward points[0] (Start).
 * If user is already within 20m of nearest point i, advances target to i - 1 (toward Start).
 */
export function computeBacktrackTarget(
  userLoc: { lat: number; lng: number },
  points: BreadcrumbPoint[]
): BacktrackTargetInfo | null {
  if (!points || points.length === 0) return null;
  const startPt = points[0];
  const distToStartKm = getDistanceKm(userLoc.lat, userLoc.lng, startPt.lat, startPt.lng);
  if (distToStartKm * 1000 <= 18) {
    return {
      targetPoint: startPt,
      targetIdx: 0,
      distToTargetKm: distToStartKm,
      distAlongTrailToStartKm: distToStartKm,
      bearingDeg: computeBearingDeg(userLoc.lat, userLoc.lng, startPt.lat, startPt.lng),
      arrivedAtStart: true
    };
  }

  let nearestIdx = points.length - 1;
  let minKm = Infinity;
  for (let i = 0; i < points.length; i++) {
    const d = getDistanceKm(userLoc.lat, userLoc.lng, points[i].lat, points[i].lng);
    if (d < minKm) {
      minKm = d;
      nearestIdx = i;
    }
  }

  const targetIdx = minKm * 1000 <= 22 ? Math.max(0, nearestIdx - 1) : nearestIdx;
  const targetPoint = points[targetIdx];
  const distToTargetKm = getDistanceKm(userLoc.lat, userLoc.lng, targetPoint.lat, targetPoint.lng);
  const trailRemKm = computeTrailTotalKm(points.slice(0, targetIdx + 1)) + distToTargetKm;

  return {
    targetPoint,
    targetIdx,
    distToTargetKm,
    distAlongTrailToStartKm: trailRemKm,
    bearingDeg: computeBearingDeg(userLoc.lat, userLoc.lng, targetPoint.lat, targetPoint.lng),
    arrivedAtStart: false
  };
}

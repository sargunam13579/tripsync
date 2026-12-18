import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface GeoFix {
  lat: number;
  lng: number;
  speedKmh?: number;
  heading?: number | null;
}

export function calculateBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function formatCompassDirection(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return dirs[idx];
}

async function ensureNativePermission(): Promise<boolean> {
  const status = await Geolocation.checkPermissions();
  if (status.location === 'granted' || status.coarseLocation === 'granted') {
    return true;
  }
  const req = await Geolocation.requestPermissions();
  return req.location === 'granted' || req.coarseLocation === 'granted';
}

export async function getAccurateCurrentLocation(): Promise<GeoFix> {
  if (Capacitor.isNativePlatform()) {
    const granted = await ensureNativePermission();
    if (!granted) {
      throw new Error('Location permission denied. Please allow Location access in App Settings.');
    }
    try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0
      });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0,
        heading: pos.coords.heading != null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null
      };
    } catch {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 30000
      });
      return {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0,
        heading: pos.coords.heading != null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null
      };
    }
  }

  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation is not supported on this device.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0,
          heading: pos.coords.heading != null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null
        }),
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0,
              heading: pos.coords.heading != null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null
            }),
          (err) => reject(new Error(err.message || 'Unable to get GPS fix. Enable device GPS & permissions.')),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 }
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

export function watchAccurateLocation(onFix: (fix: GeoFix) => void): () => void {
  let cancelled = false;
  let nativeWatchId: string | null = null;
  let webWatchId: number | null = null;
  let prevLat: number | null = null;
  let prevLng: number | null = null;

  const emitFix = (coords: { latitude: number; longitude: number; speed: number | null; heading?: number | null }) => {
    let heading: number | null =
      coords.heading != null && Number.isFinite(coords.heading) && coords.heading >= 0 ? coords.heading : null;

    if (heading === null && prevLat !== null && prevLng !== null) {
      const movedApproxM = Math.hypot(coords.latitude - prevLat, coords.longitude - prevLng) * 111320;
      if (movedApproxM > 8) {
        heading = calculateBearing(prevLat, prevLng, coords.latitude, coords.longitude);
      }
    }
    prevLat = coords.latitude;
    prevLng = coords.longitude;

    onFix({
      lat: coords.latitude,
      lng: coords.longitude,
      speedKmh: coords.speed ? Math.round(coords.speed * 3.6) : 0,
      heading
    });
  };

  if (Capacitor.isNativePlatform()) {
    ensureNativePermission()
      .then((granted) => {
        if (!granted || cancelled) return;
        return Geolocation.watchPosition(
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
          (pos, err) => {
            if (cancelled || err || !pos) return;
            emitFix(pos.coords);
          }
        );
      })
      .then((id) => {
        if (typeof id === 'string') {
          if (cancelled) {
            Geolocation.clearWatch({ id }).catch(() => {});
          } else {
            nativeWatchId = id;
          }
        }
      })
      .catch(() => {});
  } else if ('geolocation' in navigator) {
    webWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled) return;
        emitFix(pos.coords);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  }

  return () => {
    cancelled = true;
    if (nativeWatchId) {
      Geolocation.clearWatch({ id: nativeWatchId }).catch(() => {});
    }
    if (webWatchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(webWatchId);
    }
  };
}

export function watchCompassHeading(onHeading: (deg: number) => void): () => void {
  const handler = (event: any) => {
    let compass: number | null = null;
    if (typeof event.webkitCompassHeading === 'number') {
      compass = event.webkitCompassHeading;
    } else if (typeof event.alpha === 'number') {
      compass = (360 - event.alpha) % 360;
    }
    if (compass !== null && Number.isFinite(compass)) {
      onHeading(Math.round(compass));
    }
  };

  window.addEventListener('deviceorientationabsolute', handler as EventListener, true);
  window.addEventListener('deviceorientation', handler as EventListener, true);
  return () => {
    window.removeEventListener('deviceorientationabsolute', handler as EventListener, true);
    window.removeEventListener('deviceorientation', handler as EventListener, true);
  };
}

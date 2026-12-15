import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface GeoFix {
  lat: number;
  lng: number;
  speedKmh?: number;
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
        speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0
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
        speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0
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
          speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0
        }),
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0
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

  if (Capacitor.isNativePlatform()) {
    ensureNativePermission()
      .then((granted) => {
        if (!granted || cancelled) return;
        return Geolocation.watchPosition(
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
          (pos, err) => {
            if (cancelled || err || !pos) return;
            onFix({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0
            });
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
        onFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0
        });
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

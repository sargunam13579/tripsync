import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

interface DeviceLocationPlugin {
  isLocationEnabled(): Promise<{ enabled: boolean }>;
  promptEnableLocation(): Promise<{ enabled: boolean }>;
  startCompass(): Promise<{ started: boolean; sensor?: string }>;
  stopCompass(): Promise<{ stopped: boolean }>;
  saveQrImage(options: { dataUrl: string; fileName: string }): Promise<{ saved: boolean; location?: string }>;
  addListener(
    eventName: 'compassHeading',
    listenerFunc: (data: { heading: number }) => void
  ): Promise<PluginListenerHandle>;
}

const DeviceLocation = registerPlugin<DeviceLocationPlugin>('DeviceLocation');

export async function saveQrImageToDevice(dataUrl: string, fileName: string): Promise<{ saved: boolean; location?: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { saved: false };
  }
  return DeviceLocation.saveQrImage({ dataUrl, fileName });
}

const LAST_GPS_FIX_KEY = 'tripsync_last_gps_fix';
const LAST_GPS_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface GeoFix {
  lat: number;
  lng: number;
  speedKmh?: number;
  heading?: number | null;
  accuracyM?: number | null;
  isCached?: boolean;
}

export function getLastKnownLocation(): GeoFix | null {
  try {
    const raw = localStorage.getItem(LAST_GPS_FIX_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      Math.abs(parsed.lat) <= 90 &&
      Math.abs(parsed.lng) <= 180 &&
      typeof parsed.ts === 'number' &&
      Date.now() - parsed.ts < LAST_GPS_MAX_AGE_MS
    ) {
      return {
        lat: parsed.lat,
        lng: parsed.lng,
        speedKmh: 0,
        heading: typeof parsed.heading === 'number' && Number.isFinite(parsed.heading) ? parsed.heading : null,
        accuracyM:
          typeof parsed.accuracyM === 'number' && Number.isFinite(parsed.accuracyM) && parsed.accuracyM > 0
            ? parsed.accuracyM
            : null,
        isCached: true
      };
    }
  } catch {}
  return null;
}

function saveLastKnownLocation(fix: GeoFix) {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return;
  try {
    localStorage.setItem(
      LAST_GPS_FIX_KEY,
      JSON.stringify({
        lat: fix.lat,
        lng: fix.lng,
        heading: fix.heading ?? null,
        accuracyM: fix.accuracyM ?? null,
        ts: Date.now()
      })
    );
  } catch {}
}

/**
 * Lightweight 2D GPS Kalman smoother + outlier spike rejector.
 * Eliminates building/multipath jitter while staying snappy during real walking/driving movement.
 */
class GpsSmoother {
  private lat: number | null = null;
  private lng: number | null = null;
  private varianceM2 = -1;
  private lastTs = 0;
  private rejectedStreak = 0;

  process(
    rawLat: number,
    rawLng: number,
    rawAccuracyM: number | null,
    speedMs: number | null
  ): { lat: number; lng: number; accuracyM: number | null } | null {
    const now = Date.now();
    const accM =
      rawAccuracyM != null && Number.isFinite(rawAccuracyM) && rawAccuracyM > 0
        ? Math.max(3, rawAccuracyM)
        : 18;

    if (this.lat === null || this.lng === null || this.varianceM2 < 0) {
      this.lat = rawLat;
      this.lng = rawLng;
      this.varianceM2 = accM * accM;
      this.lastTs = now;
      this.rejectedStreak = 0;
      return { lat: this.lat, lng: this.lng, accuracyM: rawAccuracyM != null ? Math.round(accM) : null };
    }

    const dtSec = Math.max(0.1, (now - this.lastTs) / 1000);
    const mPerDegLat = 111320;
    const mPerDegLng = 111320 * Math.max(0.1, Math.cos((this.lat * Math.PI) / 180));
    const movedM = Math.hypot((rawLat - this.lat) * mPerDegLat, (rawLng - this.lng) * mPerDegLng);

    // Reject obvious wild cell-tower/multipath spikes when we already have a decent fix
    const currentAccM = Math.sqrt(this.varianceM2);
    const isWildAccuracy = accM > 75 && currentAccM < 35 && this.rejectedStreak < 2;
    const isImpossibleJump = dtSec < 12 && movedM / dtSec > 120 && accM > 20 && this.rejectedStreak < 2;
    if (isWildAccuracy || isImpossibleJump) {
      this.rejectedStreak += 1;
      return null;
    }
    this.rejectedStreak = 0;

    // Stationary dead-band: ignore tiny < 2.5m drift when accuracy is noisy so dot stays rock-steady
    const isStationary = (speedMs == null || speedMs < 1.1) && movedM < 2.5 && accM > 8;
    if (isStationary) {
      this.lastTs = now;
      return { lat: this.lat, lng: this.lng, accuracyM: rawAccuracyM != null ? Math.round(accM) : null };
    }

    // Dynamic process noise Q scales smoothly with speed (m/s)
    const speedEst = speedMs != null && Number.isFinite(speedMs) && speedMs > 0.5 ? speedMs : movedM / dtSec;
    const qMetersPerSec = Math.min(28, Math.max(1.8, speedEst * 1.1));
    this.varianceM2 += qMetersPerSec * qMetersPerSec * dtSec;

    const kGain = this.varianceM2 / (this.varianceM2 + accM * accM);
    this.lat += kGain * (rawLat - this.lat);
    this.lng += kGain * (rawLng - this.lng);
    this.varianceM2 = (1 - kGain) * this.varianceM2;
    this.lastTs = now;

    return {
      lat: this.lat,
      lng: this.lng,
      accuracyM: rawAccuracyM != null ? Math.round(accM) : null
    };
  }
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

async function ensureDeviceLocationServicesEnabled(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    return true;
  }
  try {
    const svc = await DeviceLocation.isLocationEnabled();
    if (svc?.enabled) {
      return true;
    }
    const prompted = await DeviceLocation.promptEnableLocation();
    if (prompted?.enabled) {
      // Allow Android LocationManager / FusedLocationProvider a brief moment to settle
      await new Promise((r) => setTimeout(r, 350));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function checkDeviceLocationReady(): Promise<{
  enabled: boolean;
  permissionGranted: boolean;
  servicesEnabled: boolean;
}> {
  if (Capacitor.isNativePlatform()) {
    try {
      // Check Android system GPS state FIRST (Geolocation.checkPermissions rejects if GPS is OFF)
      const svc = await DeviceLocation.isLocationEnabled();
      if (!svc?.enabled) {
        return { enabled: false, permissionGranted: false, servicesEnabled: false };
      }
      const status = await Geolocation.checkPermissions();
      const permissionGranted =
        status.location === 'granted' || status.coarseLocation === 'granted';
      return {
        enabled: permissionGranted,
        permissionGranted,
        servicesEnabled: true
      };
    } catch {
      return { enabled: false, permissionGranted: false, servicesEnabled: false };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
    try {
      const res = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      const permissionGranted = res.state === 'granted';
      return { enabled: permissionGranted, permissionGranted, servicesEnabled: true };
    } catch {
      return { enabled: false, permissionGranted: false, servicesEnabled: true };
    }
  }

  return { enabled: false, permissionGranted: false, servicesEnabled: true };
}

export async function requestEnableDeviceLocation(): Promise<{
  enabled: boolean;
  fix?: GeoFix;
  error?: string;
}> {
  if (Capacitor.isNativePlatform()) {
    try {
      // 1. FIRST turn on Android system GPS/Location services
      const servicesOn = await ensureDeviceLocationServicesEnabled();
      if (!servicesOn) {
        return {
          enabled: false,
          error: 'Location is still turned off. Please turn on Location/GPS.'
        };
      }
      // 2. SECOND request app runtime permission (safe now that GPS is ON)
      const granted = await ensureNativePermission();
      if (!granted) {
        return {
          enabled: false,
          error: 'Location permission denied. Please allow Location access.'
        };
      }
      // 3. THIRD fetch live GPS fix (still return enabled:true if satellite lock takes extra time)
      try {
        const fix = await getAccurateCurrentLocation();
        return { enabled: true, fix };
      } catch {
        return { enabled: true };
      }
    } catch (err: any) {
      return {
        enabled: false,
        error: err?.message || 'Unable to enable Location/GPS.'
      };
    }
  }

  try {
    const fix = await getAccurateCurrentLocation();
    return { enabled: true, fix };
  } catch (err: any) {
    return {
      enabled: false,
      error: err?.message || 'Please allow Location access.'
    };
  }
}

export async function getAccurateCurrentLocation(): Promise<GeoFix> {
  if (Capacitor.isNativePlatform()) {
    const servicesOn = await ensureDeviceLocationServicesEnabled();
    if (!servicesOn) {
      throw new Error('Location is turned off. Please turn on Location/GPS.');
    }
    const granted = await ensureNativePermission();
    if (!granted) {
      throw new Error('Location permission denied. Please allow Location access in App Settings.');
    }
    const buildFix = (coords: GeolocationCoordinates | any): GeoFix => {
      const fix: GeoFix = {
        lat: coords.latitude,
        lng: coords.longitude,
        speedKmh: coords.speed ? Math.round(coords.speed * 3.6) : 0,
        heading: coords.heading != null && Number.isFinite(coords.heading) ? coords.heading : null,
        accuracyM:
          coords.accuracy != null && Number.isFinite(coords.accuracy) && coords.accuracy > 0
            ? Math.round(coords.accuracy)
            : null
      };
      saveLastKnownLocation(fix);
      return fix;
    };
    try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 2000
      });
      return buildFix(pos.coords);
    } catch {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 30000
      });
      return buildFix(pos.coords);
    }
  }

  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation is not supported on this device.'));
      return;
    }
    const resolveFix = (pos: GeolocationPosition) => {
      const fix: GeoFix = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        speedKmh: pos.coords.speed ? Math.round(pos.coords.speed * 3.6) : 0,
        heading: pos.coords.heading != null && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
        accuracyM:
          pos.coords.accuracy != null && Number.isFinite(pos.coords.accuracy) && pos.coords.accuracy > 0
            ? Math.round(pos.coords.accuracy)
            : null
      };
      saveLastKnownLocation(fix);
      resolve(fix);
    };
    navigator.geolocation.getCurrentPosition(
      resolveFix,
      () => {
        navigator.geolocation.getCurrentPosition(
          resolveFix,
          (err) => reject(new Error(err.message || 'Unable to get GPS fix. Enable device GPS & permissions.')),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 }
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 }
    );
  });
}

export function watchAccurateLocation(onFix: (fix: GeoFix) => void): () => void {
  let cancelled = false;
  let nativeWatchId: string | null = null;
  let webWatchId: number | null = null;
  let prevLat: number | null = null;
  let prevLng: number | null = null;
  const smoother = new GpsSmoother();

  // Instant 0ms first fix from last known location while satellite lock warms up
  const cached = getLastKnownLocation();
  if (cached) {
    onFix(cached);
  }

  const emitFix = (coords: {
    latitude: number;
    longitude: number;
    speed: number | null;
    heading?: number | null;
    accuracy?: number | null;
  }) => {
    const rawAcc =
      coords.accuracy != null && Number.isFinite(coords.accuracy) && coords.accuracy > 0
        ? coords.accuracy
        : null;
    const filtered = smoother.process(coords.latitude, coords.longitude, rawAcc, coords.speed);
    if (!filtered) return;

    let heading: number | null =
      coords.heading != null && Number.isFinite(coords.heading) && coords.heading >= 0 ? coords.heading : null;

    if (heading === null && prevLat !== null && prevLng !== null) {
      const movedApproxM = Math.hypot(filtered.lat - prevLat, filtered.lng - prevLng) * 111320;
      if (movedApproxM > 6) {
        heading = calculateBearing(prevLat, prevLng, filtered.lat, filtered.lng);
      }
    }
    prevLat = filtered.lat;
    prevLng = filtered.lng;

    const fix: GeoFix = {
      lat: filtered.lat,
      lng: filtered.lng,
      speedKmh: coords.speed && coords.speed > 0.4 ? Math.round(coords.speed * 3.6) : 0,
      heading,
      accuracyM: filtered.accuracyM,
      isCached: false
    };
    saveLastKnownLocation(fix);
    onFix(fix);
  };

  if (Capacitor.isNativePlatform()) {
    ensureNativePermission()
      .then((granted) => {
        if (!granted || cancelled) return;
        return Geolocation.watchPosition(
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 1000 },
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
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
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
  let cancelled = false;
  let webFallbackAttached = false;
  let nativeListenerHandle: PluginListenerHandle | null = null;
  let nativeStarted = false;

  let hasAbsoluteSensor = false;
  let smoothSin: number | null = null;
  let smoothCos: number | null = null;
  let lastEmitTs = 0;
  let lastEmittedDeg: number | null = null;

  const degToRad = Math.PI / 180;
  const radToDeg = 180 / Math.PI;

  const computeHeadingFromEvent = (event: any): number | null => {
    // iOS Safari native compass heading (0 = North, clockwise)
    if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
      return ((event.webkitCompassHeading % 360) + 360) % 360;
    }

    if (typeof event.alpha !== 'number' || !Number.isFinite(event.alpha)) {
      return null;
    }

    const screenAngle =
      typeof screen !== 'undefined' && screen.orientation && Number.isFinite(screen.orientation.angle)
        ? screen.orientation.angle
        : 0;

    let heading: number;
    if (
      typeof event.beta === 'number' &&
      Number.isFinite(event.beta) &&
      typeof event.gamma === 'number' &&
      Number.isFinite(event.gamma)
    ) {
      // Continuous gimbal-lock-free tilt-compensated heading from +Y_dev blended with -Z_dev when upright
      const z = event.alpha * degToRad;
      const x = event.beta * degToRad;
      const y = event.gamma * degToRad;

      const cX = Math.cos(x);
      const cY = Math.cos(y);
      const cZ = Math.cos(z);
      const sX = Math.sin(x);
      const sY = Math.sin(y);
      const sZ = Math.sin(z);

      const yEast = -sZ * cX;
      const yNorth = cZ * cX;
      const yUp = sX;
      const negZEast = -cZ * sY - sZ * sX * cY;
      const negZNorth = -sZ * sY + cZ * sX * cY;
      const wZ = Math.max(0, yUp);
      const east = yEast + wZ * negZEast;
      const north = yNorth + wZ * negZNorth;

      if (east * east + north * north < 1e-6) {
        heading = (360 - event.alpha + screenAngle) % 360;
      } else {
        heading = (Math.atan2(east, north) * radToDeg + screenAngle) % 360;
      }
    } else {
      heading = (360 - event.alpha + screenAngle) % 360;
    }

    return ((heading % 360) + 360) % 360;
  };

  const emitHeading = (rawDeg: number) => {
    const rad = rawDeg * degToRad;
    if (smoothSin === null || smoothCos === null) {
      smoothSin = Math.sin(rad);
      smoothCos = Math.cos(rad);
    } else {
      smoothSin = smoothSin * 0.68 + Math.sin(rad) * 0.32;
      smoothCos = smoothCos * 0.68 + Math.cos(rad) * 0.32;
    }

    const filteredDeg = ((Math.atan2(smoothSin, smoothCos) * radToDeg) % 360 + 360) % 360;
    const rounded = Math.round(filteredDeg * 10) / 10;
    const now = Date.now();

    if (lastEmittedDeg === null) {
      lastEmittedDeg = rounded;
      lastEmitTs = now;
      onHeading(rounded);
      return;
    }

    if (now - lastEmitTs < 35) return;

    const rawDiff = Math.abs(rounded - lastEmittedDeg);
    const shortestDiff = rawDiff > 180 ? 360 - rawDiff : rawDiff;
    if (shortestDiff < 0.5) return;

    lastEmittedDeg = rounded;
    lastEmitTs = now;
    onHeading(rounded);
  };

  const onAbsolute = (event: any) => {
    hasAbsoluteSensor = true;
    const h = computeHeadingFromEvent(event);
    if (h !== null && Number.isFinite(h)) {
      emitHeading(h);
    }
  };

  const onStandard = (event: any) => {
    // Ignore non-absolute/relative gyroscope events to prevent competing jumps
    if (hasAbsoluteSensor) return;
    if (typeof event.webkitCompassHeading !== 'number' && event.absolute !== true) return;
    const h = computeHeadingFromEvent(event);
    if (h !== null && Number.isFinite(h)) {
      emitHeading(h);
    }
  };

  const attachWebFallback = () => {
    if (cancelled || webFallbackAttached) return;
    webFallbackAttached = true;
    window.addEventListener('deviceorientationabsolute', onAbsolute as EventListener, true);
    window.addEventListener('deviceorientation', onStandard as EventListener, true);
  };

  const detachWebFallback = () => {
    if (!webFallbackAttached) return;
    webFallbackAttached = false;
    window.removeEventListener('deviceorientationabsolute', onAbsolute as EventListener, true);
    window.removeEventListener('deviceorientation', onStandard as EventListener, true);
  };

  if (Capacitor.isNativePlatform()) {
    DeviceLocation.addListener('compassHeading', (data) => {
      if (cancelled) return;
      if (typeof data?.heading === 'number' && Number.isFinite(data.heading)) {
        onHeading(((data.heading % 360) + 360) % 360);
      }
    })
      .then((handle) => {
        if (cancelled) {
          handle.remove().catch(() => {});
          return null;
        }
        nativeListenerHandle = handle;
        return DeviceLocation.startCompass();
      })
      .then((res) => {
        if (cancelled) {
          if (res?.started) {
            DeviceLocation.stopCompass().catch(() => {});
          }
          return;
        }
        if (res?.started) {
          nativeStarted = true;
        } else {
          attachWebFallback();
        }
      })
      .catch(() => {
        attachWebFallback();
      });

    return () => {
      cancelled = true;
      detachWebFallback();
      if (nativeListenerHandle) {
        nativeListenerHandle.remove().catch(() => {});
        nativeListenerHandle = null;
      }
      if (nativeStarted) {
        DeviceLocation.stopCompass().catch(() => {});
        nativeStarted = false;
      }
    };
  }

  attachWebFallback();
  return () => {
    cancelled = true;
    detachWebFallback();
  };
}

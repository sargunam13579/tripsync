import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import { MeetingPoint, TripMember } from '../types';
import { DirectionsRouteOption, RoutePoint } from './DirectionsPanel';
import { RichPlace } from './PlaceDetailSheet';
import { UserPlacePin } from '../utils/placeHelpers';
import { getFallbackRasterStyle, getVectorMapStyle } from '../utils/vectorStyles';

export interface GeoBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function computeGeoBounds(coords: [number, number][]): GeoBounds | null {
  if (!coords || coords.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of coords) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  if (!Number.isFinite(minLat)) return null;
  return { minLat, maxLat, minLng, maxLng };
}

export interface VectorTransitStop {
  id: string;
  name: string;
  transitType: 'bus' | 'metro' | 'rail';
  lines: string;
  lat: number;
  lng: number;
  distanceKm: number;
}

interface VectorMapCanvasProps {
  mapLayer: 'standard' | 'satellite';
  isVisible: boolean;
  inspectDisabled: boolean;
  userLocation?: { lat: number; lng: number } | null;
  userAvatar?: string;
  effectiveHeading: number | null;
  isHeadingUpActive: boolean;
  isNavigating: boolean;
  isDirectionsMode: boolean;
  resetNorthSeq: number;
  recenterTarget?: { lat: number; lng: number; seq: number } | null;
  searchedLocation?: { lat: number; lng: number; name?: string } | null;
  routeBounds: GeoBounds | null;
  routeKey: string;
  overviewSeq: number;
  allRoutes: DirectionsRouteOption[];
  selectedRouteIdx: number;
  showTrafficLayer: boolean;
  routeOrigin: RoutePoint | null;
  routeStops: RoutePoint[];
  hasActiveTrip: boolean;
  groupMembers: TripMember[];
  meetingPointSuggestion?: MeetingPoint | null;
  signalMarkers: RichPlace[];
  transitStops: VectorTransitStop[];
  displayedPlaces: RichPlace[];
  userPins: UserPlacePin[];
  droppedPin?: { lat: number; lng: number } | null;
  onCenterChange: (center: { lat: number; lng: number; zoom: number }) => void;
  onUserInteract: () => void;
  onUserDrag: () => void;
  onBearingChange: (bearing: number) => void;
  onInspectPoint: (lat: number, lng: number, hintName?: string) => void;
  onSelectPlaceDetail: (p: RichPlace) => void;
  onSelectRouteIdx: (idx: number) => void;
}

const ALT_SOURCE = 'tripsync-alt-routes';
const ALT_LINE_LAYER = 'tripsync-alt-routes-line';
const ALT_HIT_LAYER = 'tripsync-alt-routes-hit';
const CASING_SOURCE = 'tripsync-active-casing';
const CASING_LAYER = 'tripsync-active-casing-layer';
const SEG_SOURCE = 'tripsync-active-segments';
const SEG_LAYER = 'tripsync-active-segments-layer';

function sanitizeLabel(text: string): string {
  return text.replace(/[<>&"']/g, '').slice(0, 14);
}

function makeUserMarkerEl(avatar: string | undefined, headingDeg: number | null): HTMLDivElement {
  const el = document.createElement('div');
  el.style.position = 'relative';
  el.style.width = '44px';
  el.style.height = '44px';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.pointerEvents = 'auto';
  el.style.cursor = 'pointer';

  const cone = document.createElement('div');
  cone.dataset.role = 'cone';
  cone.style.position = 'absolute';
  cone.style.inset = '-14px';
  cone.style.pointerEvents = 'none';
  cone.style.display = headingDeg != null && Number.isFinite(headingDeg) ? 'flex' : 'none';
  cone.style.justifyContent = 'center';
  if (headingDeg != null && Number.isFinite(headingDeg)) {
    cone.style.transform = `rotate(${Math.round(headingDeg)}deg)`;
  }
  cone.innerHTML = `<div style="width:0;height:0;border-left:15px solid transparent;border-right:15px solid transparent;border-top:26px solid rgba(59,130,246,0.52);filter:drop-shadow(0 0 6px rgba(59,130,246,0.5));"></div>`;
  el.appendChild(cone);

  const ring = document.createElement('div');
  ring.style.width = '34px';
  ring.style.height = '34px';
  ring.style.borderRadius = '9999px';
  ring.style.background = '#2563eb';
  ring.style.border = '3px solid #ffffff';
  ring.style.boxShadow = '0 4px 14px rgba(37,99,235,0.65)';
  ring.style.overflow = 'hidden';
  ring.style.display = 'flex';
  ring.style.alignItems = 'center';
  ring.style.justifyContent = 'center';
  ring.style.position = 'relative';
  ring.style.zIndex = '2';

  if (avatar) {
    ring.innerHTML = `<img src="${avatar}" alt="You" style="width:100%;height:100%;object-fit:cover;" />`;
  } else {
    ring.innerHTML = `<div style="width:12px;height:12px;border-radius:9999px;background:#ffffff;"></div>`;
  }
  el.appendChild(ring);
  return el;
}

function makeCircleBadgeEl(bg: string, size: number, content: string, border = '2.5px solid #ffffff'): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.borderRadius = '9999px';
  el.style.background = bg;
  el.style.border = border;
  el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.45)';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.color = '#ffffff';
  el.style.fontWeight = '900';
  el.style.fontSize = '13px';
  el.style.cursor = 'pointer';
  el.innerHTML = content;
  return el;
}

function makeMemberMarkerEl(m: TripMember): HTMLDivElement {
  const el = document.createElement('div');
  const borderColor = m.is_online ? '#10b981' : '#ef4444';
  el.style.position = 'relative';
  el.style.width = '40px';
  el.style.height = '40px';
  el.style.borderRadius = '9999px';
  el.style.border = `3px solid ${borderColor}`;
  el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.5)';
  el.style.overflow = 'hidden';
  el.style.background = '#1e293b';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.cursor = 'pointer';
  el.title = `${m.name} (${m.speed ?? 0} km/h • ${m.battery_level ?? 95}%)`;
  el.innerHTML = m.avatar
    ? `<img src="${m.avatar}" alt="${sanitizeLabel(m.name)}" style="width:100%;height:100%;object-fit:cover;" />`
    : `<span style="color:white;font-weight:800;font-size:13px;">${sanitizeLabel((m.name || 'M')[0].toUpperCase())}</span>`;
  return el;
}

function makePlaceEmojiEl(category: string): HTMLDivElement {
  const mapEmoji: Record<string, { bg: string; icon: string }> = {
    food: { bg: '#f97316', icon: '🍔' },
    fuel: { bg: '#3b82f6', icon: '⛽' },
    hospital: { bg: '#ef4444', icon: '🏥' },
    stay: { bg: '#8b5cf6', icon: '🏨' },
    atm: { bg: '#10b981', icon: '🏧' },
    sights: { bg: '#ec4899', icon: '📸' },
    signals: { bg: '#f59e0b', icon: '🚦' }
  };
  const cfg = mapEmoji[category] || { bg: '#6366f1', icon: '📍' };
  return makeCircleBadgeEl(cfg.bg, category === 'signals' ? 24 : 30, `<span style="font-size:${category === 'signals' ? 12 : 14}px;">${cfg.icon}</span>`, '2px solid #ffffff');
}

function makeSavedPinEl(label?: string): HTMLDivElement {
  const safe = label ? sanitizeLabel(label) : '';
  if (safe) {
    const el = document.createElement('div');
    el.style.display = 'flex';
    el.style.alignItems = 'center';
    el.style.gap = '4px';
    el.style.background = '#0f172a';
    el.style.color = '#fde68a';
    el.style.border = '2px solid #f59e0b';
    el.style.borderRadius = '9999px';
    el.style.padding = '3px 8px';
    el.style.fontSize = '11px';
    el.style.fontWeight = '800';
    el.style.whiteSpace = 'nowrap';
    el.style.boxShadow = '0 4px 12px rgba(0,0,0,0.55)';
    el.style.cursor = 'pointer';
    el.innerHTML = `<span>🏷️</span><span>${safe}</span>`;
    return el;
  }
  return makeCircleBadgeEl('#f59e0b', 28, '<span style="font-size:13px;">🔖</span>', '2px solid #ffffff');
}

function makeDroppedPinEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = '30px';
  el.style.height = '30px';
  el.style.background = '#f43f5e';
  el.style.borderRadius = '50% 50% 50% 0';
  el.style.transform = 'rotate(-45deg)';
  el.style.border = '3px solid #ffffff';
  el.style.boxShadow = '0 6px 14px rgba(244,63,94,0.55)';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.cursor = 'pointer';
  el.innerHTML = '<div style="width:10px;height:10px;border-radius:9999px;background:#ffffff;"></div>';
  return el;
}

function syncKeyedMarkers<T>(
  map: maplibregl.Map,
  store: Map<string, maplibregl.Marker>,
  items: T[],
  getKey: (item: T) => string,
  getLngLat: (item: T) => [number, number],
  createEl: (item: T) => HTMLElement,
  onClick?: (item: T) => void,
  anchor: maplibregl.PositionAnchor = 'center'
) {
  const activeKeys = new Set<string>();
  for (const item of items) {
    const key = getKey(item);
    activeKeys.add(key);
    const [lng, lat] = getLngLat(item);
    const existing = store.get(key);
    if (existing) {
      existing.setLngLat([lng, lat]);
    } else {
      const el = createEl(item);
      if (onClick) {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onClick(item);
        });
      }
      const marker = new maplibregl.Marker({ element: el, anchor }).setLngLat([lng, lat]).addTo(map);
      store.set(key, marker);
    }
  }
  for (const [k, marker] of store.entries()) {
    if (!activeKeys.has(k)) {
      marker.remove();
      store.delete(k);
    }
  }
}

export const VectorMapCanvas: React.FC<VectorMapCanvasProps> = ({
  mapLayer,
  isVisible,
  inspectDisabled,
  userLocation,
  userAvatar,
  effectiveHeading,
  isHeadingUpActive,
  isNavigating,
  isDirectionsMode,
  resetNorthSeq,
  recenterTarget,
  searchedLocation,
  routeBounds,
  routeKey,
  overviewSeq,
  allRoutes,
  selectedRouteIdx,
  showTrafficLayer,
  routeOrigin,
  routeStops,
  hasActiveTrip,
  groupMembers,
  meetingPointSuggestion,
  signalMarkers,
  transitStops,
  displayedPlaces,
  userPins,
  droppedPin,
  onCenterChange,
  onUserInteract,
  onUserDrag,
  onBearingChange,
  onInspectPoint,
  onSelectPlaceDetail,
  onSelectRouteIdx
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const currentStyleModeRef = useRef<'standard' | 'satellite'>(mapLayer);
  const isStyleReadyRef = useRef(false);

  const hasCenteredInitialRef = useRef(false);
  const lastSearchKeyRef = useRef('');
  const lastRecenterSeqRef = useRef(0);
  const lastResetNorthSeqRef = useRef(0);
  const lastFittedKeyRef = useRef('');
  const lastOverviewSeqRef = useRef(overviewSeq);

  // Latest-props refs for event callbacks without re-binding listeners
  const inspectDisabledRef = useRef(inspectDisabled);
  inspectDisabledRef.current = inspectDisabled;
  const callbacksRef = useRef({
    onCenterChange,
    onUserInteract,
    onUserDrag,
    onBearingChange,
    onInspectPoint,
    onSelectRouteIdx
  });
  callbacksRef.current = {
    onCenterChange,
    onUserInteract,
    onUserDrag,
    onBearingChange,
    onInspectPoint,
    onSelectRouteIdx
  };
  const routeDataRef = useRef({ allRoutes, selectedRouteIdx, showTrafficLayer });
  routeDataRef.current = { allRoutes, selectedRouteIdx, showTrafficLayer };

  // Marker refs
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const userMarkerAvatarRef = useRef<string | undefined>(userAvatar);
  const searchMarkerRef = useRef<maplibregl.Marker | null>(null);
  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const droppedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const meetingMarkerRef = useRef<maplibregl.Marker | null>(null);
  const memberMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const stopMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const savedPinMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const placeMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const signalMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const transitMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());

  const syncRoutesToMap = (map: maplibregl.Map) => {
    if (!map.isStyleLoaded()) return;
    const { allRoutes: rts, selectedRouteIdx: selIdx, showTrafficLayer: showTraffic } = routeDataRef.current;
    const activeRt = rts[selIdx] || rts[0] || null;

    const altFeatures = rts
      .map((rt, idx) => ({ rt, idx }))
      .filter(({ rt, idx }) => idx !== selIdx && rt.coords.length >= 2)
      .map(({ rt, idx }) => ({
        type: 'Feature' as const,
        properties: { routeIdx: idx },
        geometry: {
          type: 'LineString' as const,
          coordinates: rt.coords.map(([lat, lng]) => [lng, lat])
        }
      }));

    const altGeoJson = { type: 'FeatureCollection' as const, features: altFeatures };

    const casingGeoJson = {
      type: 'FeatureCollection' as const,
      features:
        activeRt && activeRt.coords.length >= 2
          ? [
              {
                type: 'Feature' as const,
                properties: {},
                geometry: {
                  type: 'LineString' as const,
                  coordinates: activeRt.coords.map(([lat, lng]) => [lng, lat])
                }
              }
            ]
          : []
    };

    const segFeatures =
      activeRt && activeRt.coords.length >= 2
        ? showTraffic && activeRt.speedSegments?.length
          ? activeRt.speedSegments
              .filter((s) => s.positions.length >= 2)
              .map((s) => ({
                type: 'Feature' as const,
                properties: { color: s.color },
                geometry: {
                  type: 'LineString' as const,
                  coordinates: s.positions.map(([lat, lng]) => [lng, lat])
                }
              }))
          : [
              {
                type: 'Feature' as const,
                properties: { color: '#2563eb' },
                geometry: {
                  type: 'LineString' as const,
                  coordinates: activeRt.coords.map(([lat, lng]) => [lng, lat])
                }
              }
            ]
        : [];

    const segGeoJson = { type: 'FeatureCollection' as const, features: segFeatures };

    const upsertSource = (id: string, data: any) => {
      const existing = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
      if (existing) existing.setData(data);
      else map.addSource(id, { type: 'geojson', data });
    };

    upsertSource(ALT_SOURCE, altGeoJson);
    upsertSource(CASING_SOURCE, casingGeoJson);
    upsertSource(SEG_SOURCE, segGeoJson);

    if (!map.getLayer(ALT_LINE_LAYER)) {
      map.addLayer({
        id: ALT_LINE_LAYER,
        type: 'line',
        source: ALT_SOURCE,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#64748b',
          'line-width': 6,
          'line-opacity': 0.78,
          'line-dasharray': [2, 2]
        }
      });
    }

    if (!map.getLayer(ALT_HIT_LAYER)) {
      map.addLayer({
        id: ALT_HIT_LAYER,
        type: 'line',
        source: ALT_SOURCE,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#000000', 'line-width': 20, 'line-opacity': 0 }
      });
    }

    if (!map.getLayer(CASING_LAYER)) {
      map.addLayer({
        id: CASING_LAYER,
        type: 'line',
        source: CASING_SOURCE,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#1e3a8a', 'line-width': 10, 'line-opacity': 0.82 }
      });
    }

    if (!map.getLayer(SEG_LAYER)) {
      map.addLayer({
        id: SEG_LAYER,
        type: 'line',
        source: SEG_SOURCE,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 6,
          'line-opacity': 0.96
        }
      });
    }
  };

  // Initialize MapLibre GL map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = searchedLocation
      ? [searchedLocation.lng, searchedLocation.lat]
      : userLocation
        ? [userLocation.lng, userLocation.lat]
        : [78.9629, 20.5937];
    const initialZoom = searchedLocation ? 15 : userLocation ? 16 : 5;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getFallbackRasterStyle(mapLayer),
      center: initialCenter,
      zoom: initialZoom,
      minZoom: 3,
      maxZoom: 20,
      attributionControl: false,
      dragRotate: true,
      touchPitch: true,
      pitchWithRotate: true
    });
    mapRef.current = map;

    map.on('style.load', () => {
      isStyleReadyRef.current = true;
      syncRoutesToMap(map);
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      callbacksRef.current.onCenterChange({ lat: c.lat, lng: c.lng, zoom: map.getZoom() });
      const b = ((map.getBearing() % 360) + 360) % 360;
      callbacksRef.current.onBearingChange(b);
    });

    map.on('rotate', () => {
      const b = ((map.getBearing() % 360) + 360) % 360;
      callbacksRef.current.onBearingChange(b);
    });

    map.on('dragstart', () => {
      hasCenteredInitialRef.current = true;
      callbacksRef.current.onUserInteract();
      callbacksRef.current.onUserDrag();
    });

    map.on('zoomstart', () => {
      hasCenteredInitialRef.current = true;
      callbacksRef.current.onUserInteract();
    });

    map.on('click', (e) => {
      // Allow tapping an alternate route polyline even in Directions preview
      if (map.getLayer(ALT_HIT_LAYER)) {
        const hit = map.queryRenderedFeatures(e.point, { layers: [ALT_HIT_LAYER] });
        const idx = hit[0]?.properties?.routeIdx;
        if (typeof idx === 'number') {
          callbacksRef.current.onSelectRouteIdx(idx);
          return;
        }
      }

      if (inspectDisabledRef.current) return;

      // Read real rendered vector POI/place name if tapped directly on a label/icon
      let hintName: string | undefined;
      try {
        const feats = map.queryRenderedFeatures(e.point);
        for (const f of feats) {
          const props = (f.properties || {}) as Record<string, any>;
          const candidate = props['name:en'] || props['name:latin'] || props.name;
          if (typeof candidate === 'string' && candidate.trim().length > 1) {
            hintName = candidate.trim();
            break;
          }
        }
      } catch {}

      callbacksRef.current.onInspectPoint(e.lngLat.lat, e.lngLat.lng, hintName);
    });

    map.on('contextmenu', (e) => {
      if (inspectDisabledRef.current) return;
      callbacksRef.current.onInspectPoint(e.lngLat.lat, e.lngLat.lng);
    });

    // Upgrade immediately to full GPU OpenFreeMap Liberty Vector Style (or Hybrid Satellite)
    let cancelled = false;
    getVectorMapStyle(mapLayer).then((styleSpec) => {
      if (cancelled || !mapRef.current) return;
      if (styleSpec.sources && 'osm-raster' in styleSpec.sources && mapLayer === 'standard') return;
      if (styleSpec.sources && 'esri-satellite' in styleSpec.sources && Object.keys(styleSpec.sources).length === 1 && mapLayer === 'satellite') return;
      isStyleReadyRef.current = false;
      currentStyleModeRef.current = mapLayer;
      map.setStyle(styleSpec);
    });

    return () => {
      cancelled = true;
      userMarkerRef.current?.remove();
      searchMarkerRef.current?.remove();
      originMarkerRef.current?.remove();
      droppedMarkerRef.current?.remove();
      meetingMarkerRef.current?.remove();
      memberMarkersRef.current.forEach((m) => m.remove());
      memberMarkersRef.current.clear();
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current.clear();
      savedPinMarkersRef.current.forEach((m) => m.remove());
      savedPinMarkersRef.current.clear();
      placeMarkersRef.current.forEach((m) => m.remove());
      placeMarkersRef.current.clear();
      signalMarkersRef.current.forEach((m) => m.remove());
      signalMarkersRef.current.clear();
      transitMarkersRef.current.forEach((m) => m.remove());
      transitMarkersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch between Vector Liberty and Hybrid Satellite styles cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || currentStyleModeRef.current === mapLayer) return;
    let cancelled = false;
    currentStyleModeRef.current = mapLayer;
    getVectorMapStyle(mapLayer).then((styleSpec) => {
      if (cancelled || !mapRef.current) return;
      isStyleReadyRef.current = false;
      map.setStyle(styleSpec);
    });
    return () => {
      cancelled = true;
    };
  }, [mapLayer]);

  // Resize cleanly when returning from another tab
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isVisible) return;
    map.resize();
    const t = setTimeout(() => map.resize(), 120);
    return () => clearTimeout(t);
  }, [isVisible]);

  // Update GeoJSON route layers whenever routes/selection/traffic toggle changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isStyleReadyRef.current) return;
    syncRoutesToMap(map);
  }, [allRoutes, selectedRouteIdx, showTrafficLayer]);

  // Explicit Reset North-Up + flat pitch
  useEffect(() => {
    const map = mapRef.current;
    if (!map || resetNorthSeq === lastResetNorthSeqRef.current) return;
    lastResetNorthSeqRef.current = resetNorthSeq;
    map.easeTo({ bearing: 0, pitch: 0, duration: 400 });
  }, [resetNorthSeq]);

  // Heading-Up smooth native GPU rotation + 3D tilt (NEVER modifies user zoom!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isHeadingUpActive) return;
    const opts: maplibregl.EaseToOptions = {
      pitch: isNavigating ? 52 : 42,
      duration: 280
    };
    if (effectiveHeading != null && Number.isFinite(effectiveHeading)) {
      opts.bearing = effectiveHeading;
    }
    if (userLocation) {
      opts.center = [userLocation.lng, userLocation.lat];
    }
    map.easeTo(opts);
  }, [isHeadingUpActive, isNavigating, effectiveHeading, userLocation?.lat, userLocation?.lng]);

  // Flatten pitch when returning to North-Up mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || isHeadingUpActive) return;
    if (Math.abs(map.getPitch()) > 1 || Math.abs(map.getBearing()) > 1) {
      map.easeTo({ bearing: 0, pitch: 0, duration: 350 });
    }
  }, [isHeadingUpActive]);

  // Camera: explicit recenter, searched place, or initial GPS fix (zero hijack after manual pan/zoom)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (recenterTarget && recenterTarget.seq !== lastRecenterSeqRef.current) {
      lastRecenterSeqRef.current = recenterTarget.seq;
      hasCenteredInitialRef.current = true;
      map.flyTo({
        center: [recenterTarget.lng, recenterTarget.lat],
        zoom: Math.max(map.getZoom(), 16),
        duration: 650
      });
      return;
    }

    if (searchedLocation) {
      const key = `${searchedLocation.lat},${searchedLocation.lng},${searchedLocation.name || ''}`;
      if (key !== lastSearchKeyRef.current) {
        lastSearchKeyRef.current = key;
        hasCenteredInitialRef.current = true;
        map.flyTo({
          center: [searchedLocation.lng, searchedLocation.lat],
          zoom: 15.5,
          duration: 650
        });
      }
      return;
    }

    if (userLocation && !hasCenteredInitialRef.current) {
      hasCenteredInitialRef.current = true;
      map.flyTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: 16,
        duration: 750
      });
    }
  }, [
    userLocation?.lat,
    userLocation?.lng,
    searchedLocation?.lat,
    searchedLocation?.lng,
    searchedLocation?.name,
    recenterTarget?.seq,
    recenterTarget?.lat,
    recenterTarget?.lng
  ]);

  // Fit route bounds ONCE per routeKey (or explicit overview click), never on GPS jitter
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const overviewRequested = overviewSeq !== lastOverviewSeqRef.current;
    lastOverviewSeqRef.current = overviewSeq;

    if (isNavigating && !overviewRequested) return;

    if (routeBounds && routeKey && (routeKey !== lastFittedKeyRef.current || overviewRequested)) {
      lastFittedKeyRef.current = routeKey;
      map.fitBounds(
        [
          [routeBounds.minLng, routeBounds.minLat],
          [routeBounds.maxLng, routeBounds.maxLat]
        ],
        {
          padding: isDirectionsMode
            ? { top: 135, bottom: 230, left: 40, right: 40 }
            : { top: 60, bottom: 110, left: 50, right: 50 },
          maxZoom: 15.5,
          duration: 600
        }
      );
    }

    if (!routeKey) {
      lastFittedKeyRef.current = '';
    }
  }, [routeBounds, routeKey, isDirectionsMode, isNavigating, overviewSeq]);

  // Sync Current User Marker + live rotating directional beam
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!userLocation) {
      userMarkerRef.current?.remove();
      userMarkerRef.current = null;
      return;
    }
    if (userMarkerRef.current && userMarkerAvatarRef.current !== userAvatar) {
      userMarkerRef.current.remove();
      userMarkerRef.current = null;
    }
    userMarkerAvatarRef.current = userAvatar;

    if (!userMarkerRef.current) {
      const el = makeUserMarkerEl(userAvatar, effectiveHeading);
      userMarkerRef.current = new maplibregl.Marker({
        element: el,
        anchor: 'center',
        rotationAlignment: 'map'
      })
        .setLngLat([userLocation.lng, userLocation.lat])
        .addTo(map);
    } else {
      userMarkerRef.current.setLngLat([userLocation.lng, userLocation.lat]);
      const cone = userMarkerRef.current.getElement().querySelector('[data-role="cone"]') as HTMLDivElement | null;
      if (cone) {
        if (effectiveHeading != null && Number.isFinite(effectiveHeading)) {
          cone.style.display = 'flex';
          cone.style.transform = `rotate(${Math.round(effectiveHeading)}deg)`;
        } else {
          cone.style.display = 'none';
        }
      }
    }
  }, [userLocation?.lat, userLocation?.lng, userAvatar, effectiveHeading]);

  // Sync Searched Location Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!searchedLocation) {
      searchMarkerRef.current?.remove();
      searchMarkerRef.current = null;
      return;
    }
    if (!searchMarkerRef.current) {
      const el = makeCircleBadgeEl('#ef4444', 34, '<span style="font-size:16px;">🎯</span>', '3px solid #ffffff');
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        callbacksRef.current.onInspectPoint(
          searchedLocation.lat,
          searchedLocation.lng,
          searchedLocation.name?.split(',')[0]
        );
      });
      searchMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([searchedLocation.lng, searchedLocation.lat])
        .addTo(map);
    } else {
      searchMarkerRef.current.setLngLat([searchedLocation.lng, searchedLocation.lat]);
    }
  }, [searchedLocation?.lat, searchedLocation?.lng, searchedLocation?.name]);

  // Sync Custom Route Origin Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!routeOrigin) {
      originMarkerRef.current?.remove();
      originMarkerRef.current = null;
      return;
    }
    if (!originMarkerRef.current) {
      const el = makeCircleBadgeEl('#0f172a', 20, '', '4px solid #38bdf8');
      originMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([routeOrigin.lng, routeOrigin.lat])
        .addTo(map);
    } else {
      originMarkerRef.current.setLngLat([routeOrigin.lng, routeOrigin.lat]);
    }
  }, [routeOrigin?.lat, routeOrigin?.lng]);

  // Sync Dropped Inspection Pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!droppedPin) {
      droppedMarkerRef.current?.remove();
      droppedMarkerRef.current = null;
      return;
    }
    if (!droppedMarkerRef.current) {
      const el = makeDroppedPinEl();
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        callbacksRef.current.onInspectPoint(droppedPin.lat, droppedPin.lng);
      });
      droppedMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([droppedPin.lng, droppedPin.lat])
        .addTo(map);
    } else {
      droppedMarkerRef.current.setLngLat([droppedPin.lng, droppedPin.lat]);
    }
  }, [droppedPin?.lat, droppedPin?.lng]);

  // Sync Suggested Meeting Point Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!hasActiveTrip || !meetingPointSuggestion) {
      meetingMarkerRef.current?.remove();
      meetingMarkerRef.current = null;
      return;
    }
    if (!meetingMarkerRef.current) {
      const el = makeCircleBadgeEl('#10b981', 40, '<span style="font-size:18px;">🤝</span>', '3px solid #ffffff');
      meetingMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([meetingPointSuggestion.lng, meetingPointSuggestion.lat])
        .addTo(map);
    } else {
      meetingMarkerRef.current.setLngLat([meetingPointSuggestion.lng, meetingPointSuggestion.lat]);
    }
  }, [hasActiveTrip, meetingPointSuggestion?.lat, meetingPointSuggestion?.lng]);

  // Sync Live Group Members Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const valid = hasActiveTrip ? groupMembers.filter((m) => m.lat != null && m.lng != null) : [];
    syncKeyedMarkers(
      map,
      memberMarkersRef.current,
      valid,
      (m) => `${m.id}-${m.is_online ? 1 : 0}`,
      (m) => [m.lng!, m.lat!],
      (m) => makeMemberMarkerEl(m)
    );
  }, [hasActiveTrip, groupMembers]);

  // Sync Numbered Route Stops Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const indexed = routeStops.map((s, idx) => ({ s, idx }));
    syncKeyedMarkers(
      map,
      stopMarkersRef.current,
      indexed,
      ({ s, idx }) => `${s.id || idx}-${idx}`,
      ({ s }) => [s.lng, s.lat],
      ({ idx }) => makeCircleBadgeEl('#f59e0b', 26, `<span style="color:#0f172a;font-size:12px;">${idx + 1}</span>`, '2.5px solid #ffffff')
    );
  }, [routeStops]);

  // Sync Saved & Custom-Labeled User Pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncKeyedMarkers(
      map,
      savedPinMarkersRef.current,
      userPins,
      (up) => `${up.placeId}-${up.customLabel || ''}`,
      (up) => [up.lng, up.lat],
      (up) => makeSavedPinEl(up.customLabel),
      (up) => callbacksRef.current.onInspectPoint(up.lat, up.lng, up.name)
    );
  }, [userPins]);

  // Sync Nearby OSM Place Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncKeyedMarkers(
      map,
      placeMarkersRef.current,
      displayedPlaces,
      (p) => p.id,
      (p) => [p.lng, p.lat],
      (p) => makePlaceEmojiEl(p.category),
      (p) => onSelectPlaceDetail(p)
    );
  }, [displayedPlaces]);

  // Sync Traffic Signals Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncKeyedMarkers(
      map,
      signalMarkersRef.current,
      showTrafficLayer ? signalMarkers : [],
      (s) => s.id,
      (s) => [s.lng, s.lat],
      () => makePlaceEmojiEl('signals')
    );
  }, [showTrafficLayer, signalMarkers]);

  // Sync Public Transit Stop Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    syncKeyedMarkers(
      map,
      transitMarkersRef.current,
      transitStops,
      (t) => t.id,
      (t) => [t.lng, t.lat],
      (t) => {
        const icon = t.transitType === 'metro' ? '🚇' : t.transitType === 'rail' ? '🚆' : '🚌';
        return makeCircleBadgeEl('#7c3aed', 28, `<span style="font-size:14px;">${icon}</span>`, '2px solid #ffffff');
      }
    );
  }, [transitStops]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative"
      style={{ width: '100%', height: '100%', position: 'relative' }}
    />
  );
};

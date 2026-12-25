import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { MapContainer, Circle, Marker, Popup, Polyline, Polygon, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import {
  Search,
  Layers,
  MapPin,
  Check,
  Loader2,
  X,
  LocateFixed,
  CornerUpRight,
  ArrowUp,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Camera,
  Compass,
  Info,
  Mic,
  MicOff,
  Phone,
  Video,
  MessageCircle,
  Navigation,
  BellRing,
  Radio,
  Car,
  Footprints,
  AlertTriangle,
  ShieldCheck,
  Home,
  Briefcase,
  GraduationCap
} from 'lucide-react';
import {
  Place,
  TripMember,
  TripStop,
  MeetingPoint,
  User,
  PitStopAlert,
  PitStopType,
  MemberSelectedRoute,
  LiveFriend,
  FriendActivityState,
  LocationAlarm,
  FriendZone,
  ParkedVehicleSpot,
  BreadcrumbTrailState,
  RoadAlert,
  RoadAlertType,
  SafeCheckInSession,
  CommutePlace,
  CommuteSlotKey,
  RideLogRecord
} from '../types';
import { extractCityTag } from '../utils/rideAnalyticsStore';
import {
  CommuteLiveEta,
  CommuteMap,
  fetchCommuteLiveEta,
  getSavedCommutePlaces,
  saveCommutePlaces
} from '../utils/commuteStore';
import { CommuteModal } from './CommuteModal';
import { formatCountdownMmSs } from './SafeRideModal';
import { RouteWeatherCheckpoint } from '../utils/weather';
import { ROAD_ALERT_META, RoadAlertModal } from './RoadAlertModal';
import { formatRadiusLabel } from '../utils/alarmStore';
import {
  computeBacktrackTarget,
  computeBearingDeg,
  computeTrailTotalKm,
  formatCardinalDirection,
  formatDistanceShort,
  getBreadcrumbTrail,
  getParkedSpot,
  saveBreadcrumbTrail,
  saveParkedSpot
} from '../utils/parkingTrailStore';
import { ParkingTrailModal } from './ParkingTrailModal';
import { DirectionModal, MapTravelMode } from './DirectionModal';
import { StreetViewModal } from './StreetViewModal';
import { OfflineMapModal } from './OfflineMapModal';
import { PlaceDetailSheet, RichPlace } from './PlaceDetailSheet';
import { DirectionsPanel, RoutePoint } from './DirectionsPanel';
import { ActiveNavigationHUD } from './ActiveNavigationHUD';
import { getAccurateCurrentLocation, watchCompassHeading, formatCompassDirection } from '../utils/gps';
import { geocodeSearch, reverseGeocode, GeocodeCandidate } from '../utils/geocode';
import {
  getLocalUserPlacePins,
  mergeUserPlacePins,
  saveLocalUserPlacePin,
  UserPlacePin
} from '../utils/placeHelpers';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';
import { getDistanceKm } from '../utils/geo';
import { api, getSocket } from '../services/api';
import { createCachedOsmTileLayer } from '../utils/offlineTiles';
import {
  getCachedViewportLabels,
  saveViewportLabelsToCache,
  getCachedInspectedPlace,
  saveInspectedPlaceToCache
} from '../utils/mapCache';
import { useBackHandler } from '../utils/backNavigation';
import {
  clipRouteBeforeMerge,
  findClosestStepIndex,
  formatOsrmStepInstruction,
  minDistanceToPolylineMeters,
  NavigationStep,
  projectPointOntoPolyline,
  sliceRemainingSpeedSegments
} from '../utils/mapExtras';

interface SpeedSegment {
  positions: [number, number][];
  color: string;
}

interface RouteOption {
  index: number;
  label: string;
  coords: [number, number][];
  distanceKm: number;
  durationMins: number;
  steps: NavigationStep[];
  speedSegments: SpeedSegment[];
  bounds: L.LatLngBounds;
  isTransit?: boolean;
  transitSummary?: string;
}

interface OsmBuilding {
  id: string;
  name: string;
  heightM: number;
  coords: [number, number][];
}

interface TransitStop {
  id: string;
  name: string;
  transitType: 'bus' | 'metro' | 'rail';
  lines: string;
  lat: number;
  lng: number;
  distanceKm: number;
}

const CACHED_ROUTE_KEY = 'tripsync_cached_route';

// User Avatar + Smooth In-Place Rotating Directional Flashlight Beam (customizable ring accent for Group Trip)
const createUserIcon = (name: string, avatar?: string, showCone = false, accentColor = '#2563eb') => {
  const coneHtml = showCone
    ? `<div class="user-heading-cone" style="position: absolute; inset: -18px; transform: rotate(0deg); transition: transform 140ms linear; pointer-events: none; display: flex; justify-content: center; align-items: flex-start;">
         <div style="width: 32px; height: 26px; background: linear-gradient(to top, ${accentColor}b8, ${accentColor}00); clip-path: polygon(50% 100%, 5% 0%, 95% 0%);"></div>
       </div>`
    : '';

  return L.divIcon({
    className: 'custom-user-marker',
    html: `
      <div style="position: relative; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center;">
        ${coneHtml}
        <div style="position: absolute; width: 42px; height: 42px; background: ${accentColor}44; border-radius: 50%; animation: pulse 2s infinite;"></div>
        <img src="${avatar || 'https://api.dicebear.com/7.x/avataaars/svg?seed=' + name}" style="position: relative; width: 34px; height: 34px; border-radius: 50%; border: 3px solid ${accentColor}; background: #0f172a; box-shadow: 0 4px 12px rgba(0,0,0,0.45); object-fit: cover;" />
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22]
  });
};

// Google-Maps-Style Crisp Navigation Arrow (Blue for Solo Travel, Violet for Group Trip)
const createNavArrowIcon = (accentColor = '#2563eb', borderColor = '#1e3a8a') => {
  return L.divIcon({
    className: 'custom-nav-arrow-marker',
    html: `
      <div style="position: relative; width: 48px; height: 48px; display: flex; align-items: center; justify-content: center;">
        <div style="position: absolute; width: 46px; height: 46px; background: ${accentColor}38; border-radius: 50%; animation: pulse 1.8s infinite;"></div>
        <div class="user-heading-cone" style="position: relative; width: 38px; height: 38px; border-radius: 50%; background: #ffffff; box-shadow: 0 4px 14px rgba(15,23,42,0.45); border: 2px solid ${accentColor}55; display: flex; align-items: center; justify-content: center; transform: rotate(0deg); transition: transform 100ms linear;">
          <svg viewBox="0 0 24 24" width="22" height="22">
            <path d="M12 2.5L20 20.5L12 16.5L4 20.5L12 2.5Z" fill="${accentColor}" stroke="${borderColor}" stroke-width="1" stroke-linejoin="round" />
          </svg>
        </div>
      </div>
    `,
    iconSize: [48, 48],
    iconAnchor: [24, 24]
  });
};

interface ColocatedMemberItem {
  id: string;
  isSelf: boolean;
  isFriend?: boolean;
  name: string;
  avatar?: string;
  color: string;
  lat: number;
  lng: number;
  role: string;
  speed: number;
  battery: number;
  isOnline: boolean;
  activityLabel?: string;
  lastUpdated?: string | null;
}

/**
 * Renders 2..5 teardrop petals fanning out cleanly from exact [lat, lng] center.
 * When >5 members share a spot, renders 5 petals + a circular "+" badge beside the 5th petal.
 */
const createFlowerClusterIcon = (items: ColocatedMemberItem[]) => {
  const petalCount = Math.min(5, items.length);
  const hasOverflow = items.length > 5;
  const stepDeg = 360 / petalCount;

  const petalsHtml = items
    .slice(0, petalCount)
    .map((item, idx) => {
      const angle = idx * stepDeg;
      const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const avatarSrc = item.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(item.name)}`;
      return `
        <div
          data-petal-id="${safeId}"
          style="position: absolute; left: 48px; top: 20px; width: 34px; height: 46px; transform-origin: 17px 45px; transform: rotate(${angle}deg); pointer-events: auto; cursor: pointer; z-index: 2; touch-action: manipulation; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.45));"
        >
          <svg viewBox="0 0 34 46" width="34" height="46" style="display: block;">
            <path d="M17,45 C7,33 2,25 2,16 A15,15 0 1,1 32,16 C32,25 27,33 17,45 Z" fill="${item.color}" stroke="#ffffff" stroke-width="2" />
          </svg>
          <img
            src="${avatarSrc}"
            style="position: absolute; left: 6px; top: 5px; width: 22px; height: 22px; border-radius: 50%; object-fit: cover; border: 1.5px solid #ffffff; background: #0f172a; transform: rotate(${-angle}deg);"
          />
        </div>
      `;
    })
    .join('');

  const plusHtml = hasOverflow
    ? `<div
         data-petal-plus="1"
         title="View all ${items.length} members"
         style="position: absolute; left: 5px; top: 35px; width: 26px; height: 26px; border-radius: 50%; background: #0f172a; color: #ffffff; border: 2px solid #ffffff; box-shadow: 0 3px 8px rgba(0,0,0,0.55); display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 900; line-height: 1; pointer-events: auto; cursor: pointer; z-index: 5; touch-action: manipulation;"
       >+</div>`
    : '';

  return L.divIcon({
    className: 'flower-cluster-marker',
    html: `
      <div style="position: relative; width: 130px; height: 130px; transform: rotate(var(--map-counter-rot, 0deg)); transition: var(--map-counter-trans, none); pointer-events: none;">
        ${petalsHtml}
        ${plusHtml}
        <div style="position: absolute; left: 61px; top: 61px; width: 8px; height: 8px; border-radius: 50%; background: #ffffff; border: 1.5px solid #0f172a; box-shadow: 0 1px 4px rgba(0,0,0,0.5); pointer-events: none;"></div>
      </div>
    `,
    iconSize: [130, 130],
    iconAnchor: [65, 65]
  });
};

/** 60fps Gliding Leaflet Marker — smoothly slides between GPS ticks via requestAnimationFrame without React re-renders. */
function SmoothUserMarker({
  position,
  icon,
  headingDeg,
  popupContent,
  onClick
}: {
  position: [number, number];
  icon: L.DivIcon;
  headingDeg: number | null;
  popupContent?: string;
  onClick?: () => void;
}) {
  const map = useMap();
  const markerRef = useRef<L.Marker | null>(null);
  const currentPosRef = useRef<[number, number]>(position);
  const targetPosRef = useRef<[number, number]>(position);
  const animRafRef = useRef<number | null>(null);
  const smoothAngleRef = useRef<number | null>(null);
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;

  useEffect(() => {
    const marker = L.marker(position, { icon, zIndexOffset: 900 }).addTo(map);
    if (popupContent && !onClickRef.current) {
      marker.bindPopup(popupContent);
    }
    marker.on('click', (e: L.LeafletMouseEvent) => {
      if (onClickRef.current) {
        L.DomEvent.stopPropagation(e);
        onClickRef.current();
      }
    });
    markerRef.current = marker;
    currentPosRef.current = position;
    targetPosRef.current = position;
    return () => {
      if (animRafRef.current !== null) cancelAnimationFrame(animRafRef.current);
      if (map.hasLayer(marker)) map.removeLayer(marker);
      markerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    markerRef.current?.setIcon(icon);
    // Re-apply heading immediately after icon swap so arrow/cone never resets to 0deg
    if (headingDeg != null && Number.isFinite(headingDeg)) {
      const cone = markerRef.current?.getElement()?.querySelector('.user-heading-cone') as HTMLElement | null;
      if (cone) {
        const angle = smoothAngleRef.current ?? headingDeg;
        cone.style.transform = `rotate(${angle.toFixed(1)}deg)`;
      }
    }
  }, [icon]);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker || !popupContent || onClickRef.current) return;
    if (marker.getPopup()) {
      marker.setPopupContent(popupContent);
    }
  }, [popupContent]);

  useEffect(() => {
    const marker = markerRef.current;
    if (!marker) return;
    const from = currentPosRef.current;
    const to = position;
    targetPosRef.current = to;

    const dLat = to[0] - from[0];
    const dLng = to[1] - from[1];
    const distApproxM = Math.hypot(dLat, dLng) * 111320;

    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }

    // Snap instantaneously if teleported > 350m or practically stationary (< 0.2m)
    if (distApproxM > 350 || distApproxM < 0.2) {
      currentPosRef.current = to;
      marker.setLatLng(to);
      return;
    }

    const startTs = performance.now();
    const durationMs = 420;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTs) / durationMs);
      const ease = 1 - (1 - t) * (1 - t); // ease-out quad
      const lat = from[0] + dLat * ease;
      const lng = from[1] + dLng * ease;
      currentPosRef.current = [lat, lng];
      marker.setLatLng([lat, lng]);
      if (t < 1) {
        animRafRef.current = requestAnimationFrame(step);
      } else {
        animRafRef.current = null;
      }
    };
    animRafRef.current = requestAnimationFrame(step);
  }, [position[0], position[1]]);

  useEffect(() => {
    const cone = markerRef.current?.getElement()?.querySelector('.user-heading-cone') as HTMLElement | null;
    if (!cone || headingDeg == null || !Number.isFinite(headingDeg)) return;
    const targetDeg = ((headingDeg % 360) + 360) % 360;
    const prev = smoothAngleRef.current;
    if (prev === null) {
      smoothAngleRef.current = targetDeg;
    } else {
      const prevMod = ((prev % 360) + 360) % 360;
      let delta = targetDeg - prevMod;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      smoothAngleRef.current = prev + delta;
    }
    cone.style.transform = `rotate(${smoothAngleRef.current.toFixed(1)}deg)`;
  }, [headingDeg, icon]);

  return null;
}

const getMemberAvatarUrl = (name: string, avatar?: string) =>
  avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(name)}`;

const formatDistanceToYou = (
  member: ColocatedMemberItem,
  userLocation?: { lat: number; lng: number } | null
): string => {
  if (member.isSelf) return 'Current location';
  if (!userLocation) return 'Location off';
  const meters = getDistanceKm(userLocation.lat, userLocation.lng, member.lat, member.lng) * 1000;
  if (!Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m from you`;
  return `${(meters / 1000).toFixed(1)} km from you`;
};

function MemberTagCard({
  member,
  userLocation,
  hasActiveTrip,
  canCall,
  compact = false,
  clusterSize = 1,
  onFocusCluster,
  onOpenChat,
  onStartVoiceCall,
  onStartVideoCall,
  onSelectMember,
  onClose
}: {
  member: ColocatedMemberItem;
  userLocation?: { lat: number; lng: number } | null;
  hasActiveTrip: boolean;
  canCall: boolean;
  compact?: boolean;
  clusterSize?: number;
  onFocusCluster?: () => void;
  onOpenChat: () => void;
  onStartVoiceCall: () => void;
  onStartVideoCall: () => void;
  onSelectMember?: () => void;
  onClose?: () => void;
}) {
  const fallbackAvatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(member.name)}`;
  const actionSizeClass = compact ? 'w-8 h-8' : 'w-9 h-9';
  const iconSizeClass = compact ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <div
      onClick={onSelectMember}
      className={`relative rounded-2xl border border-slate-700/85 bg-slate-900/95 backdrop-blur-xl shadow-xl transition-all ${
        compact ? 'p-2.5' : 'p-3 shadow-[0_18px_45px_rgba(2,6,23,0.75)]'
      } ${onSelectMember ? 'cursor-pointer hover:border-indigo-400/60 active:scale-[0.99]' : ''}`}
      style={{ borderTop: `3px solid ${member.color}` }}
    >
      {onClose && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="absolute top-2 right-2 w-6 h-6 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 transition-colors"
          title="Close tag"
          aria-label="Close member tag"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}

      <div className={`flex items-center gap-2.5 ${onClose ? 'pr-7' : ''}`}>
        <div className="relative shrink-0">
          <img
            src={getMemberAvatarUrl(member.name, member.avatar)}
            alt={member.name}
            onError={(e) => {
              const img = e.currentTarget as HTMLImageElement;
              if (img.src !== fallbackAvatar) img.src = fallbackAvatar;
            }}
            className={`${compact ? 'w-10 h-10' : 'w-12 h-12'} rounded-full object-cover bg-slate-950 shadow-md`}
            style={{ border: `2.5px solid ${member.color}` }}
          />
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-slate-900 ${
              member.isOnline ? 'bg-emerald-500' : 'bg-rose-500'
            }`}
            title={member.isOnline ? 'Online' : 'Offline'}
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-bold text-white truncate">
              {member.isSelf ? `${member.name} (You)` : member.name}
            </span>
            {member.role === 'admin' && (
              <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-full bg-violet-500/25 text-violet-300 border border-violet-400/40 shrink-0">
                Admin
              </span>
            )}
            {member.isFriend && (
              <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 shrink-0">
                Friend
              </span>
            )}
          </div>

          <div className="flex items-center flex-wrap gap-1.5 mt-1">
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-800/95 border border-slate-700/90 text-[10.5px] font-bold text-amber-300 whitespace-nowrap">
              {Math.round(member.speed)} km/h
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-800/95 border border-slate-700/90 text-[10.5px] font-semibold text-cyan-300 truncate max-w-[160px]">
              {formatDistanceToYou(member, userLocation)}
            </span>
          </div>

          {member.activityLabel && (
            <div className="flex items-center gap-1 mt-1 text-[10.5px] font-semibold text-cyan-300 truncate">
              <Navigation className="w-3 h-3 shrink-0" />
              <span className="truncate">{member.activityLabel}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-800/90">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: member.color }}
          />
          <span className={`text-[10.5px] font-semibold ${member.isOnline ? 'text-emerald-400' : 'text-rose-400'}`}>
            {member.isOnline ? 'Online' : 'Offline'}
          </span>
          {!compact && clusterSize > 1 && onFocusCluster && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusCluster();
              }}
              className="ml-1 px-2 py-0.5 rounded-full bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-400/40 text-[10px] font-bold transition-colors whitespace-nowrap"
            >
              All {clusterSize} here
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!hasActiveTrip || Boolean(member.isFriend)}
            onClick={(e) => {
              e.stopPropagation();
              if (hasActiveTrip && !member.isFriend) onOpenChat();
            }}
            className={`${actionSizeClass} rounded-full flex items-center justify-center transition-all active:scale-90 ${
              hasActiveTrip && !member.isFriend
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-400/40 shadow-md'
                : 'bg-slate-800/70 text-slate-500 border border-slate-700/60 opacity-45 cursor-not-allowed'
            }`}
            title={
              member.isFriend
                ? 'Use Group Trip to chat with group members'
                : hasActiveTrip
                  ? 'Group Chat'
                  : 'Join a group trip to chat'
            }
            aria-label="Open group chat"
          >
            <MessageCircle className={iconSizeClass} />
          </button>

          <button
            type="button"
            disabled={!canCall}
            onClick={(e) => {
              e.stopPropagation();
              if (canCall) onStartVoiceCall();
            }}
            className={`${actionSizeClass} rounded-full flex items-center justify-center transition-all active:scale-90 ${
              canCall
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-400/40 shadow-md'
                : 'bg-slate-800/70 text-slate-500 border border-slate-700/60 opacity-45 cursor-not-allowed'
            }`}
            title={member.isSelf ? 'Yourself' : canCall ? `Voice Call ${member.name}` : 'Join a group trip to call'}
            aria-label={`Voice call ${member.name}`}
          >
            <Phone className={iconSizeClass} />
          </button>

          <button
            type="button"
            disabled={!canCall}
            onClick={(e) => {
              e.stopPropagation();
              if (canCall) onStartVideoCall();
            }}
            className={`${actionSizeClass} rounded-full flex items-center justify-center transition-all active:scale-90 ${
              canCall
                ? 'bg-sky-600 hover:bg-sky-500 text-white border border-sky-400/40 shadow-md'
                : 'bg-slate-800/70 text-slate-500 border border-slate-700/60 opacity-45 cursor-not-allowed'
            }`}
            title={member.isSelf ? 'Yourself' : canCall ? `Video Call ${member.name}` : 'Join a group trip to call'}
            aria-label={`Video call ${member.name}`}
          >
            <Video className={iconSizeClass} />
          </button>
        </div>
      </div>
    </div>
  );
}

const createPlaceIcon = (category: string) => {
  let color = '#6366f1';
  let emoji = '📍';
  if (category === 'food') { color = '#f59e0b'; emoji = '🍽️'; }
  else if (category === 'fuel') { color = '#06b6d4'; emoji = '⛽'; }
  else if (category === 'stay') { color = '#8b5cf6'; emoji = '🏨'; }
  else if (category === 'hospital' || category === 'essential') { color = '#ef4444'; emoji = '🏥'; }
  else if (category === 'atm') { color = '#10b981'; emoji = '🏧'; }
  else if (category === 'signals') { color = '#f97316'; emoji = '🚦'; }
  else if (category === 'sights' || category === 'entertainment') { color = '#10b981'; emoji = '📸'; }

  return L.divIcon({
    className: 'custom-place-marker',
    html: `
      <div style="background: ${color}; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.45); font-size: 13px;">
        ${emoji}
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15]
  });
};

const createTransitIcon = (type: TransitStop['transitType']) => {
  const emoji = type === 'metro' ? '🚇' : type === 'rail' ? '🚆' : '🚌';
  return L.divIcon({
    className: 'transit-stop-marker',
    html: `
      <div style="background: #7c3aed; width: 28px; height: 28px; border-radius: 8px; display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: 0 4px 10px rgba(124,58,237,0.5); font-size: 14px;">
        ${emoji}
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
};

const createSearchPinIcon = () => {
  return L.divIcon({
    className: 'search-pin-marker',
    html: `
      <div style="background: #ef4444; width: 38px; height: 38px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid white; box-shadow: 0 6px 16px rgba(239,68,68,0.6); color: white; font-weight: bold; font-size: 16px;">
        🎯
      </div>
    `,
    iconSize: [38, 38],
    iconAnchor: [19, 19]
  });
};

const createMeetingPointIcon = () => {
  return L.divIcon({
    className: 'meeting-point-marker',
    html: `
      <div style="background: #10b981; width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid white; box-shadow: 0 6px 16px rgba(16,185,129,0.6); animation: bounce 1.5s infinite;">
        🤝
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22]
  });
};

const createDroppedPinIcon = () => {
  return L.divIcon({
    className: 'dropped-pin-marker',
    html: `
      <div style="background: #f43f5e; width: 32px; height: 32px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); border: 3px solid white; box-shadow: 0 6px 14px rgba(244,63,94,0.55); display: flex; align-items: center; justify-content: center;">
        <div style="width: 10px; height: 10px; border-radius: 50%; background: white;"></div>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 32]
  });
};

const createOriginPinIcon = () => {
  return L.divIcon({
    className: 'origin-pin-marker',
    html: `
      <div style="background: #0f172a; width: 20px; height: 20px; border-radius: 50%; border: 4px solid #38bdf8; box-shadow: 0 4px 12px rgba(56,189,248,0.55);"></div>
    `,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
};

const createRouteStopIcon = (num: number) => {
  return L.divIcon({
    className: 'route-stop-marker',
    html: `
      <div style="background: #f59e0b; color: #0f172a; width: 26px; height: 26px; border-radius: 50%; border: 2.5px solid white; box-shadow: 0 4px 12px rgba(245,158,11,0.55); display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 900;">
        ${num}
      </div>
    `,
    iconSize: [26, 26],
    iconAnchor: [13, 13]
  });
};

const createPitStopIcon = (type: PitStopType) => {
  const emoji = type === 'fuel' ? '⛽' : type === 'food' ? '🍽️' : type === 'breakdown' ? '🔧' : '🚻';
  const bg = type === 'breakdown' ? '#e11d48' : '#d97706';
  return L.divIcon({
    className: 'pitstop-alert-marker',
    html: `
      <div style="background: ${bg}; width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 3px solid white; box-shadow: 0 6px 18px rgba(0,0,0,0.6); font-size: 18px; animation: pulse 1.5s infinite;">
        ${emoji}
      </div>
    `,
    iconSize: [40, 40],
    iconAnchor: [20, 20]
  });
};

const createRoadAlertIcon = (type: RoadAlertType) => {
  const meta = ROAD_ALERT_META[type] || ROAD_ALERT_META.traffic;
  return L.divIcon({
    className: 'waze-road-alert-marker',
    html: `
      <div style="width:32px;height:32px;border-radius:50%;background:${meta.colorHex};border:2.5px solid #ffffff;box-shadow:0 4px 14px rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;font-size:15px;">
        ${meta.emoji}
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16]
  });
};

const createRouteWeatherIcon = (pt: RouteWeatherCheckpoint) => {
  const borderColor = pt.weather.isHazardWeather ? '#f59e0b' : '#38bdf8';
  const bg = pt.weather.isHazardWeather ? '#451a03' : '#0f172a';
  return L.divIcon({
    className: 'route-weather-checkpoint-marker',
    html: `
      <div style="display:flex;align-items:center;gap:4px;background:${bg};color:#ffffff;border:2px solid ${borderColor};border-radius:999px;padding:2px 8px;font-size:10.5px;font-weight:800;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.5);">
        <span>${pt.weather.emoji}</span>
        <span>${pt.label} · ${pt.weather.tempC}°</span>
      </div>
    `,
    iconSize: [110, 24],
    iconAnchor: [55, 12]
  });
};

const createParkedVehicleIcon = (vehicleType: 'car' | 'bike' | 'other') => {
  const emoji = vehicleType === 'bike' ? '🏍️' : vehicleType === 'car' ? '🚗' : '📍';
  return L.divIcon({
    className: 'parked-vehicle-marker',
    html: `
      <div style="display:flex;align-items:center;gap:3px;background:#312e81;color:#ffffff;border:2.5px solid #a5b4fc;border-radius:999px;padding:3px 9px;font-size:11px;font-weight:900;white-space:nowrap;box-shadow:0 4px 14px rgba(49,46,129,0.65);">
        <span>P</span><span style="font-size:12px;">${emoji}</span>
      </div>
    `,
    iconSize: [52, 28],
    iconAnchor: [26, 14]
  });
};

const createTrailStartIcon = () => {
  return L.divIcon({
    className: 'trail-start-marker',
    html: `
      <div style="background:#059669;color:#ffffff;width:28px;height:28px;border-radius:50%;border:2.5px solid #a7f3d0;box-shadow:0 4px 12px rgba(5,150,105,0.6);display:flex;align-items:center;justify-content:center;font-weight:900;font-size:11px;">
        START
      </div>
    `,
    iconSize: [44, 28],
    iconAnchor: [22, 14]
  });
};

const createSavedPinIcon = (label?: string) => {
  const safeLabel = label ? label.replace(/[<>&"']/g, '').slice(0, 14) : '';
  if (safeLabel) {
    return L.divIcon({
      className: 'labeled-place-marker',
      html: `
        <div style="display: flex; align-items: center; gap: 4px; background: #0f172a; color: #fde68a; border: 2px solid #f59e0b; border-radius: 999px; padding: 3px 8px; font-size: 11px; font-weight: 800; white-space: nowrap; box-shadow: 0 4px 12px rgba(0,0,0,0.55);">
          <span>🏷️</span><span>${safeLabel}</span>
        </div>
      `,
      iconSize: [110, 26],
      iconAnchor: [55, 13]
    });
  }
  return L.divIcon({
    className: 'saved-place-marker',
    html: `
      <div style="background: #f59e0b; width: 28px; height: 28px; border-radius: 50%; border: 2px solid white; box-shadow: 0 4px 12px rgba(245,158,11,0.55); display: flex; align-items: center; justify-content: center; font-size: 13px;">
        🔖
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });
};

/** Opens Place Details Bottom Sheet on any map click or mobile long-press (exact even when rotated 0-360°). */
function MapTapInspector({
  disabled,
  shellRef,
  visualAngleDeg,
  isRotated,
  justTwistedAtRef,
  onMapTap,
  onInspect
}: {
  disabled: boolean;
  shellRef: React.RefObject<HTMLDivElement | null>;
  visualAngleDeg: number;
  isRotated: boolean;
  justTwistedAtRef: React.MutableRefObject<number>;
  onMapTap?: () => void;
  onInspect: (lat: number, lng: number, zoom: number) => void;
}) {
  const map = useMap();
  const resolveTapLatLng = (e: L.LeafletMouseEvent) => {
    if (isRotated && shellRef.current && e.originalEvent) {
      const rect = shellRef.current.getBoundingClientRect();
      const ox = e.originalEvent.clientX - (rect.left + rect.width / 2);
      const oy = e.originalEvent.clientY - (rect.top + rect.height / 2);
      const rad = (-visualAngleDeg * Math.PI) / 180;
      const localX = ox * Math.cos(rad) - oy * Math.sin(rad);
      const localY = ox * Math.sin(rad) + oy * Math.cos(rad);
      const mapSize = map.getSize();
      const pt = L.point(mapSize.x / 2 + localX, mapSize.y / 2 + localY);
      return map.containerPointToLatLng(pt);
    }
    return e.latlng;
  };

  useMapEvents({
    click(e) {
      if (Date.now() - justTwistedAtRef.current < 260) return;
      onMapTap?.();
      if (disabled) return;
      const ll = resolveTapLatLng(e);
      onInspect(ll.lat, ll.lng, map.getZoom());
    },
    contextmenu(e) {
      if (disabled || Date.now() - justTwistedAtRef.current < 260) return;
      const ll = resolveTapLatLng(e);
      onInspect(ll.lat, ll.lng, map.getZoom());
    }
  });
  return null;
}

/** Enables Google-Maps-style 2-finger gesture-locked pinch-zoom (Leaflet native zero-flash pipeline) vs 360° rotate + rotated-space 1-finger panning. */
function RotatedMapGestureController({
  shellRef,
  visualAngleDeg,
  currentBearing,
  isRotated,
  justTwistedAtRef,
  onStartTwist,
  onTwistBearing,
  onEndTwist,
  onUserDrag,
  onUserInteract
}: {
  shellRef: React.RefObject<HTMLDivElement | null>;
  visualAngleDeg: number;
  currentBearing: number;
  isRotated: boolean;
  justTwistedAtRef: React.MutableRefObject<number>;
  onStartTwist: () => void;
  onTwistBearing: (bearing: number) => void;
  onEndTwist: (finalBearing: number) => void;
  onUserDrag: () => void;
  onUserInteract: () => void;
}) {
  const map = useMap();
  const stateRef = useRef({
    visualAngleDeg,
    currentBearing,
    isRotated,
    onStartTwist,
    onTwistBearing,
    onEndTwist,
    onUserDrag,
    onUserInteract
  });
  stateRef.current = {
    visualAngleDeg,
    currentBearing,
    isRotated,
    onStartTwist,
    onTwistBearing,
    onEndTwist,
    onUserDrag,
    onUserInteract
  };

  // Disable Leaflet's built-in touchZoom so mobile pinch-zoom and 2-finger rotation never fight each other
  useEffect(() => {
    map.touchZoom.disable();
    return () => {
      map.touchZoom.enable();
    };
  }, [map]);

  // Disable Leaflet's unrotated dragging when rotated so our rotated-space panner handles 1-finger dragging accurately
  useEffect(() => {
    if (isRotated) {
      map.dragging.disable();
    } else {
      map.dragging.enable();
    }
    return () => {
      map.dragging.enable();
    };
  }, [map, isRotated]);

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;

    type GestureMode = 'none' | 'undecided' | 'zoom' | 'rotate';
    let gestureMode: GestureMode = 'none';
    let waitUntilZeroTouches = false;

    let startDist = 0;
    let startAngle = 0;
    let latestTwistBearing = 0;

    let zoomBaseDist = 0;
    let zoomBaseLevel = 0;
    let pinchMoved = false;
    let pinchRafId: number | null = null;
    let pinchLatestCenter: L.LatLng | null = null;
    let pinchLatestZoom = 0;
    let anchorLatLng: L.LatLng | null = null;

    let rotateBaseAngle = 0;
    let rotateBaseBearing = 0;

    let panActive = false;
    let panLastX = 0;
    let panLastY = 0;
    let panStartX = 0;
    let panStartY = 0;
    let panMoved = false;

    const getTouchAngle = (t1: Touch, t2: Touch) =>
      (Math.atan2(t2.clientY - t1.clientY, t2.clientX - t1.clientX) * 180) / Math.PI;

    const getTouchDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const normalizeDelta = (d: number) => {
      let out = d;
      while (out > 180) out -= 360;
      while (out < -180) out += 360;
      return out;
    };

    const screenOffsetToLocal = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      const ox = clientX - (rect.left + rect.width / 2);
      const oy = clientY - (rect.top + rect.height / 2);
      const rad = (-stateRef.current.visualAngleDeg * Math.PI) / 180;
      return {
        localX: ox * Math.cos(rad) - oy * Math.sin(rad),
        localY: ox * Math.sin(rad) + oy * Math.cos(rad)
      };
    };

    const panInRotatedSpace = (dx: number, dy: number) => {
      const rad = (-stateRef.current.visualAngleDeg * Math.PI) / 180;
      const localDx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const localDy = dx * Math.sin(rad) + dy * Math.cos(rad);
      map.panBy([-localDx, -localDy], { animate: false });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        panActive = false;
        waitUntilZeroTouches = true;
        gestureMode = 'undecided';
        map.dragging.disable();
        startDist = Math.max(24, getTouchDist(e.touches[0], e.touches[1]));
        startAngle = getTouchAngle(e.touches[0], e.touches[1]);
        latestTwistBearing = stateRef.current.currentBearing;
        zoomBaseDist = startDist;
        zoomBaseLevel = map.getZoom();
        anchorLatLng = null;
        rotateBaseAngle = startAngle;
        rotateBaseBearing = stateRef.current.currentBearing;
        return;
      }

      if (e.touches.length === 1 && !waitUntilZeroTouches && stateRef.current.isRotated) {
        const target = e.target as HTMLElement | null;
        if (target && target.closest('button, a, input, form')) return;
        panActive = true;
        panMoved = false;
        panStartX = e.touches[0].clientX;
        panStartY = e.touches[0].clientY;
        panLastX = panStartX;
        panLastY = panStartY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && gestureMode !== 'none') {
        if (e.cancelable) e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const curDist = Math.max(10, getTouchDist(t1, t2));
        const curAngle = getTouchAngle(t1, t2);
        const curMidX = (t1.clientX + t2.clientX) / 2;
        const curMidY = (t1.clientY + t2.clientY) / 2;

        if (gestureMode === 'undecided') {
          const absDeg = Math.abs(normalizeDelta(curAngle - startAngle));
          const distDeltaPx = Math.abs(curDist - startDist);
          const logRatio = Math.abs(Math.log2(Math.max(0.15, curDist / Math.max(24, startDist))));

          if (distDeltaPx >= 14 && logRatio * 85 >= absDeg) {
            const lMap = map as any;
            if (lMap._animatingZoom && typeof lMap._onZoomTransitionEnd === 'function') {
              lMap._onZoomTransitionEnd();
            }
            if (typeof lMap._stop === 'function') {
              lMap._stop();
            }
            gestureMode = 'zoom';
            zoomBaseDist = curDist;
            zoomBaseLevel = map.getZoom();
            pinchMoved = false;
            pinchLatestCenter = null;
            pinchLatestZoom = zoomBaseLevel;
            const { localX, localY } = screenOffsetToLocal(curMidX, curMidY);
            const mapSize = map.getSize();
            anchorLatLng = map.containerPointToLatLng(L.point(mapSize.x / 2 + localX, mapSize.y / 2 + localY));
            stateRef.current.onUserInteract();
          } else if (absDeg >= 11 && absDeg > logRatio * 85) {
            gestureMode = 'rotate';
            rotateBaseAngle = curAngle;
            rotateBaseBearing = stateRef.current.currentBearing;
            latestTwistBearing = rotateBaseBearing;
            stateRef.current.onUserInteract();
            stateRef.current.onStartTwist();
          } else {
            return;
          }
        }

        if (gestureMode === 'zoom' && anchorLatLng) {
          const lMap = map as any;
          const scale = Math.max(0.15, curDist / Math.max(20, zoomBaseDist));
          const rawZoom = map.getScaleZoom(scale, zoomBaseLevel);
          const nextZoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), rawZoom));
          const { localX, localY } = screenOffsetToLocal(curMidX, curMidY);
          const nextCenter = map.unproject(
            map.project(anchorLatLng, nextZoom).subtract(L.point(localX, localY)),
            nextZoom
          );
          pinchLatestCenter = nextCenter;
          pinchLatestZoom = nextZoom;

          if (!pinchMoved) {
            lMap._moveStart?.(true, false);
            pinchMoved = true;
          }

          if (pinchRafId !== null) cancelAnimationFrame(pinchRafId);
          pinchRafId = requestAnimationFrame(() => {
            pinchRafId = null;
            lMap._move?.(nextCenter, nextZoom, { pinch: true, round: false });
          });
          return;
        }

        if (gestureMode === 'rotate') {
          const rotDelta = normalizeDelta(curAngle - rotateBaseAngle);
          const nextBearing = ((rotateBaseBearing - rotDelta) % 360 + 360) % 360;
          latestTwistBearing = nextBearing;
          stateRef.current.onTwistBearing(nextBearing);
        }
        return;
      }

      if (panActive && e.touches.length === 1 && !waitUntilZeroTouches && stateRef.current.isRotated) {
        if (e.cancelable) e.preventDefault();
        const x = e.touches[0].clientX;
        const y = e.touches[0].clientY;
        const dx = x - panLastX;
        const dy = y - panLastY;
        panLastX = x;
        panLastY = y;

        if (!panMoved && Math.hypot(x - panStartX, y - panStartY) > 3) {
          panMoved = true;
          stateRef.current.onUserInteract();
          stateRef.current.onUserDrag();
        }
        panInRotatedSpace(dx, dy);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2 && gestureMode !== 'none') {
        const prevMode = gestureMode;
        gestureMode = 'none';
        anchorLatLng = null;
        if (prevMode === 'rotate') {
          justTwistedAtRef.current = Date.now();
          const mod = ((latestTwistBearing % 360) + 360) % 360;
          const snapped = mod <= 5 || mod >= 355 ? 0 : mod;
          stateRef.current.onEndTwist(snapped);
        } else if (prevMode === 'zoom') {
          if (pinchRafId !== null) {
            cancelAnimationFrame(pinchRafId);
            pinchRafId = null;
          }
          const lMap = map as any;
          if (pinchMoved && pinchLatestCenter) {
            const finalZoom =
              typeof lMap._limitZoom === 'function' ? lMap._limitZoom(pinchLatestZoom) : pinchLatestZoom;
            if (map.options.zoomAnimation && typeof lMap._animateZoom === 'function') {
              lMap._animateZoom(pinchLatestCenter, finalZoom, true, map.options.zoomSnap);
            } else {
              map.setView(pinchLatestCenter, finalZoom, { animate: false });
            }
          }
          pinchMoved = false;
          pinchLatestCenter = null;
          justTwistedAtRef.current = Date.now();
        }
      }
      if (e.touches.length === 0) {
        waitUntilZeroTouches = false;
        panActive = false;
        if (!stateRef.current.isRotated) {
          map.dragging.enable();
        }
      }
    };

    let mousePanActive = false;
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || !stateRef.current.isRotated) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, a, input, form')) return;
      mousePanActive = true;
      panMoved = false;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panLastX = e.clientX;
      panLastY = e.clientY;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!mousePanActive || !stateRef.current.isRotated) return;
      const dx = e.clientX - panLastX;
      const dy = e.clientY - panLastY;
      panLastX = e.clientX;
      panLastY = e.clientY;
      if (!panMoved && Math.hypot(e.clientX - panStartX, e.clientY - panStartY) > 3) {
        panMoved = true;
        stateRef.current.onUserInteract();
        stateRef.current.onUserDrag();
      }
      panInRotatedSpace(dx, dy);
    };

    const onMouseUp = () => {
      mousePanActive = false;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      if (pinchRafId !== null) {
        cancelAnimationFrame(pinchRafId);
        pinchRafId = null;
      }
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [map, shellRef, justTwistedAtRef]);

  return null;
}

export type MapLayerType = 'default' | 'satellite' | 'terrain';

const MAP_TYPE_OPTIONS: {
  id: MapLayerType;
  label: string;
  subtitle: string;
  swatch: string;
  dot: string;
}[] = [
  {
    id: 'default',
    label: 'Default',
    subtitle: 'Streets & roads',
    swatch: 'linear-gradient(135deg, #f8fafc 0%, #e2e8f0 45%, #bae6fd 100%)',
    dot: '#2563eb'
  },
  {
    id: 'satellite',
    label: 'Satellite',
    subtitle: 'Satellite + labels',
    swatch: 'linear-gradient(135deg, #166534 0%, #1e293b 50%, #334155 100%)',
    dot: '#38bdf8'
  },
  {
    id: 'terrain',
    label: 'Terrain',
    subtitle: 'Hills & topology',
    swatch: 'linear-gradient(135deg, #fef3c7 0%, #bbf7d0 50%, #86efac 100%)',
    dot: '#d97706'
  }
];

function normalizeSavedMapLayer(raw: string | null): MapLayerType {
  if (raw === 'satellite' || raw === 'hybrid') return 'satellite';
  if (raw === 'terrain') return 'terrain';
  return 'default';
}

/** Leaflet TileLayer powered by CacheStorage; swaps layers atomically without moving or zooming map. */
function CachedMapTileLayer({ mapLayer }: { mapLayer: MapLayerType }) {
  const map = useMap();
  const prevLayersRef = useRef<L.TileLayer[]>([]);

  useEffect(() => {
    const savedCenter = map.getCenter();
    const savedZoom = map.getZoom();
    const nextLayers: L.TileLayer[] = [];

    if (mapLayer === 'default') {
      nextLayers.push(
        createCachedOsmTileLayer(
          'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
          '&copy; OpenStreetMap contributors'
        )
      );
    } else if (mapLayer === 'satellite') {
      nextLayers.push(
        createCachedOsmTileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          'Tiles &copy; Esri'
        )
      );
      nextLayers.push(
        createCachedOsmTileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
          '',
          { zIndex: 201 }
        )
      );
      nextLayers.push(
        createCachedOsmTileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
          '',
          { zIndex: 202 }
        )
      );
    } else {
      nextLayers.push(
        createCachedOsmTileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
          'Tiles &copy; Esri'
        )
      );
    }

    // Add new layers FIRST so Leaflet never hits an empty layer state or clamps zoom
    nextLayers.forEach((l) => l.addTo(map));

    const oldLayers = prevLayersRef.current;
    prevLayersRef.current = nextLayers;
    oldLayers.forEach((l) => {
      if (map.hasLayer(l)) map.removeLayer(l);
    });

    // Guarantee exact same center & zoom after swap
    if (
      Math.abs(map.getZoom() - savedZoom) > 0.001 ||
      map.getCenter().distanceTo(savedCenter) > 0.5
    ) {
      map.setView(savedCenter, savedZoom, { animate: false });
    }
  }, [map, mapLayer]);

  useEffect(() => {
    return () => {
      prevLayersRef.current.forEach((l) => {
        if (map.hasLayer(l)) map.removeLayer(l);
      });
      prevLayersRef.current = [];
    };
  }, [map]);

  return null;
}

const formatRoutePillDuration = (mins: number) => {
  const m = Math.max(1, Math.round(mins));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} hr` : `${h} hr ${rem}m`;
};

const createAltRouteLabelIcon = (durationMins: number, distanceKm: number) => {
  const dur = formatRoutePillDuration(durationMins);
  return L.divIcon({
    className: 'alt-route-pill-marker',
    html: `
      <div style="transform: translate(-50%, -50%) rotate(var(--map-counter-rot, 0deg)); transition: var(--map-counter-trans, none); width: max-content; background: rgba(255,255,255,0.96); color: #0f172a; border: 1.5px solid #475569; border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 800; line-height: 1.15; white-space: nowrap; box-shadow: 0 4px 12px rgba(0,0,0,0.35); cursor: pointer; pointer-events: auto;">
        <span>${dur}</span>
        <span style="color: #64748b; font-weight: 700; margin-left: 4px; font-size: 10px;">${distanceKm} km</span>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
};

const MEMBER_ROUTE_COLORS = ['#10b981', '#3b82f6', '#eab308', '#ef4444', '#06b6d4', '#ec4899'];

const createMemberRouteLabelIcon = (memberName: string, durationMins: number | undefined, color: string) => {
  const safeName = memberName.replace(/[<>&"']/g, '').trim().split(' ')[0].slice(0, 14) || 'Member';
  const dur = durationMins ? ` • ${formatRoutePillDuration(durationMins)}` : '';
  return L.divIcon({
    className: 'member-route-pill-marker',
    html: `
      <div style="transform: translate(-50%, -50%) rotate(var(--map-counter-rot, 0deg)); transition: var(--map-counter-trans, none); width: max-content; background: rgba(15,23,42,0.92); color: #ffffff; border: 2px solid ${color}; border-radius: 999px; padding: 2px 8px; font-size: 10.5px; font-weight: 800; line-height: 1.2; white-space: nowrap; box-shadow: 0 3px 10px rgba(0,0,0,0.45); pointer-events: auto;">
        <span style="display:inline-block;width:7px;height:7px;border-radius:999px;background:${color};margin-right:5px;vertical-align:middle;"></span>
        <span>${safeName}${dur}</span>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
};

const downsampleRouteCoords = (coords: [number, number][], maxPts = 100): [number, number][] => {
  if (coords.length <= maxPts) return coords;
  const out: [number, number][] = [];
  const step = (coords.length - 1) / (maxPts - 1);
  for (let i = 0; i < maxPts; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  return out;
};

/** Pick the point on an alternate route furthest from the selected route so ETA pills never overlap. */
const findDivergentRoutePoint = (
  altCoords: [number, number][],
  selectedCoords: [number, number][]
): [number, number] => {
  if (altCoords.length === 0) return [0, 0];
  if (selectedCoords.length === 0) return altCoords[Math.floor(altCoords.length / 2)];
  const stepSel = Math.max(1, Math.floor(selectedCoords.length / 30));
  const startIdx = Math.max(1, Math.floor(altCoords.length * 0.2));
  const endIdx = Math.min(altCoords.length - 2, Math.floor(altCoords.length * 0.8));
  const stepAlt = Math.max(1, Math.floor((endIdx - startIdx) / 16));

  let bestPt = altCoords[Math.floor(altCoords.length / 2)];
  let bestMinDist = -1;

  for (let i = startIdx; i <= endIdx; i += stepAlt) {
    const p = altCoords[i];
    let minDist = Infinity;
    for (let j = 0; j < selectedCoords.length; j += stepSel) {
      const q = selectedCoords[j];
      const d = (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]);
      if (d < minDist) minDist = d;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestPt = p;
    }
  }
  return bestPt;
};

const createSettlementLabelIcon = (
  name: string,
  placeType: string,
  mapLayer: MapLayerType
) => {
  const safeName = name.replace(/[<>&"']/g, '').slice(0, 26);
  const dotColor =
    placeType === 'Country'
      ? '#f43f5e'
      : placeType === 'State'
        ? '#a855f7'
        : placeType === 'District'
          ? '#f59e0b'
          : placeType === 'City'
            ? '#6366f1'
            : '#10b981';

  const isDarkBasemap = mapLayer === 'satellite';
  const stylePill = isDarkBasemap
    ? `background: rgba(15,23,42,0.62); border: 1px solid rgba(255,255,255,0.32); color: #ffffff; text-shadow: 0 1px 3px rgba(0,0,0,0.95); box-shadow: 0 2px 8px rgba(0,0,0,0.45);`
    : `background: rgba(255,255,255,0.95); border: 1px solid rgba(15,23,42,0.2); color: #0f172a; box-shadow: 0 2px 6px rgba(0,0,0,0.18);`;
  const fontSize =
    placeType === 'Country'
      ? '12.5px'
      : placeType === 'State'
        ? '12px'
        : placeType === 'City' || placeType === 'District'
          ? '11px'
          : '10.5px';

  return L.divIcon({
    className: 'settlement-label-marker',
    html: `
      <div style="transform: translate(-50%, -50%) rotate(var(--map-counter-rot, 0deg)); transition: var(--map-counter-trans, none); width: max-content; display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px; font-size: ${fontSize}; font-weight: 800; letter-spacing: 0.01em; white-space: nowrap; cursor: pointer; pointer-events: auto; ${stylePill}">
        <span style="width: 6px; height: 6px; border-radius: 999px; background: ${dotColor}; flex-shrink: 0;"></span>
        <span>${safeName}</span>
      </div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
};

/** Tracks viewport center & bbox cleanly and detects manual drag/zoom so GPS never hijacks user view. */
function ViewportObserver({
  onCenterChange,
  onUserDrag,
  onUserInteract,
  padX = 0,
  padY = 0
}: {
  onCenterChange: (center: {
    lat: number;
    lng: number;
    zoom: number;
    south: number;
    west: number;
    north: number;
    east: number;
  }) => void;
  onUserDrag?: () => void;
  onUserInteract?: () => void;
  padX?: number;
  padY?: number;
}) {
  const padRef = useRef({ padX, padY });
  padRef.current = { padX, padY };

  const emitBounds = (m: L.Map) => {
    const c = m.getCenter();
    const sz = m.getSize();
    const { padX: px, padY: py } = padRef.current;
    let south: number;
    let west: number;
    let north: number;
    let east: number;
    if (sz.x > px * 2 + 40 && sz.y > py * 2 + 40) {
      const sw = m.containerPointToLatLng([px, sz.y - py]);
      const ne = m.containerPointToLatLng([sz.x - px, py]);
      south = Math.min(sw.lat, ne.lat);
      north = Math.max(sw.lat, ne.lat);
      west = Math.min(sw.lng, ne.lng);
      east = Math.max(sw.lng, ne.lng);
    } else {
      const b = m.getBounds();
      south = b.getSouth();
      west = b.getWest();
      north = b.getNorth();
      east = b.getEast();
    }
    onCenterChange({
      lat: c.lat,
      lng: c.lng,
      zoom: m.getZoom(),
      south,
      west,
      north,
      east
    });
  };

  const map = useMapEvents({
    moveend() {
      emitBounds(map);
    },
    dragstart() {
      onUserInteract?.();
      onUserDrag?.();
    },
    zoomstart() {
      onUserInteract?.();
    }
  });

  useEffect(() => {
    const t = setTimeout(() => emitBounds(map), 180);
    return () => clearTimeout(t);
  }, [map]);

  return null;
}

function MapRecenter({
  userLocation,
  searchedLocation,
  recenterTarget,
  compassFollow,
  locationMode = 'free',
  isNavigating = false,
  activeCanvasW,
  activeCanvasH,
  isVisible = true
}: {
  userLocation?: { lat: number; lng: number } | null;
  searchedLocation?: { lat: number; lng: number; name?: string } | null;
  recenterTarget?: { lat: number; lng: number; seq: number } | null;
  compassFollow?: boolean;
  locationMode?: 'free' | 'centered' | 'compass';
  isNavigating?: boolean;
  activeCanvasW?: number;
  activeCanvasH?: number;
  isVisible?: boolean;
}) {
  const map = useMap();
  const hasCenteredInitialRef = useRef(false);
  const lastSearchKeyRef = useRef<string>('');
  const lastSeqRef = useRef<number>(0);

  // If the user pans or zooms before the first GPS tick arrives, never hijack their view later
  useMapEvents({
    dragstart() {
      hasCenteredInitialRef.current = true;
    },
    zoomstart() {
      hasCenteredInitialRef.current = true;
    }
  });

  // Synchronously keep the center geo-coordinate locked to screen center when the rotated canvas expands/shrinks
  useLayoutEffect(() => {
    map.invalidateSize({ animate: false, pan: true });
  }, [activeCanvasW, activeCanvasH, map]);

  useEffect(() => {
    if (!isVisible) return;
    const sync = () => map.invalidateSize({ animate: false, pan: true });
    sync();
    const t = setTimeout(sync, 120);
    return () => clearTimeout(t);
  }, [isVisible, map]);

  useEffect(() => {
    const container = map.getContainer();
    const syncSize = () => map.invalidateSize({ animate: false, pan: true });
    syncSize();
    const t1 = setTimeout(syncSize, 150);
    const t2 = setTimeout(syncSize, 500);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      observer = new ResizeObserver(() => syncSize());
      observer.observe(container);
    }

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      observer?.disconnect();
    };
  }, [map]);

  useEffect(() => {
    if (recenterTarget && recenterTarget.seq !== lastSeqRef.current) {
      lastSeqRef.current = recenterTarget.seq;
      hasCenteredInitialRef.current = true;
      map.invalidateSize({ animate: false, pan: true });
      map.flyTo([recenterTarget.lat, recenterTarget.lng], Math.max(map.getZoom(), 16), { duration: 0.7 });
      return;
    }

    if (searchedLocation) {
      const key = `${searchedLocation.lat},${searchedLocation.lng},${searchedLocation.name}`;
      if (key !== lastSearchKeyRef.current) {
        lastSearchKeyRef.current = key;
        hasCenteredInitialRef.current = true;
        map.invalidateSize({ animate: false, pan: true });
        map.flyTo([searchedLocation.lat, searchedLocation.lng], 15, { duration: 0.7 });
        return;
      }
    }

    if (isNavigating && compassFollow && userLocation) {
      map.panTo([userLocation.lat, userLocation.lng], { animate: true });
      return;
    }

    if (!isNavigating && (locationMode === 'centered' || locationMode === 'compass') && userLocation) {
      map.panTo([userLocation.lat, userLocation.lng], { animate: true });
      return;
    }

    if (!searchedLocation && userLocation && !hasCenteredInitialRef.current) {
      hasCenteredInitialRef.current = true;
      map.invalidateSize({ animate: false, pan: true });
      map.flyTo([userLocation.lat, userLocation.lng], 16, { duration: 0.8 });
    }
  }, [
    userLocation?.lat,
    userLocation?.lng,
    searchedLocation?.lat,
    searchedLocation?.lng,
    searchedLocation?.name,
    recenterTarget?.seq,
    recenterTarget?.lat,
    recenterTarget?.lng,
    compassFollow,
    locationMode,
    isNavigating,
    map
  ]);

  return null;
}

/** Smoothly frames an administrative boundary polygon ONCE right above the Peek Bottom Sheet. */
function BoundaryFitBounds({
  bounds,
  fitSeq,
  padX = 0,
  padY = 0
}: {
  bounds: [[number, number], [number, number]] | null;
  fitSeq: number;
  padX?: number;
  padY?: number;
}) {
  const map = useMap();
  const lastFitSeqRef = useRef(0);

  useEffect(() => {
    if (!bounds || fitSeq <= 0 || fitSeq === lastFitSeqRef.current) return;
    lastFitSeqRef.current = fitSeq;
    map.invalidateSize({ animate: false, pan: false });
    map.fitBounds(bounds, {
      paddingTopLeft: [28 + padX, 76 + padY],
      paddingBottomRight: [28 + padX, 220 + padY],
      maxZoom: 15,
      animate: true,
      duration: 0.45
    });
  }, [bounds, fitSeq, padX, padY, map]);

  return null;
}

function MapFitBounds({
  bounds,
  routeKey,
  isDirectionsMode = false,
  isNavigating = false,
  isVisible = true,
  overviewSeq = 0,
  padX = 0,
  padY = 0
}: {
  bounds: L.LatLngBoundsExpression | null;
  routeKey: string;
  isDirectionsMode?: boolean;
  isNavigating?: boolean;
  isVisible?: boolean;
  overviewSeq?: number;
  padX?: number;
  padY?: number;
}) {
  const map = useMap();
  const lastFittedKeyRef = useRef<string>('');
  const lastOverviewSeqRef = useRef<number>(overviewSeq);

  useEffect(() => {
    const overviewRequested = overviewSeq !== lastOverviewSeqRef.current;
    if (isVisible) {
      lastOverviewSeqRef.current = overviewSeq;
    }

    if (!isVisible) {
      return;
    }

    if (isNavigating && !overviewRequested) {
      return;
    }

    if (bounds && routeKey && (routeKey !== lastFittedKeyRef.current || overviewRequested)) {
      lastFittedKeyRef.current = routeKey;
      map.invalidateSize({ animate: false, pan: false });
      if (isDirectionsMode) {
        map.fitBounds(bounds, {
          paddingTopLeft: [40 + padX, 130 + padY],
          paddingBottomRight: [40 + padX, 225 + padY],
          maxZoom: 15
        });
      } else {
        map.fitBounds(bounds, { padding: [60 + padX, 60 + padY], maxZoom: 15 });
      }
    }
    if (!routeKey) {
      lastFittedKeyRef.current = '';
    }
  }, [bounds, routeKey, isDirectionsMode, isNavigating, isVisible, overviewSeq, padX, padY, map]);

  return null;
}

function buildSpeedSegmentsFromOsrm(coords: [number, number][], legs: any[]): SpeedSegment[] {
  const speeds: number[] = [];
  if (Array.isArray(legs)) {
    legs.forEach((leg) => {
      if (Array.isArray(leg?.annotation?.speed)) {
        speeds.push(...leg.annotation.speed);
      }
    });
  }
  if (speeds.length === 0 || coords.length < 2) {
    return coords.length > 1 ? [{ positions: coords, color: '#3b82f6' }] : [];
  }

  const bucketColor = (mps: number) => {
    const kmh = mps * 3.6;
    if (kmh < 22) return '#ef4444'; // Heavy / slow urban zone
    if (kmh < 45) return '#f59e0b'; // Moderate flow
    return '#10b981'; // Free-flowing road
  };

  const segments: SpeedSegment[] = [];
  let curColor = bucketColor(speeds[0]);
  let curPts: [number, number][] = [coords[0], coords[1]];

  for (let i = 1; i < coords.length - 1; i++) {
    const nextColor = bucketColor(speeds[Math.min(i, speeds.length - 1)] ?? 12);
    if (nextColor === curColor) {
      curPts.push(coords[i + 1]);
    } else {
      segments.push({ positions: curPts, color: curColor });
      curColor = nextColor;
      curPts = [coords[i], coords[i + 1]];
    }
  }
  segments.push({ positions: curPts, color: curColor });
  return segments;
}

interface MapViewProps {
  userLocation?: { lat: number; lng: number } | null;
  userAccuracy?: number | null;
  userSpeed?: number;
  userHeading?: number | null;
  batteryLevel?: number;
  currentUser?: User | null;
  defaultAvoidTolls?: boolean;
  destination?: { lat: number; lng: number; name: string };
  hasActiveTrip?: boolean;
  isKeyboardOpen?: boolean;
  groupMembers?: TripMember[];
  liveFriends?: LiveFriend[];
  locationAlarms?: LocationAlarm[];
  friendZones?: FriendZone[];
  places?: Place[];
  stops?: TripStop[];
  meetingPointSuggestion?: MeetingPoint | null;
  activePitStop?: PitStopAlert | null;
  externalFocusTarget?: { lat: number; lng: number; seq: number } | null;
  externalStopRequest?: { name: string; lat: number; lng: number; seq: number } | null;
  externalDirectionsRequest?: {
    origin?: { lat: number; lng: number; name: string } | null;
    destination: { lat: number; lng: number; name: string };
    seq: number;
    isGroupTrip?: boolean;
  } | null;
  onSendPitStop?: (type: PitStopType) => void;
  onShareSelectedRoute?: (route: MemberSelectedRoute | null) => void;
  isVisible?: boolean;
  onDirectionsModeChange?: (active: boolean) => void;
  onNavigationModeChange?: (navigating: boolean) => void;
  onActivityStatusChange?: (activity: FriendActivityState) => void;
  hasActiveLiveShare?: boolean;
  onOpenLiveShare?: () => void;
  safeCheckIn?: SafeCheckInSession | null;
  onOpenSafeRide?: () => void;
  onRideRecorded?: (record: RideLogRecord) => void;
  onNavMetricsChange?: (metrics: {
    headingDeg: number | null;
    etaMins: number | null;
    distanceKm: number | null;
    routeCoords: [number, number][] | null;
  }) => void;
  onOpenAlarmModal?: (target?: { name: string; lat: number; lng: number } | null) => void;
  onOpenChat?: () => void;
  onCallMember?: (member: TripMember, callType: 'voice' | 'video') => void;
  onSelectPlaceToNavigate?: (place: { lat: number; lng: number; name: string }) => void;
  onUpdateUserLocation?: (loc: { lat: number; lng: number }) => void;
  onAddStop?: (place: Place) => void;
  onAcceptMeetingPoint?: (mp: MeetingPoint) => void;
}

export const MapView: React.FC<MapViewProps> = ({
  userLocation,
  userAccuracy = null,
  userSpeed = 0,
  userHeading = null,
  batteryLevel = 100,
  currentUser = null,
  defaultAvoidTolls = false,
  hasActiveTrip = false,
  isKeyboardOpen = false,
  groupMembers = [],
  liveFriends = [],
  locationAlarms = [],
  friendZones = [],
  places = [],
  stops = [],
  meetingPointSuggestion,
  activePitStop = null,
  externalFocusTarget = null,
  externalStopRequest = null,
  externalDirectionsRequest = null,
  onSendPitStop,
  onShareSelectedRoute,
  isVisible = true,
  onDirectionsModeChange,
  onNavigationModeChange,
  onActivityStatusChange,
  hasActiveLiveShare = false,
  onOpenLiveShare,
  safeCheckIn = null,
  onOpenSafeRide,
  onRideRecorded,
  onNavMetricsChange,
  onOpenAlarmModal,
  onOpenChat,
  onCallMember,
  onSelectPlaceToNavigate,
  onUpdateUserLocation,
  onAddStop,
  onAcceptMeetingPoint
}) => {
  const [travelMode, setTravelMode] = useState<MapTravelMode>('driving');
  const [avoidTolls, setAvoidTolls] = useState<boolean>(defaultAvoidTolls);
  const [searchQuery, setSearchQuery] = useState('');
  const [mapLayer, setMapLayer] = useState<MapLayerType>(() => {
    try {
      return normalizeSavedMapLayer(localStorage.getItem('tripsync_map_layer'));
    } catch {
      return 'default';
    }
  });
  const [showMapLayerMenu, setShowMapLayerMenu] = useState(false);
  const layerMenuRef = useRef<HTMLDivElement | null>(null);

  const storageUserId = currentUser?.id || 'guest';
  const [parkedSpot, setParkedSpot] = useState<ParkedVehicleSpot | null>(() => getParkedSpot(storageUserId));
  const [breadcrumbTrail, setBreadcrumbTrail] = useState<BreadcrumbTrailState | null>(() =>
    getBreadcrumbTrail(storageUserId)
  );
  const [parkingModalState, setParkingModalState] = useState<{ open: boolean; tab: 'parking' | 'trail' }>({
    open: false,
    tab: 'parking'
  });
  const [offlineCompassTarget, setOfflineCompassTarget] = useState<{
    name: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [roadAlerts, setRoadAlerts] = useState<RoadAlert[]>([]);
  const [roadAlertModalState, setRoadAlertModalState] = useState<{
    open: boolean;
    alert: RoadAlert | null;
  }>({ open: false, alert: null });
  const [isSubmittingRoadAlert, setIsSubmittingRoadAlert] = useState(false);
  const [routeWeatherPoints, setRouteWeatherPoints] = useState<RouteWeatherCheckpoint[]>([]);
  const announcedRoadAlertIdsRef = useRef<Set<string>>(new Set());
  const [safeNowMs, setSafeNowMs] = useState(() => Date.now());
  const [commutePlaces, setCommutePlaces] = useState<CommuteMap>(() => getSavedCommutePlaces(storageUserId));
  const [commuteEtas, setCommuteEtas] = useState<Partial<Record<CommuteSlotKey, CommuteLiveEta>>>({});
  const [isCommuteModalOpen, setIsCommuteModalOpen] = useState(false);

  useEffect(() => {
    setCommutePlaces(getSavedCommutePlaces(storageUserId));
  }, [storageUserId]);

  useEffect(() => {
    if (!userLocation || !isVisible) return;
    const saved = (Object.values(commutePlaces) as CommutePlace[]).filter(Boolean);
    if (saved.length === 0) {
      setCommuteEtas({});
      return;
    }
    let cancelled = false;
    Promise.all(
      saved.map(async (pl) => {
        const eta = await fetchCommuteLiveEta(userLocation, pl);
        return eta ? ([pl.slot, eta] as const) : null;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Partial<Record<CommuteSlotKey, CommuteLiveEta>> = {};
      entries.forEach((entry) => {
        if (entry) next[entry[0]] = entry[1];
      });
      setCommuteEtas(next);
    });
    return () => {
      cancelled = true;
    };
  }, [commutePlaces, userLocation?.lat, userLocation?.lng, isVisible]);

  useEffect(() => {
    if (!safeCheckIn) return;
    setSafeNowMs(Date.now());
    const t = setInterval(() => setSafeNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [safeCheckIn]);

  // Fetch & realtime sync Waze-style crowdsourced road alerts
  useEffect(() => {
    let disposed = false;
    const loadAlerts = async () => {
      try {
        const res = await api.get('/road-alerts', {
          params: userLocation
            ? { lat: userLocation.lat, lng: userLocation.lng, radiusKm: 180 }
            : {}
        });
        if (!disposed && Array.isArray(res.data?.alerts)) {
          setRoadAlerts(res.data.alerts);
        }
      } catch {}
    };
    loadAlerts();
    const timer = setInterval(loadAlerts, 180000);

    const socket = getSocket();
    const onCreated = (alertObj: RoadAlert) => {
      if (!alertObj?.id) return;
      setRoadAlerts((prev) => {
        const filtered = prev.filter((a) => a.id !== alertObj.id);
        return [alertObj, ...filtered].slice(0, 150);
      });
    };
    const onUpdated = (alertObj: RoadAlert) => {
      if (!alertObj?.id) return;
      setRoadAlerts((prev) => prev.map((a) => (a.id === alertObj.id ? alertObj : a)));
      setRoadAlertModalState((prev) =>
        prev.alert?.id === alertObj.id ? { ...prev, alert: alertObj } : prev
      );
    };
    const onRemoved = (payload: { id?: string }) => {
      if (!payload?.id) return;
      setRoadAlerts((prev) => prev.filter((a) => a.id !== payload.id));
      setRoadAlertModalState((prev) =>
        prev.alert?.id === payload.id ? { open: false, alert: null } : prev
      );
    };

    socket.on('road-alert-created', onCreated);
    socket.on('road-alert-updated', onUpdated);
    socket.on('road-alert-removed', onRemoved);

    return () => {
      disposed = true;
      clearInterval(timer);
      socket.off('road-alert-created', onCreated);
      socket.off('road-alert-updated', onUpdated);
      socket.off('road-alert-removed', onRemoved);
    };
  }, [Boolean(userLocation)]);

  const handlePublishRoadAlert = async (type: RoadAlertType, note: string) => {
    const targetPt = userLocation || (viewportCenter ? { lat: viewportCenter.lat, lng: viewportCenter.lng } : null);
    if (!targetPt) return;
    setIsSubmittingRoadAlert(true);
    try {
      const res = await api.post('/road-alerts', {
        type,
        lat: targetPt.lat,
        lng: targetPt.lng,
        reporterId: currentUser?.id || 'rider',
        reporterName: currentUser?.name || 'Rider',
        note
      });
      if (res.data?.alert) {
        announcedRoadAlertIdsRef.current.add(res.data.alert.id);
        setRoadAlerts((prev) => [res.data.alert, ...prev.filter((a) => a.id !== res.data.alert.id)]);
      }
      setRoadAlertModalState({ open: false, alert: null });
      showRouteNotice(`${ROAD_ALERT_META[type].emoji} Road alert shared with riders`);
    } catch {
      alert('Could not publish road alert. Check internet connection.');
    } finally {
      setIsSubmittingRoadAlert(false);
    }
  };

  const handleVoteRoadAlert = async (alertId: string, action: 'confirm' | 'clear') => {
    setIsSubmittingRoadAlert(true);
    try {
      const res = await api.post(`/road-alerts/${alertId}/vote`, {
        action,
        userId: currentUser?.id || 'rider'
      });
      if (res.data?.removed) {
        setRoadAlerts((prev) => prev.filter((a) => a.id !== alertId));
        setRoadAlertModalState({ open: false, alert: null });
      } else if (res.data?.alert) {
        setRoadAlerts((prev) => prev.map((a) => (a.id === alertId ? res.data.alert : a)));
        setRoadAlertModalState({ open: false, alert: null });
      }
    } catch {
      alert('Failed to update alert status.');
    } finally {
      setIsSubmittingRoadAlert(false);
    }
  };

  useEffect(() => {
    setParkedSpot(getParkedSpot(storageUserId));
    setBreadcrumbTrail(getBreadcrumbTrail(storageUserId));
  }, [storageUserId]);

  useEffect(() => {
    saveParkedSpot(storageUserId, parkedSpot);
  }, [storageUserId, parkedSpot]);

  useEffect(() => {
    saveBreadcrumbTrail(storageUserId, breadcrumbTrail);
  }, [storageUserId, breadcrumbTrail]);

  // Offline GPS Breadcrumb Recorder: logs a point every >= 12m movement (zero internet needed)
  useEffect(() => {
    if (!userLocation) return;
    setBreadcrumbTrail((prev) => {
      if (!prev || !prev.isRecording) return prev;
      const lastPt = prev.points[prev.points.length - 1];
      if (lastPt) {
        const movedM = getDistanceKm(lastPt.lat, lastPt.lng, userLocation.lat, userLocation.lng) * 1000;
        if (movedM < 12) return prev;
      }
      const nextPoints = [
        ...prev.points.slice(-2499),
        { lat: userLocation.lat, lng: userLocation.lng, ts: Date.now() }
      ];
      return { ...prev, points: nextPoints };
    });
  }, [userLocation?.lat, userLocation?.lng]);

  useEffect(() => {
    try {
      localStorage.setItem('tripsync_map_layer', mapLayer);
    } catch {}
  }, [mapLayer]);

  useEffect(() => {
    if (!showMapLayerMenu) return;
    const handleOutside = (e: PointerEvent) => {
      if (layerMenuRef.current && !layerMenuRef.current.contains(e.target as Node)) {
        setShowMapLayerMenu(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [showMapLayerMenu]);
  const [isNavigating, setIsNavigating] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showAlongRouteDrawer, setShowAlongRouteDrawer] = useState(false);

  // Advanced Google-Maps-Style Layers & Feature States
  const [showTrafficLayer, setShowTrafficLayer] = useState(true);
  const [show3DBuildings, setShow3DBuildings] = useState(false);
  const [buildings, setBuildings] = useState<OsmBuilding[]>([]);
  const [showNearbyBar, setShowNearbyBar] = useState(false);
  const [selectedNearbyCategory, setSelectedNearbyCategory] = useState<string | null>(null);
  const [osmPlaces, setOsmPlaces] = useState<RichPlace[]>([]);
  const [signalMarkers, setSignalMarkers] = useState<RichPlace[]>([]);
  const [isLoadingNearby, setIsLoadingNearby] = useState(false);
  const [transitStops, setTransitStops] = useState<TransitStop[]>([]);

  // Compass / 3-Stage Location Follow & Free 2-Finger 360° Map Rotation
  const [locationMode, setLocationMode] = useState<'free' | 'centered' | 'compass'>('free');
  const wasCenteredBeforeCompassRef = useRef(false);
  const [compassFollow, setCompassFollow] = useState(false);
  const [manualBearing, setManualBearing] = useState<number>(0);
  const [isTwistingMap, setIsTwistingMap] = useState(false);
  const justTwistedAtRef = useRef(0);
  const [deviceCompass, setDeviceCompass] = useState<number | null>(null);
  const mapShellRef = useRef<HTMLDivElement | null>(null);
  const [shellSize, setShellSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth || 400 : 400,
    h: typeof window !== 'undefined' ? window.innerHeight || 700 : 700
  }));

  useEffect(() => {
    const el = mapShellRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 20 && h > 20) {
        setShellSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Oversized square diagonal size used ONLY while rotated so North-Up mode renders 40-50% fewer tiles
  const canvasSize = Math.ceil(Math.hypot(shellSize.w, shellSize.h)) + 16;

  const smoothBearingRef = useRef<number>(0);

  // Modals: Street View Photos, Offline Maps, Rich Place Details
  const [streetViewTarget, setStreetViewTarget] = useState<{ lat: number; lng: number; name: string } | null>(null);
  const [showOfflineModal, setShowOfflineModal] = useState(false);
  const [selectedPlaceDetail, setSelectedPlaceDetail] = useState<RichPlace | null>(null);
  const [boundaryFitSeq, setBoundaryFitSeq] = useState(0);
  const [droppedPin, setDroppedPin] = useState<{ lat: number; lng: number } | null>(null);
  const [userPins, setUserPins] = useState<UserPlacePin[]>(() =>
    currentUser?.id ? getLocalUserPlacePins(currentUser.id) : []
  );
  const inspectReqIdRef = useRef(0);

  // Sync saved & labeled pins from server + localStorage
  useEffect(() => {
    if (!currentUser?.id) return;
    const localPins = getLocalUserPlacePins(currentUser.id);
    setUserPins(localPins);
    let cancelled = false;
    api
      .get(`/places/user-pins/${encodeURIComponent(currentUser.id)}`)
      .then((res) => {
        if (cancelled) return;
        const serverPins: UserPlacePin[] = Array.isArray(res.data?.pins) ? res.data.pins : [];
        const merged = mergeUserPlacePins(serverPins, localPins);
        setUserPins(merged);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  const handleUpdateUserPin = (nextPin: UserPlacePin) => {
    if (!currentUser?.id) return;
    saveLocalUserPlacePin(currentUser.id, nextPin);
    setUserPins((prev) => {
      const rest = prev.filter((p) => p.placeId !== nextPin.placeId);
      return nextPin.isSaved || nextPin.customLabel.trim() ? [nextPin, ...rest] : rest;
    });
    setSelectedPlaceDetail((cur) =>
      cur && cur.id === nextPin.placeId
        ? { ...cur, isSaved: nextPin.isSaved, customLabel: nextPin.customLabel }
        : cur
    );
  };

  const handleInspectPoint = async (
    lat: number,
    lng: number,
    hintName?: string,
    zoomLevel?: number,
    exactPlaceType?: string
  ) => {
    const reqId = ++inspectReqIdRef.current;
    const fallbackId = `pin-${lat.toFixed(4)}-${lng.toFixed(4)}`;
    const isRegionTarget = Boolean(exactPlaceType);
    const cacheParams = { lat, lng, name: hintName, zoom: zoomLevel, placeType: exactPlaceType };

    const cachedPlace = getCachedInspectedPlace(cacheParams);
    if (cachedPlace) {
      const existingPin = userPins.find((p) => p.placeId === cachedPlace.id);
      if (cachedPlace.boundaryBounds) {
        setBoundaryFitSeq((s) => s + 1);
      }
      if (cachedPlace.isRegion && cachedPlace.boundaryPolygons?.length) {
        setDroppedPin(null);
      } else {
        setDroppedPin({ lat: cachedPlace.lat, lng: cachedPlace.lng });
      }
      setSelectedPlaceDetail({
        ...cachedPlace,
        isSaved: existingPin?.isSaved ?? cachedPlace.isSaved ?? false,
        customLabel: existingPin?.customLabel ?? cachedPlace.customLabel ?? '',
        isLoading: false
      });
      return;
    }

    if (isRegionTarget) {
      setDroppedPin(null);
    } else {
      setDroppedPin({ lat, lng });
    }
    setSelectedPlaceDetail({
      id: fallbackId,
      name: hintName || (isRegionTarget ? 'Loading area details...' : 'Inspecting location...'),
      category: exactPlaceType ? exactPlaceType.toLowerCase() : 'place',
      lat,
      lng,
      address: '',
      rating: null,
      price_level: null,
      amenities: [],
      isLoading: true,
      isDroppedPin: !isRegionTarget,
      isRegion: isRegionTarget,
      placeType: exactPlaceType
    });

    try {
      const res = await api.get('/places/inspect-point', {
        params: {
          lat,
          lng,
          name: hintName || undefined,
          zoom: zoomLevel != null ? Math.round(zoomLevel * 10) / 10 : undefined,
          placeType: exactPlaceType || undefined,
          userId: currentUser?.id || undefined
        },
        timeout: 9500
      });
      if (reqId !== inspectReqIdRef.current) return;
      if (res.data?.place) {
        const fetchedPlace: RichPlace = res.data.place;
        saveInspectedPlaceToCache(cacheParams, fetchedPlace);
        if (fetchedPlace.boundaryBounds) {
          setBoundaryFitSeq((s) => s + 1);
        }
        if (fetchedPlace.isRegion && fetchedPlace.boundaryPolygons?.length) {
          setDroppedPin(null);
        } else {
          setDroppedPin({ lat: fetchedPlace.lat, lng: fetchedPlace.lng });
        }
        setSelectedPlaceDetail({ ...fetchedPlace, isLoading: false });
        return;
      }
    } catch {}

    // Offline / cold-start fallback using real Nominatim reverse geocode (zero fake ratings/hours)
    const nomZoom = exactPlaceType
      ? exactPlaceType === 'State'
        ? 5
        : exactPlaceType === 'District'
          ? 8
          : exactPlaceType === 'City' || exactPlaceType === 'Town'
            ? 10
            : 14
      : 18;
    const revAddr = await reverseGeocode(lat, lng, nomZoom);
    if (reqId !== inspectReqIdRef.current) return;
    const existingPin = userPins.find((p) => p.placeId === fallbackId);
    setSelectedPlaceDetail({
      id: fallbackId,
      name: hintName || revAddr.split(',')[0] || `Dropped Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
      category: exactPlaceType ? exactPlaceType.toLowerCase() : 'place',
      lat,
      lng,
      address: revAddr,
      rating: null,
      reviewCount: 0,
      price_level: null,
      amenities: [],
      aboutTags: [],
      isLoading: false,
      isDroppedPin: !isRegionTarget,
      isRegion: isRegionTarget,
      placeType: exactPlaceType,
      isSaved: existingPin?.isSaved || false,
      customLabel: existingPin?.customLabel || ''
    });
  };

  // Viewport tracking for zoom-adaptive clickable settlement labels / 3D buildings / Nearby / Offline downloads
  const [viewportCenter, setViewportCenter] = useState<{
    lat: number;
    lng: number;
    zoom: number;
    south: number;
    west: number;
    north: number;
    east: number;
  } | null>(null);
  const [viewportLabels, setViewportLabels] = useState<
    { id: string; name: string; placeType: string; lat: number; lng: number }[]
  >([]);
  const labelsReqIdRef = useRef(0);

  // Real Geocoding Search States
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodeCandidate[]>([]);
  const [searchedLocation, setSearchedLocation] = useState<{ lat: number; lng: number; name: string } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchDebounceRef = useRef<any>(null);
  const latestSearchIdRef = useRef(0);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const voiceStopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
    };
  }, []);

  const handleToggleVoiceSearch = () => {
    if (isListeningVoice) {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      setIsListeningVoice(false);
      return;
    }
    if (!isVoiceSearchSupported()) {
      alert('Voice search is not supported on this device browser.');
      return;
    }
    setIsListeningVoice(true);
    voiceStopRef.current = startVoiceSearch({
      onResult: (transcript) => {
        setSearchQuery(transcript);
        handleSearchInputChange(transcript);
      },
      onError: (msg) => alert(msg),
      onEnd: () => {
        voiceStopRef.current = null;
        setIsListeningVoice(false);
      }
    });
  };

  // Current Location Geolocation State
  const [isLocating, setIsLocating] = useState(false);
  const [recenterTarget, setRecenterTarget] = useState<{ lat: number; lng: number; seq: number } | null>(null);
  const userInteractSeqRef = useRef(0);

  // Direction Button Modal Overlay State
  const [showDirectionModal, setShowDirectionModal] = useState(false);

  // Search History
  const [searchHistory, setSearchHistory] = useState<{ name: string; address: string; lat: number; lng: number }[]>(() => {
    try {
      const saved = localStorage.getItem('tripsync_search_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const addToSearchHistory = (place: { name: string; address?: string; lat: number; lng: number }) => {
    setSearchHistory((prev) => {
      const cleanName = place.name.split(',')[0].trim();
      const filtered = prev.filter((item) => item.name.toLowerCase() !== cleanName.toLowerCase());
      const updated = [
        { name: cleanName, address: place.address || place.name, lat: place.lat, lng: place.lng },
        ...filtered
      ].slice(0, 10);
      try {
        localStorage.setItem('tripsync_search_history', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Multi-Route & Turn-by-Turn Navigation States
  const [isDirectionsMode, setIsDirectionsMode] = useState(false);
  const [isGroupTripRoute, setIsGroupTripRoute] = useState(false);
  const [routeOrigin, setRouteOrigin] = useState<RoutePoint | null>(null);
  const [routeStops, setRouteStops] = useState<RoutePoint[]>([]);
  const [modeEtas, setModeEtas] = useState<Partial<Record<MapTravelMode, number>>>({});
  const [routeDestination, setRouteDestination] = useState<{ lat: number; lng: number; name: string } | null>(null);

  useEffect(() => {
    if (!isVisible || isDirectionsMode || isNavigating || !viewportCenter) {
      return;
    }
    if (viewportCenter.zoom > 15.5) {
      setViewportLabels([]);
      return;
    }

    const { south, west, north, east, zoom } = viewportCenter;
    const cached = getCachedViewportLabels(south, west, north, east, zoom);
    if (cached.labels.length > 0 || cached.isAreaCached) {
      setViewportLabels(cached.labels);
    }
    if (cached.isAreaCached) {
      return;
    }

    const reqId = ++labelsReqIdRef.current;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/places/viewport-labels', {
          params: {
            south,
            west,
            north,
            east,
            zoom: Math.round(zoom * 10) / 10
          },
          timeout: 6500
        });
        if (reqId !== labelsReqIdRef.current) return;
        if (Array.isArray(res.data?.labels)) {
          saveViewportLabelsToCache(south, west, north, east, zoom, res.data.labels);
          const merged = getCachedViewportLabels(south, west, north, east, zoom);
          setViewportLabels(merged.labels.length > 0 ? merged.labels : res.data.labels);
        }
      } catch {
        // Keep last valid / cached labels if request times out transiently
      }
    }, 320);

    return () => clearTimeout(timer);
  }, [
    isVisible,
    isDirectionsMode,
    isNavigating,
    viewportCenter?.south,
    viewportCenter?.west,
    viewportCenter?.north,
    viewportCenter?.east,
    viewportCenter?.zoom
  ]);

  const activeDestination = routeDestination;
  const activeDestinationName = activeDestination?.name;

  const rideTrackerRef = useRef<{
    active: boolean;
    startedAtMs: number;
    lastLat: number | null;
    lastLng: number | null;
    distanceKm: number;
    speedSum: number;
    speedCount: number;
    topSpeed: number;
    destinationName: string;
    travelMode: MapTravelMode;
    kind: 'solo' | 'group' | 'commute';
  }>({
    active: false,
    startedAtMs: 0,
    lastLat: null,
    lastLng: null,
    distanceKm: 0,
    speedSum: 0,
    speedCount: 0,
    topSpeed: 0,
    destinationName: '',
    travelMode: 'driving',
    kind: 'solo'
  });

  // Start / Finish automatic ride odometer tracking whenever Turn-by-Turn navigation starts or ends
  useEffect(() => {
    if (isNavigating && activeDestination) {
      if (!rideTrackerRef.current.active) {
        const savedCommutes = (Object.values(commutePlaces) as CommutePlace[]).filter(Boolean);
        const isCommuteDest = savedCommutes.some(
          (pl) => getDistanceKm(pl.lat, pl.lng, activeDestination.lat, activeDestination.lng) <= 0.35
        );
        const rideKind: 'solo' | 'group' | 'commute' = isCommuteDest
          ? 'commute'
          : hasActiveTrip && isGroupTripRoute
            ? 'group'
            : 'solo';
        rideTrackerRef.current = {
          active: true,
          startedAtMs: Date.now(),
          lastLat: userLocation?.lat ?? null,
          lastLng: userLocation?.lng ?? null,
          distanceKm: 0,
          speedSum: 0,
          speedCount: 0,
          topSpeed: 0,
          destinationName: activeDestination.name,
          travelMode,
          kind: rideKind
        };
      }
      return;
    }

    const t = rideTrackerRef.current;
    if (t.active) {
      t.active = false;
      const dist = Math.round(t.distanceKm * 100) / 100;
      if (dist >= 0.05) {
        const durMins = Math.max(1, Math.round((Date.now() - t.startedAtMs) / 60000));
        const avgKmh =
          t.speedCount > 0 ? t.speedSum / t.speedCount : dist / Math.max(0.02, durMins / 60);
        onRideRecorded?.({
          id: `ride-${t.startedAtMs}`,
          kind: t.kind,
          destinationName: t.destinationName,
          cityTag: extractCityTag(t.destinationName),
          travelMode: t.travelMode,
          distanceKm: Math.round(dist * 10) / 10,
          durationMins: durMins,
          avgSpeedKmh: Math.round(avgKmh * 10) / 10,
          topSpeedKmh: Math.round(t.topSpeed),
          startedAt: new Date(t.startedAtMs).toISOString(),
          endedAt: new Date().toISOString()
        });
      }
    }
  }, [isNavigating]);

  // Accumulate live distance & speed samples during navigation
  useEffect(() => {
    const t = rideTrackerRef.current;
    if (!isNavigating || !t.active || !userLocation) return;
    if (t.lastLat != null && t.lastLng != null) {
      const segKm = getDistanceKm(t.lastLat, t.lastLng, userLocation.lat, userLocation.lng);
      if (segKm >= 0.008 && segKm <= 5) {
        t.distanceKm += segKm;
      }
    }
    t.lastLat = userLocation.lat;
    t.lastLng = userLocation.lng;
    const spd = Number(userSpeed || 0);
    if (Number.isFinite(spd) && spd >= 2 && spd < 240) {
      t.speedSum += spd;
      t.speedCount += 1;
      if (spd > t.topSpeed) t.topSpeed = spd;
    }
  }, [isNavigating, userLocation?.lat, userLocation?.lng, userSpeed]);
  const effectiveOrigin: RoutePoint | null =
    routeOrigin || (userLocation ? { lat: userLocation.lat, lng: userLocation.lng, name: 'Your location' } : null);
  const routeStopsKey = routeStops.map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join('|');

  // Stabilized GPS anchor so 2-5s GPS drift never re-fetches OSRM or hijacks user zoom
  const [gpsRouteAnchor, setGpsRouteAnchor] = useState<{ lat: number; lng: number } | null>(
    userLocation ? { lat: userLocation.lat, lng: userLocation.lng } : null
  );
  useEffect(() => {
    if (!userLocation) return;
    setGpsRouteAnchor((prev) => {
      if (!prev) return { lat: userLocation.lat, lng: userLocation.lng };
      if (!isNavigating && getDistanceKm(prev.lat, prev.lng, userLocation.lat, userLocation.lng) > 0.05) {
        return { lat: userLocation.lat, lng: userLocation.lng };
      }
      return prev;
    });
  }, [userLocation?.lat, userLocation?.lng, isNavigating]);

  const effectiveRouteOrigin: RoutePoint | null =
    routeOrigin || (gpsRouteAnchor ? { lat: gpsRouteAnchor.lat, lng: gpsRouteAnchor.lng, name: 'Your location' } : null);

  useEffect(() => {
    if (!hasActiveTrip) {
      setIsGroupTripRoute(false);
    }
  }, [hasActiveTrip]);

  const openDirectionsForPlace = (
    place: { lat: number; lng: number; name: string },
    customOrigin?: RoutePoint | null,
    isGroupTrip = false
  ) => {
    setSearchedLocation(place);
    setRouteDestination(place);
    if (customOrigin !== undefined) setRouteOrigin(customOrigin);
    setDroppedPin(null);
    setSelectedPlaceDetail(null);
    setIsNavigating(false);
    setIsGroupTripRoute(Boolean(isGroupTrip));
    setIsDirectionsMode(true);
  };

  const exitDirectionsMode = () => {
    setIsDirectionsMode(false);
    setIsGroupTripRoute(false);
    lastSharedRouteSigRef.current = '';
    setIsNavigating(false);
    setCompassFollow(false);
    setRouteStops([]);
    setRouteOrigin(null);
    setRouteDestination(null);
    setSearchedLocation(null);
    setAllRoutes([]);
    setSelectedRouteIdx(0);
    setModeEtas({});
    setRouteAlertMessage(null);
    setRouteNoticeMessage(null);
    setRouteWeatherPoints([]);
    rerouteOriginRef.current = null;
    isReroutingRef.current = false;
  };

  const [allRoutes, setAllRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [rerouteSeq, setRerouteSeq] = useState(0);
  const [isRerouting, setIsRerouting] = useState(false);
  const [routeAlertMessage, setRouteAlertMessage] = useState<string | null>(null);
  const [routeNoticeMessage, setRouteNoticeMessage] = useState<string | null>(null);
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [distToNextStepM, setDistToNextStepM] = useState<number | null>(null);
  const [overviewSeq, setOverviewSeq] = useState(0);

  const spokenStepKeysRef = useRef<Set<string>>(new Set());
  const lastRerouteAtRef = useRef<number>(0);
  const lastAutoSwitchAtRef = useRef<number>(0);
  const routeAlertSpokenAtRef = useRef<number>(0);
  const routeNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rerouteOriginRef = useRef<{ lat: number; lng: number } | null>(null);
  const isReroutingRef = useRef<boolean>(false);
  const isNavigatingRef = useRef<boolean>(false);
  isNavigatingRef.current = isNavigating;

  const showRouteNotice = (msg: string) => {
    if (routeNoticeTimerRef.current) clearTimeout(routeNoticeTimerRef.current);
    setRouteNoticeMessage(msg);
    routeNoticeTimerRef.current = setTimeout(() => {
      setRouteNoticeMessage(null);
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (routeNoticeTimerRef.current) clearTimeout(routeNoticeTimerRef.current);
    };
  }, []);

  // Notify parent when Directions / live Navigation is active so Navbar & tabs hide cleanly
  useEffect(() => {
    onDirectionsModeChange?.(isDirectionsMode || isNavigating);
  }, [isDirectionsMode, isNavigating, onDirectionsModeChange]);

  useEffect(() => {
    onNavigationModeChange?.(isNavigating);
  }, [isNavigating, onNavigationModeChange]);

  const activeDestName = routeDestination?.name || '';
  const activeDestLat = routeDestination?.lat ?? null;
  const activeDestLng = routeDestination?.lng ?? null;

  useEffect(() => {
    if (!onActivityStatusChange) return;
    if (hasActiveTrip && isGroupTripRoute && (isDirectionsMode || isNavigating) && activeDestName) {
      onActivityStatusChange({
        activityMode: 'group_trip',
        destinationName: activeDestName,
        destLat: activeDestLat,
        destLng: activeDestLng,
        tripName: ''
      });
    } else if ((isDirectionsMode || isNavigating) && activeDestName) {
      onActivityStatusChange({
        activityMode: 'travel',
        destinationName: activeDestName,
        destLat: activeDestLat,
        destLng: activeDestLng,
        tripName: ''
      });
    } else if (hasActiveTrip) {
      onActivityStatusChange({
        activityMode: 'group_trip',
        destinationName: '',
        destLat: null,
        destLng: null,
        tripName: ''
      });
    } else {
      onActivityStatusChange({
        activityMode: 'idle',
        destinationName: '',
        destLat: null,
        destLng: null,
        tripName: ''
      });
    }
  }, [
    hasActiveTrip,
    isGroupTripRoute,
    isDirectionsMode,
    isNavigating,
    activeDestName,
    activeDestLat,
    activeDestLng,
    onActivityStatusChange
  ]);

  // Handle external Locate requests from Convoy Alert / Leaderboard / Pit-Stop banners
  const lastExtFocusSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!externalFocusTarget || externalFocusTarget.seq === lastExtFocusSeqRef.current) return;
    lastExtFocusSeqRef.current = externalFocusTarget.seq;
    setCompassFollow(false);
    setLocationMode('free');
    setRecenterTarget({ lat: externalFocusTarget.lat, lng: externalFocusTarget.lng, seq: externalFocusTarget.seq });
  }, [externalFocusTarget]);

  // Handle external Pit-Stop Route / Add Stop requests
  const lastExtStopSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!externalStopRequest || externalStopRequest.seq === lastExtStopSeqRef.current) return;
    lastExtStopSeqRef.current = externalStopRequest.seq;
    const pt: RoutePoint = {
      id: `pit-${externalStopRequest.seq}`,
      name: externalStopRequest.name,
      lat: externalStopRequest.lat,
      lng: externalStopRequest.lng
    };
    if (isDirectionsMode || isNavigating) {
      setRouteStops((prev) => {
        if (prev.length >= 6) return prev;
        const exists = prev.some(
          (s) => Math.abs(s.lat - pt.lat) < 0.0005 && Math.abs(s.lng - pt.lng) < 0.0005
        );
        return exists ? prev : [...prev, pt];
      });
    } else {
      openDirectionsForPlace({ lat: pt.lat, lng: pt.lng, name: pt.name }, undefined, true);
    }
  }, [externalStopRequest, isDirectionsMode, isNavigating]);

  // Handle explicit "View Map" route request from Group Trip Card
  const lastExtDirSeqRef = useRef<number>(0);
  useEffect(() => {
    if (!externalDirectionsRequest || externalDirectionsRequest.seq === lastExtDirSeqRef.current) return;
    lastExtDirSeqRef.current = externalDirectionsRequest.seq;
    openDirectionsForPlace(
      externalDirectionsRequest.destination,
      externalDirectionsRequest.origin !== undefined ? externalDirectionsRequest.origin : null,
      Boolean(externalDirectionsRequest.isGroupTrip)
    );
    setOverviewSeq((s) => s + 1);
  }, [externalDirectionsRequest]);

  // Tracks tapped solo member circle, individual pinwheel petal, or '+' all-members side list
  const [activeMemberTag, setActiveMemberTag] = useState<{
    mode: 'single' | 'list';
    clusterKey?: string;
    memberIds?: string[];
    memberId?: string;
  } | null>(null);

  // Android back button stack: peel overlays, search, nearby, nav, directions, and route back to clean Explore map
  useBackHandler(isVisible && Boolean(streetViewTarget), () => setStreetViewTarget(null), 85);
  useBackHandler(isVisible && showMapLayerMenu, () => setShowMapLayerMenu(false), 84);
  useBackHandler(isVisible && showOfflineModal, () => setShowOfflineModal(false), 84);
  useBackHandler(isVisible && showDirectionModal, () => setShowDirectionModal(false), 83);
  useBackHandler(isVisible && showAlongRouteDrawer, () => setShowAlongRouteDrawer(false), 82);
  useBackHandler(isVisible && Boolean(activeMemberTag), () => setActiveMemberTag(null), 81);
  useBackHandler(
    isVisible && isNavigating,
    () => {
      setIsNavigating(false);
      setCompassFollow(false);
    },
    56
  );
  useBackHandler(
    isVisible && searchResults.length > 0,
    () => {
      setSearchResults([]);
      searchInputRef.current?.blur();
    },
    55
  );
  useBackHandler(
    isVisible && (showNearbyBar || osmPlaces.length > 0),
    () => {
      setShowNearbyBar(false);
      setSelectedNearbyCategory(null);
      setOsmPlaces([]);
    },
    54
  );
  useBackHandler(
    isVisible && (isDirectionsMode || Boolean(routeDestination)),
    () => {
      exitDirectionsMode();
    },
    52
  );
  useBackHandler(
    isVisible && (Boolean(searchedLocation) || searchQuery.trim().length > 0),
    () => {
      setSearchedLocation(null);
      setSearchQuery('');
      setSearchResults([]);
      searchInputRef.current?.blur();
    },
    51
  );

  const activeRoute = allRoutes[selectedRouteIdx] || allRoutes[0] || null;
  const routePoints = activeRoute?.coords || [];
  const routeDistanceKm = activeRoute?.distanceKm ?? null;
  const routeDurationMins = activeRoute?.durationMins ?? null;
  const routeBounds = activeRoute?.bounds ?? null;

  // Always track device compass while Map tab is visible so the blue dot cone rotates live
  useEffect(() => {
    if (!isVisible) return;
    return watchCompassHeading((deg) => setDeviceCompass(deg));
  }, [isVisible]);

  // Blend moving GPS course with 9-axis compass when driving/riding >= 8 km/h so magnetic interference never skews heading
  const effectiveHeading =
    isNavigating && userSpeed >= 8 && userHeading != null && Number.isFinite(userHeading)
      ? userHeading
      : deviceCompass ?? userHeading ?? null;

  const backtrackInfo = useMemo(() => {
    if (!breadcrumbTrail?.isReturning || !userLocation || breadcrumbTrail.points.length === 0) return null;
    return computeBacktrackTarget(userLocation, breadcrumbTrail.points);
  }, [breadcrumbTrail, userLocation]);

  const offlineGuideInfo = useMemo(() => {
    if (!userLocation) return null;
    if (breadcrumbTrail?.isReturning && backtrackInfo) {
      const relDeg =
        effectiveHeading != null
          ? ((backtrackInfo.bearingDeg - effectiveHeading) % 360 + 360) % 360
          : backtrackInfo.bearingDeg;
      return {
        mode: 'trail' as const,
        title: `Backtrack: ${breadcrumbTrail.name}`,
        distanceKm: backtrackInfo.distAlongTrailToStartKm,
        bearingDeg: backtrackInfo.bearingDeg,
        relativeDeg: relDeg,
        arrived: backtrackInfo.arrivedAtStart,
        targetPoint: backtrackInfo.targetPoint,
        sublabel: backtrackInfo.arrivedAtStart
          ? 'Reached trail start point!'
          : `Follow arrow ${formatCardinalDirection(backtrackInfo.bearingDeg)} · Waypoint #${backtrackInfo.targetIdx + 1}`
      };
    }
    if (offlineCompassTarget) {
      const distKm = getDistanceKm(
        userLocation.lat,
        userLocation.lng,
        offlineCompassTarget.lat,
        offlineCompassTarget.lng
      );
      const bearingDeg = computeBearingDeg(
        userLocation.lat,
        userLocation.lng,
        offlineCompassTarget.lat,
        offlineCompassTarget.lng
      );
      const relDeg =
        effectiveHeading != null ? ((bearingDeg - effectiveHeading) % 360 + 360) % 360 : bearingDeg;
      return {
        mode: 'parking' as const,
        title: offlineCompassTarget.name,
        distanceKm: distKm,
        bearingDeg,
        relativeDeg: relDeg,
        arrived: distKm * 1000 <= 15,
        targetPoint: { lat: offlineCompassTarget.lat, lng: offlineCompassTarget.lng, ts: 0 },
        sublabel:
          distKm * 1000 <= 15
            ? 'You are right near your parked vehicle!'
            : `Walk ${formatCardinalDirection(bearingDeg)} (${Math.round(bearingDeg)}°)`
      };
    }
    return null;
  }, [userLocation, breadcrumbTrail, backtrackInfo, offlineCompassTarget, effectiveHeading]);

  const roundedNavHeading =
    effectiveHeading != null && Number.isFinite(effectiveHeading)
      ? Math.round(((effectiveHeading % 360) + 360) % 360)
      : null;

  useEffect(() => {
    if (!onNavMetricsChange) return;
    onNavMetricsChange({
      headingDeg: roundedNavHeading,
      etaMins: isNavigating || isDirectionsMode ? routeDurationMins : null,
      distanceKm: isNavigating || isDirectionsMode ? routeDistanceKm : null,
      routeCoords: (isNavigating || isDirectionsMode) && routePoints.length >= 2 ? routePoints : null
    });
  }, [onNavMetricsChange, roundedNavHeading, isNavigating, isDirectionsMode, routeDurationMins, routeDistanceKm, routePoints]);
  const isHeadingUpActive = isNavigating ? compassFollow : locationMode === 'compass';
  const manualMod = ((manualBearing % 360) + 360) % 360;
  const isManualRotated = !isHeadingUpActive && (isTwistingMap || (manualMod > 0.5 && manualMod < 359.5));
  const isMapRotated = isHeadingUpActive || isManualRotated;
  const rawBearing =
    isHeadingUpActive && effectiveHeading != null && Number.isFinite(effectiveHeading)
      ? ((effectiveHeading % 360) + 360) % 360
      : isManualRotated
        ? manualMod
        : 0;

  // Shortest-path continuous rotation angle so crossing 359° -> 1° rotates +2° smoothly
  // and snapping back to North stays on the nearest multiple of 360° (never unwinds 3 turns!)
  const smoothBearing = useMemo(() => {
    const prev = smoothBearingRef.current;
    if (!isMapRotated) {
      const snapped = Math.round(prev / 360) * 360;
      smoothBearingRef.current = snapped;
      return snapped;
    }
    const prevMod = ((prev % 360) + 360) % 360;
    let delta = rawBearing - prevMod;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    const next = prev + delta;
    smoothBearingRef.current = next;
    return next;
  }, [isMapRotated, rawBearing]);

  const visualAngleDeg = -smoothBearing;

  const [isExpandedForRotation, setIsExpandedForRotation] = useState(false);
  useEffect(() => {
    if (isMapRotated || isTwistingMap) {
      setIsExpandedForRotation(true);
      return;
    }
    const t = setTimeout(() => setIsExpandedForRotation(false), 320);
    return () => clearTimeout(t);
  }, [isMapRotated, isTwistingMap]);

  const shouldExpandCanvas = isMapRotated || isTwistingMap || isExpandedForRotation;
  const activeCanvasW = shouldExpandCanvas ? canvasSize : shellSize.w;
  const activeCanvasH = shouldExpandCanvas ? canvasSize : shellSize.h;
  const canvasPadX = Math.max(0, Math.round((activeCanvasW - shellSize.w) / 2));
  const canvasPadY = Math.max(0, Math.round((activeCanvasH - shellSize.h) / 2));

  const isGroupViolet = hasActiveTrip && isGroupTripRoute;
  const userAccentColor = isGroupViolet ? '#7c3aed' : '#2563eb';
  const userBorderColor = isGroupViolet ? '#4c1d95' : '#1e3a8a';

  const hasHeadingCone = effectiveHeading != null && Number.isFinite(effectiveHeading);
  const currentUserMarkerIcon = useMemo(
    () =>
      isNavigating
        ? createNavArrowIcon(userAccentColor, userBorderColor)
        : createUserIcon('You', currentUser?.avatar, hasHeadingCone, userAccentColor),
    [isNavigating, currentUser?.avatar, hasHeadingCone, userAccentColor, userBorderColor]
  );

  // Deterministic color map per group member (shared by BOTH their route branch AND their avatar circle/petal)
  const memberColorMap = useMemo(() => {
    const map = new Map<string, string>();
    let cIdx = 0;
    groupMembers.forEach((m) => {
      if (m.id === currentUser?.id) return;
      map.set(m.id, MEMBER_ROUTE_COLORS[cIdx % MEMBER_ROUTE_COLORS.length]);
      cIdx += 1;
    });
    return map;
  }, [groupMembers, currentUser?.id]);

  // Cluster colocated members (< 22m apart) into single circles (1 person) or 2..5 teardrop petals (+ '+' if >5)
  const markerClusters = useMemo(() => {
    const people: ColocatedMemberItem[] = [];
    if (userLocation) {
      const selfMember = groupMembers.find((m) => m.id === currentUser?.id);
      people.push({
        id: currentUser?.id || 'you',
        isSelf: true,
        name: currentUser?.name || 'You',
        avatar: currentUser?.avatar,
        color: userAccentColor,
        lat: userLocation.lat,
        lng: userLocation.lng,
        role: selfMember?.role || 'member',
        speed: userSpeed,
        battery: batteryLevel,
        isOnline: true
      });
    }

    if (hasActiveTrip) {
      groupMembers.forEach((m) => {
        if (m.lat == null || m.lng == null) return;
        if (userLocation && m.id === currentUser?.id) return;
        people.push({
          id: m.id,
          isSelf: false,
          name: m.name,
          avatar: m.avatar,
          color: memberColorMap.get(m.id) || MEMBER_ROUTE_COLORS[0],
          lat: m.lat,
          lng: m.lng,
          role: m.role,
          speed: m.speed ?? 0,
          battery: m.battery_level ?? 95,
          isOnline: Boolean(m.is_online)
        });
      });
    }

    // Add standalone Accepted Friends who are not already represented as active group members
    const groupIdSet = new Set(hasActiveTrip ? groupMembers.map((m) => m.id) : []);
    liveFriends.forEach((f) => {
      if (!f.theyShareWithMe || f.lat == null || f.lng == null) return;
      if (f.friendId === currentUser?.id || groupIdSet.has(f.friendId)) return;
      const activityLabel =
        f.activityMode === 'group_trip'
          ? `Trip${f.tripName ? `: ${f.tripName}` : ''}${f.destinationName ? ` -> ${f.destinationName}` : ''}`
          : f.activityMode === 'travel' && f.destinationName
            ? `Traveling to ${f.destinationName}`
            : undefined;
      people.push({
        id: f.friendId,
        isSelf: false,
        isFriend: true,
        name: f.name,
        avatar: f.avatar,
        color: f.isOnline ? '#06b6d4' : '#64748b',
        lat: f.lat,
        lng: f.lng,
        role: 'member',
        speed: f.speed ?? 0,
        battery: f.batteryLevel ?? 100,
        isOnline: f.isOnline,
        activityLabel,
        lastUpdated: f.lastUpdated
      });
    });

    const visited = new Array(people.length).fill(false);
    const clusters: { key: string; lat: number; lng: number; containsSelf: boolean; items: ColocatedMemberItem[] }[] = [];

    for (let i = 0; i < people.length; i++) {
      if (visited[i]) continue;
      visited[i] = true;
      const queue = [i];
      const group: ColocatedMemberItem[] = [];

      while (queue.length > 0) {
        const idx = queue.shift()!;
        const p = people[idx];
        group.push(p);
        for (let j = 0; j < people.length; j++) {
          if (visited[j]) continue;
          const q = people[j];
          if (getDistanceKm(p.lat, p.lng, q.lat, q.lng) * 1000 <= 22) {
            visited[j] = true;
            queue.push(j);
          }
        }
      }

      group.sort((a, b) => (a.isSelf === b.isSelf ? 0 : a.isSelf ? -1 : 1));
      const selfItem = group.find((it) => it.isSelf);
      const anchorLat = selfItem
        ? selfItem.lat
        : group.reduce((s, it) => s + it.lat, 0) / group.length;
      const anchorLng = selfItem
        ? selfItem.lng
        : group.reduce((s, it) => s + it.lng, 0) / group.length;

      clusters.push({
        key: group.map((it) => it.id).join('|'),
        lat: anchorLat,
        lng: anchorLng,
        containsSelf: Boolean(selfItem),
        items: group
      });
    }

    return clusters;
  }, [userLocation, hasActiveTrip, groupMembers, liveFriends, currentUser?.id, currentUser?.name, currentUser?.avatar, userAccentColor, userSpeed, batteryLevel, memberColorMap]);

  const openSingleMemberTag = (memberId: string, clusterKey: string) => {
    setShowMapLayerMenu(false);
    setSelectedPlaceDetail(null);
    setActiveMemberTag({ mode: 'single', memberId, clusterKey });
  };

  const openClusterMemberList = (clusterKey: string, items: ColocatedMemberItem[]) => {
    setShowMapLayerMenu(false);
    setSelectedPlaceDetail(null);
    setActiveMemberTag({
      mode: 'list',
      clusterKey,
      memberIds: items.map((it) => it.id)
    });
  };

  const handleCallFromMap = (item: ColocatedMemberItem, callType: 'voice' | 'video') => {
    if (!onCallMember || item.isSelf || (!hasActiveTrip && !item.isFriend)) return;
    const existing = groupMembers.find((m) => m.id === item.id);
    const memberPayload: TripMember = existing || {
      id: item.id,
      name: item.name,
      avatar: getMemberAvatarUrl(item.name, item.avatar),
      role: item.role === 'admin' ? 'admin' : 'member',
      lat: item.lat,
      lng: item.lng,
      speed: item.speed,
      battery_level: item.battery,
      is_online: item.isOnline
    };
    onCallMember(memberPayload, callType);
  };

  const activeTagData = useMemo(() => {
    if (!activeMemberTag) return null;
    const allLiveMembers = markerClusters.flatMap((c) => c.items);

    if (activeMemberTag.mode === 'single') {
      const member = allLiveMembers.find((it) => it.id === activeMemberTag.memberId) || null;
      if (!member) return null;
      const parentCluster = markerClusters.find((c) => c.items.some((it) => it.id === member.id)) || null;
      return { mode: 'single' as const, member, parentCluster };
    }

    const exactCluster = activeMemberTag.clusterKey
      ? markerClusters.find((c) => c.key === activeMemberTag.clusterKey)
      : undefined;
    let items: ColocatedMemberItem[] = [];
    if (exactCluster && exactCluster.items.length > 0) {
      items = exactCluster.items;
    } else if (activeMemberTag.memberIds && activeMemberTag.memberIds.length > 0) {
      const idSet = new Set(activeMemberTag.memberIds);
      items = allLiveMembers.filter((it) => idSet.has(it.id));
    }
    if (items.length === 0) return null;
    return {
      mode: 'list' as const,
      items,
      clusterKey: exactCluster?.key || activeMemberTag.clusterKey || ''
    };
  }, [activeMemberTag, markerClusters]);

  useEffect(() => {
    if (selectedPlaceDetail) {
      setActiveMemberTag(null);
    }
  }, [selectedPlaceDetail]);

  // Compute branch-merged Group Trip route tree (each friend clips where their route joins an ahead friend or YOUR Violet trunk)
  const memberRouteBranches = useMemo(() => {
    if (!hasActiveTrip || !isGroupTripRoute) return [];
    const withRoutes = groupMembers
      .filter(
        (m) =>
          m.id !== currentUser?.id &&
          m.selected_route &&
          Array.isArray(m.selected_route.coords) &&
          m.selected_route.coords.length >= 2
      )
      .map((m) => {
        const coords = m.selected_route!.coords;
        const startPt = coords[0];
        const endPt = coords[coords.length - 1];
        const remKm =
          m.selected_route?.distanceKm ??
          getDistanceKm(startPt[0], startPt[1], endPt[0], endPt[1]);
        return { member: m, coords, remKm };
      })
      .sort((a, b) => a.remKm - b.remKm); // Closest to destination first so farther members clip into closer members' paths

    const aheadRoutes: [number, number][][] = routePoints.length >= 2 ? [routePoints] : [];
    const result: { member: TripMember; branchCoords: [number, number][]; color: string }[] = [];

    for (const item of withRoutes) {
      const color = memberColorMap.get(item.member.id) || MEMBER_ROUTE_COLORS[0];
      const branchCoords = clipRouteBeforeMerge(item.coords, aheadRoutes, 45);
      if (branchCoords.length >= 2) {
        result.push({ member: item.member, branchCoords, color });
      }
      aheadRoutes.push(item.coords);
    }
    return result;
  }, [hasActiveTrip, isGroupTripRoute, groupMembers, currentUser?.id, routePoints, memberColorMap]);

  useEffect(() => {
    if (activeDestination && !userLocation) {
      getAccurateCurrentLocation()
        .then((fix) => onUpdateUserLocation?.({ lat: fix.lat, lng: fix.lng }))
        .catch(() => {});
    }
  }, [activeDestination?.lat, activeDestination?.lng, userLocation]);

  // Fetch Multiple Alternate Routes + Speed Segments (or Transit multi-modal stops & route)
  useEffect(() => {
    const activeRerouteOrigin = isNavigatingRef.current ? rerouteOriginRef.current : null;
    const navStartOrigin = activeRerouteOrigin || effectiveRouteOrigin;

    if (!activeDestination || !navStartOrigin) {
      setAllRoutes([]);
      setSelectedRouteIdx(0);
      setTransitStops([]);
      setIsLoadingRoute(false);
      return;
    }

    const wasOffRouteReroute = Boolean(activeRerouteOrigin || isReroutingRef.current);
    let isMounted = true;
    setIsLoadingRoute(true);
    setCurrentStepIdx(0);
    spokenStepKeysRef.current.clear();

    const startLat = navStartOrigin.lat;
    const startLng = navStartOrigin.lng;
    const combinedWaypoints = [
      ...routeStops.map((s) => ({ lat: s.lat, lng: s.lng })),
      ...stops.map((s) => ({ lat: s.lat, lng: s.lng }))
    ];

    const waypoints = [
      { lat: startLat, lng: startLng },
      ...combinedWaypoints.map((s) => ({ lat: s.lat, lng: s.lng })),
      { lat: activeDestination.lat, lng: activeDestination.lng }
    ];

    const triggerUnreachableAlert = (message: string) => {
      setRouteAlertMessage(message);
      const now = Date.now();
      if (now - routeAlertSpokenAtRef.current > 25000) {
        routeAlertSpokenAtRef.current = now;
        speakPrompt('Unable to find a route to your destination from this road. Please turn around.');
      }
    };

    const saveAndApplyRoutes = (parsedRoutes: RouteOption[], nextTransitStops: TransitStop[]) => {
      if (!isMounted) return;
      const primary = parsedRoutes[0];
      const endPt = primary?.coords?.[primary.coords.length - 1];
      const endGapM = endPt
        ? getDistanceKm(endPt[0], endPt[1], activeDestination.lat, activeDestination.lng) * 1000
        : 0;

      setTransitStops(nextTransitStops);
      setAllRoutes(parsedRoutes);
      setSelectedRouteIdx(0);
      setIsLoadingRoute(false);
      setIsRerouting(false);
      isReroutingRef.current = false;
      rerouteOriginRef.current = null;

      if (wasOffRouteReroute && endGapM > 1500) {
        triggerUnreachableAlert(
          'This road may not reach your destination directly. Please turn around or follow the main road.'
        );
      } else {
        setRouteAlertMessage(null);
        if (wasOffRouteReroute) {
          showRouteNotice('Route updated from your current location');
        }
      }

      try {
        localStorage.setItem(
          CACHED_ROUTE_KEY,
          JSON.stringify({
            destName: activeDestination.name,
            destLat: activeDestination.lat,
            destLng: activeDestination.lng,
            travelMode,
            routes: parsedRoutes.map(({ bounds: _b, ...rest }) => rest)
          })
        );
      } catch {}
    };

    const loadRoutes = async () => {
      // 1) Primary: TripSync Backend Multi-Engine Routing (Valhalla auto/motorcycle/pedestrian + FOSSGIS OSRM + Multi-Modal Transit)
      try {
        const res = await api.post(
          '/places/route',
          { waypoints, travelMode, avoidTolls },
          { timeout: 14000 }
        );
        const serverRoutes = res.data?.routes;
        if (isMounted && Array.isArray(serverRoutes) && serverRoutes.length > 0) {
          const parsedRoutes: RouteOption[] = serverRoutes
            .filter((r: any) => Array.isArray(r.coords) && r.coords.length >= 2)
            .map((r: any, idx: number) => ({
              index: idx,
              label: r.label || (idx === 0 ? 'Fastest' : `Alt ${idx + 1}`),
              coords: r.coords,
              distanceKm: r.distanceKm,
              durationMins: r.durationMins,
              steps: Array.isArray(r.steps) ? r.steps : [],
              speedSegments: Array.isArray(r.speedSegments) ? r.speedSegments : [],
              bounds: L.latLngBounds(r.coords),
              isTransit: Boolean(r.isTransit),
              transitSummary: r.transitSummary
            }));
          if (parsedRoutes.length > 0) {
            saveAndApplyRoutes(parsedRoutes, Array.isArray(res.data?.transitStops) ? res.data.transitStops : []);
            return;
          }
        }
      } catch (err) {
        console.warn('Backend multi-engine route fallback:', err);
      }

      // 2) Client fallback: FOSSGIS dedicated per-mode OSRM servers (then OSRM demo server)
      const fossHosts: string[] =
        travelMode === 'walking'
          ? ['https://routing.openstreetmap.de/routed-foot/route/v1/driving']
          : travelMode === 'two_wheeler'
            ? ['https://routing.openstreetmap.de/routed-bike/route/v1/driving']
            : ['https://routing.openstreetmap.de/routed-car/route/v1/driving'];
      fossHosts.push('https://router.project-osrm.org/route/v1/driving');

      const coordsPath = waypoints.map((wp) => `${wp.lng},${wp.lat}`).join(';');
      const excludeParam = avoidTolls && travelMode === 'driving' ? '&exclude=toll' : '';

      try {
        for (const host of fossHosts) {
          const url = `${host}/${coordsPath}?alternatives=3&overview=full&geometries=geojson&steps=true&annotations=speed,duration,distance${excludeParam}`;
          const response = await fetch(url);
          const data = await response.json();

          if (isMounted && data?.code === 'Ok' && Array.isArray(data.routes) && data.routes.length > 0) {
            const isBikeHost = host.includes('routed-bike');
            const parsedRoutes: RouteOption[] = data.routes.slice(0, 3).map((r: any, idx: number) => {
              const coords: [number, number][] = r.geometry.coordinates.map(
                (pt: [number, number]) => [pt[1], pt[0]] as [number, number]
              );
              const distKm = Math.round((r.distance / 1000) * 10) / 10;
              let durationMin = Math.max(1, Math.round(r.duration / 60));
              if (travelMode === 'two_wheeler' && isBikeHost) {
                durationMin = Math.max(1, Math.round((distKm / 38) * 60));
              } else if (travelMode === 'walking' && r.distance / Math.max(1, r.duration) > 2.2) {
                durationMin = Math.max(1, Math.round((distKm / 5.0) * 60));
              } else if (travelMode === 'transit') {
                durationMin = Math.max(5, Math.round((distKm / 28) * 60) + 8);
              }

              const steps: NavigationStep[] = [];
              if (Array.isArray(r.legs)) {
                r.legs.forEach((leg: any) => {
                  (leg.steps || []).forEach((st: any) => {
                    const loc = st?.maneuver?.location;
                    if (!Array.isArray(loc) || loc.length < 2) return;
                    steps.push({
                      instruction: formatOsrmStepInstruction(st),
                      roadName: st.name || '',
                      maneuverType: st.maneuver?.type || 'continue',
                      modifier: st.maneuver?.modifier || 'straight',
                      lat: loc[1],
                      lng: loc[0],
                      distanceM: Math.round(st.distance || 0)
                    });
                  });
                });
              }

              return {
                index: idx,
                label:
                  travelMode === 'transit'
                    ? idx === 0
                      ? 'Transit (est.)'
                      : `Alt ${idx + 1}`
                    : idx === 0
                      ? 'Fastest'
                      : `Alt ${idx + 1}`,
                coords,
                distanceKm: distKm,
                durationMins: durationMin,
                steps,
                speedSegments:
                  travelMode === 'transit'
                    ? [{ positions: coords, color: '#8b5cf6' }]
                    : travelMode === 'walking'
                      ? [{ positions: coords, color: '#0ea5e9' }]
                      : buildSpeedSegmentsFromOsrm(coords, r.legs),
                bounds: L.latLngBounds(coords),
                isTransit: travelMode === 'transit',
                transitSummary:
                  travelMode === 'transit' ? 'Estimated transit route via main roads' : undefined
              };
            });

            saveAndApplyRoutes(parsedRoutes, []);
            return;
          }
        }
      } catch (err) {
        console.error('Routing fallback error:', err);
      }

      // Offline route fallback ONLY when not actively off-route rerouting
      if (isMounted) {
        if (!wasOffRouteReroute) {
          try {
            const cachedRaw = localStorage.getItem(CACHED_ROUTE_KEY);
            if (cachedRaw) {
              const cached = JSON.parse(cachedRaw);
              if (
                Math.abs(cached.destLat - activeDestination.lat) < 0.02 &&
                Math.abs(cached.destLng - activeDestination.lng) < 0.02 &&
                Array.isArray(cached.routes)
              ) {
                const validCachedRoutes = cached.routes
                  .filter((r: any) => Array.isArray(r?.coords) && r.coords.length >= 2)
                  .map((r: any) => ({ ...r, bounds: L.latLngBounds(r.coords) }));
                if (validCachedRoutes.length > 0) {
                  setAllRoutes(validCachedRoutes);
                  setIsLoadingRoute(false);
                  setIsRerouting(false);
                  isReroutingRef.current = false;
                  rerouteOriginRef.current = null;
                  return;
                }
              }
            }
          } catch {}
          setAllRoutes([]);
        } else {
          // Keep existing route lines visible and clearly alert that current road cannot reach destination
          triggerUnreachableAlert(
            'Cannot reach destination from this road. Please turn around or head back to the route.'
          );
        }

        setIsLoadingRoute(false);
        setIsRerouting(false);
        isReroutingRef.current = false;
        rerouteOriginRef.current = null;
      }
    };

    loadRoutes();
    return () => {
      isMounted = false;
    };
  }, [
    effectiveRouteOrigin?.lat,
    effectiveRouteOrigin?.lng,
    activeDestination?.lat,
    activeDestination?.lng,
    travelMode,
    avoidTolls,
    stops.length,
    routeStopsKey,
    rerouteSeq
  ]);

  // Sync active route duration into the 4 mode ETA tabs
  useEffect(() => {
    if (!isDirectionsMode || !activeRoute) return;
    setModeEtas((prev) =>
      prev[travelMode] === activeRoute.durationMins ? prev : { ...prev, [travelMode]: activeRoute.durationMins }
    );
  }, [isDirectionsMode, travelMode, activeRoute?.durationMins]);

  // Broadcast your selected Group Trip route to all group members whenever route or mode updates
  const lastSharedRouteSigRef = useRef<string>('');
  useEffect(() => {
    if (!hasActiveTrip || !isGroupTripRoute || !activeRoute || activeRoute.coords.length < 2) return;
    const pts = activeRoute.coords;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const sig = `${selectedRouteIdx}|${travelMode}|${activeRoute.distanceKm}|${activeRoute.durationMins}|${pts.length}|${first[0].toFixed(4)},${first[1].toFixed(4)}|${last[0].toFixed(4)},${last[1].toFixed(4)}`;
    if (sig === lastSharedRouteSigRef.current) return;
    lastSharedRouteSigRef.current = sig;

    onShareSelectedRoute?.({
      coords: downsampleRouteCoords(pts, 100),
      travelMode,
      distanceKm: activeRoute.distanceKm,
      durationMins: activeRoute.durationMins
    });
  }, [hasActiveTrip, isGroupTripRoute, activeRoute, selectedRouteIdx, travelMode, onShareSelectedRoute]);

  // Fetch real per-mode ETAs (Car / Motorcycle / Walk / Transit) from backend multi-engine router
  useEffect(() => {
    if (!isDirectionsMode || !effectiveRouteOrigin || !activeDestination) return;
    let cancelled = false;
    const waypoints = [
      { lat: effectiveRouteOrigin.lat, lng: effectiveRouteOrigin.lng },
      ...routeStops.map((s) => ({ lat: s.lat, lng: s.lng })),
      ...stops.map((s) => ({ lat: s.lat, lng: s.lng })),
      { lat: activeDestination.lat, lng: activeDestination.lng }
    ];

    api
      .post('/places/route-etas', { waypoints, avoidTolls }, { timeout: 10000 })
      .then((res) => {
        if (cancelled) return;
        const etas = res.data?.etas;
        if (etas && typeof etas === 'object') {
          setModeEtas((prev) => ({
            driving: etas.driving ?? prev.driving,
            two_wheeler: etas.two_wheeler ?? prev.two_wheeler,
            transit: etas.transit ?? prev.transit,
            walking: etas.walking ?? prev.walking
          }));
        }
      })
      .catch(() => {
        const coordsPath = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
        fetch(`https://router.project-osrm.org/route/v1/driving/${coordsPath}?overview=false&steps=false`)
          .then((r) => r.json())
          .then((data) => {
            if (cancelled) return;
            const rt = data?.routes?.[0];
            if (!rt) return;
            const distKm = rt.distance / 1000;
            const driveMins = Math.max(1, Math.round(rt.duration / 60));
            setModeEtas((prev) => ({
              driving: prev.driving ?? driveMins,
              two_wheeler: prev.two_wheeler ?? Math.max(1, Math.round(driveMins * 0.92)),
              transit: prev.transit ?? Math.max(5, Math.round((distKm / 28) * 60) + 8),
              walking: prev.walking ?? Math.max(1, Math.round((distKm / 4.8) * 60))
            }));
          })
          .catch(() => {});
      });

    return () => {
      cancelled = true;
    };
  }, [isDirectionsMode, effectiveRouteOrigin?.lat, effectiveRouteOrigin?.lng, activeDestination?.lat, activeDestination?.lng, routeStopsKey, stops.length, avoidTolls]);

  // Fetch Traffic Signals / Toll markers when Traffic layer & destination/user exist
  useEffect(() => {
    if (!showTrafficLayer || (!activeDestination && !userLocation)) {
      setSignalMarkers([]);
      return;
    }
    const target = activeDestination || userLocation!;
    let cancelled = false;
    api
      .get('/places/osm-nearby', { params: { lat: target.lat, lng: target.lng, category: 'signals', radius: 4000 } })
      .then((res) => {
        if (!cancelled && Array.isArray(res.data?.places)) {
          setSignalMarkers(res.data.places.slice(0, 18));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showTrafficLayer, activeDestination?.lat, activeDestination?.lng, userLocation?.lat, userLocation?.lng]);

  // Fetch 2.5D/3D Building footprints when 3D toggle is ON and zoomed in
  useEffect(() => {
    if (!show3DBuildings) {
      setBuildings([]);
      return;
    }
    const target = viewportCenter || userLocation || searchedLocation;
    if (!target) return;
    let cancelled = false;
    api
      .get('/places/osm-buildings', { params: { lat: target.lat, lng: target.lng, radius: 450 } })
      .then((res) => {
        if (!cancelled && Array.isArray(res.data?.buildings)) {
          setBuildings(res.data.buildings);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [show3DBuildings, viewportCenter?.lat, viewportCenter?.lng]);

  // Real-time projection of live GPS onto the active selected route for start->current fade
  const activeRouteProjection = useMemo(() => {
    if (!isNavigating || !userLocation || !activeRoute || activeRoute.coords.length < 2) {
      return null;
    }
    return projectPointOntoPolyline(userLocation.lat, userLocation.lng, activeRoute.coords);
  }, [isNavigating, userLocation?.lat, userLocation?.lng, activeRoute]);

  const remainingSpeedSegments = useMemo(() => {
    if (!activeRoute?.speedSegments?.length) return [];
    if (!isNavigating || !activeRouteProjection) return activeRoute.speedSegments;
    return sliceRemainingSpeedSegments(activeRoute.speedSegments, activeRouteProjection.projectedPoint);
  }, [isNavigating, activeRoute?.speedSegments, activeRouteProjection]);

  const handleSelectRouteOption = (idx: number) => {
    setSelectedRouteIdx(idx);
    setRouteAlertMessage(null);
    setIsRerouting(false);
    isReroutingRef.current = false;
    rerouteOriginRef.current = null;
    spokenStepKeysRef.current.clear();
    if (isNavigating && userLocation && allRoutes[idx]?.steps?.length) {
      setCurrentStepIdx(findClosestStepIndex(userLocation.lat, userLocation.lng, allRoutes[idx].steps));
    } else {
      setCurrentStepIdx(0);
    }
  };

  // Real-Time Turn-by-Turn Step Tracking + Voice Prompts + Auto-Switch Alternate Route + Off-Route Rerouting
  useEffect(() => {
    if (!isNavigating || !userLocation || !activeRoute) return;

    const steps = activeRoute.steps;
    if (steps.length > 0 && currentStepIdx < steps.length) {
      const targetStep = steps[currentStepIdx];
      const distM = Math.round(getDistanceKm(userLocation.lat, userLocation.lng, targetStep.lat, targetStep.lng) * 1000);
      setDistToNextStepM(distM);

      // Advance to next maneuver if within 35 meters
      if (distM <= 35 && currentStepIdx < steps.length - 1) {
        const nextIdx = currentStepIdx + 1;
        setCurrentStepIdx(nextIdx);
        const nextStep = steps[nextIdx];
        const key = `${nextIdx}:now`;
        if (!spokenStepKeysRef.current.has(key)) {
          spokenStepKeysRef.current.add(key);
          speakPrompt(nextStep.instruction);
        }
      } else if (distM <= 250 && distM > 45) {
        const key = `${currentStepIdx}:250`;
        if (!spokenStepKeysRef.current.has(key)) {
          spokenStepKeysRef.current.add(key);
          speakPrompt(`In ${Math.round(distM / 10) * 10} meters, ${targetStep.instruction}`);
        }
      } else if (distM <= 45) {
        const key = `${currentStepIdx}:now`;
        if (!spokenStepKeysRef.current.has(key)) {
          spokenStepKeysRef.current.add(key);
          speakPrompt(targetStep.instruction);
        }
      }
    }

    // Alternate Route Auto-Switch + Off-Route Rerouting from Current GPS
    if (!activeRoute.isTransit && activeRoute.coords.length >= 2) {
      const activeDistM =
        activeRouteProjection?.distanceM ??
        minDistanceToPolylineMeters(userLocation.lat, userLocation.lng, activeRoute.coords);
      const now = Date.now();

      // If user returned back onto the active route, clear any previous unreachable alert
      if (activeDistM <= 35 && routeAlertMessage) {
        setRouteAlertMessage(null);
      }

      // 1) Check if vehicle entered one of the unselected gray alternate routes (zero API call!)
      let bestAltIdx = -1;
      let bestAltDistM = Infinity;
      if (activeDistM > 45 && allRoutes.length > 1) {
        for (let i = 0; i < allRoutes.length; i++) {
          if (i === selectedRouteIdx || allRoutes[i].coords.length < 2) continue;
          const d = minDistanceToPolylineMeters(userLocation.lat, userLocation.lng, allRoutes[i].coords);
          if (d < bestAltDistM) {
            bestAltDistM = d;
            bestAltIdx = i;
          }
        }

        if (
          bestAltIdx >= 0 &&
          bestAltDistM < 38 &&
          bestAltDistM + 15 < activeDistM &&
          now - lastAutoSwitchAtRef.current > 3000
        ) {
          lastAutoSwitchAtRef.current = now;
          lastRerouteAtRef.current = now;
          setSelectedRouteIdx(bestAltIdx);
          setRouteAlertMessage(null);
          setIsRerouting(false);
          isReroutingRef.current = false;
          rerouteOriginRef.current = null;
          spokenStepKeysRef.current.clear();
          const nextSteps = allRoutes[bestAltIdx].steps || [];
          setCurrentStepIdx(findClosestStepIndex(userLocation.lat, userLocation.lng, nextSteps));
          showRouteNotice('Switched to your current route');
          speakPrompt('Switched to your current route.');
          return;
        }
      }

      // 2) Otherwise, off all suggested routes -> re-fetch fresh route from CURRENT GPS to destination
      if (activeDistM > 70 && bestAltDistM >= 38 && now - lastRerouteAtRef.current > 10000) {
        lastRerouteAtRef.current = now;
        rerouteOriginRef.current = { lat: userLocation.lat, lng: userLocation.lng };
        isReroutingRef.current = true;
        setIsRerouting(true);
        setRouteAlertMessage(null);
        speakPrompt('Off route. Rerouting.');
        setRerouteSeq((s) => s + 1);
      }
    }

    // 3) Waze-Style Live Voice Warning for Approaching Crowdsourced Road Alerts (40m..650m ahead on route)
    if (roadAlerts.length > 0) {
      const nowTs = Date.now();
      for (const a of roadAlerts) {
        if (announcedRoadAlertIdsRef.current.has(a.id)) continue;
        if (new Date(a.expiresAt).getTime() <= nowTs) continue;
        const distM = getDistanceKm(userLocation.lat, userLocation.lng, a.lat, a.lng) * 1000;
        if (distM < 40 || distM > 650) continue;

        let isAhead = true;
        if (routePoints.length >= 2) {
          const alertProj = projectPointOntoPolyline(a.lat, a.lng, routePoints);
          if (!alertProj || alertProj.distanceM > 180) continue;
          if (activeRouteProjection && alertProj.segmentIdx + 1 < activeRouteProjection.segmentIdx) {
            isAhead = false;
          }
        }
        if (!isAhead) continue;

        announcedRoadAlertIdsRef.current.add(a.id);
        const roundedM = Math.max(50, Math.round(distM / 50) * 50);
        const meta = ROAD_ALERT_META[a.type] || ROAD_ALERT_META.traffic;
        showRouteNotice(`${meta.emoji} ${meta.label} ~${roundedM}m ahead`);
        speakPrompt(`Warning: ${meta.voiceWord} ${roundedM} meters ahead.`);
        break;
      }
    }
  }, [
    isNavigating,
    userLocation?.lat,
    userLocation?.lng,
    activeRoute,
    activeRouteProjection?.distanceM,
    activeRouteProjection?.segmentIdx,
    allRoutes,
    selectedRouteIdx,
    currentStepIdx,
    routeAlertMessage,
    roadAlerts
  ]);

  const speakPrompt = (text: string) => {
    if (voiceEnabled && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  const handleToggleNavigation = () => {
    if (!activeDestination) {
      alert('Please search a location or select a place first to start turn-by-turn navigation.');
      return;
    }

    const nextNavState = !isNavigating;
    setIsNavigating(nextNavState);
    setRouteAlertMessage(null);
    setRouteNoticeMessage(null);
    rerouteOriginRef.current = null;
    isReroutingRef.current = false;
    if (nextNavState) {
      setCurrentStepIdx(
        userLocation && activeRoute?.steps?.length
          ? findClosestStepIndex(userLocation.lat, userLocation.lng, activeRoute.steps)
          : 0
      );
      setCompassFollow(true);
      if (userLocation) {
        setRecenterTarget({ lat: userLocation.lat, lng: userLocation.lng, seq: Date.now() });
      }
      spokenStepKeysRef.current.clear();
      const firstPrompt =
        activeRoute?.steps?.[0]?.instruction || `Head toward ${activeDestination.name.split(',')[0]}`;
      speakPrompt(`Starting navigation. ${firstPrompt}`);
    } else {
      setDistToNextStepM(null);
      setIsRerouting(false);
      setCompassFollow(false);
      speakPrompt('Navigation ended.');
    }
  };

  const handleResetNorth = () => {
    setCompassFollow(false);
    setManualBearing(0);
    setLocationMode((prev) =>
      prev === 'compass' ? (wasCenteredBeforeCompassRef.current ? 'centered' : 'free') : prev
    );
  };

  const handleToggleHeadingCompass = () => {
    if (locationMode === 'compass') {
      setCompassFollow(false);
      setManualBearing(0);
      setLocationMode(wasCenteredBeforeCompassRef.current ? 'centered' : 'free');
      return;
    }

    wasCenteredBeforeCompassRef.current = locationMode === 'centered';
    setManualBearing(0);
    setLocationMode('compass');
    setCompassFollow(true);
  };

  const handleCenterCurrentLocation = async () => {
    const reqInteractSeq = userInteractSeqRef.current;
    if (userLocation) {
      setRecenterTarget({ lat: userLocation.lat, lng: userLocation.lng, seq: Date.now() });
      setLocationMode('centered');
      setCompassFollow(false);
    }

    setIsLocating(true);
    try {
      const fix = await getAccurateCurrentLocation();
      const loc = { lat: fix.lat, lng: fix.lng };
      onUpdateUserLocation?.(loc);
      if (userInteractSeqRef.current === reqInteractSeq) {
        setRecenterTarget({ lat: fix.lat, lng: fix.lng, seq: Date.now() });
        setLocationMode('centered');
        setCompassFollow(false);
      }
    } catch (err: any) {
      if (!userLocation) {
        alert(err?.message || 'Unable to retrieve GPS location. Please turn on Location/GPS.');
      }
    } finally {
      setIsLocating(false);
    }
  };

  const handleNavigationRecenter = async () => {
    const reqInteractSeq = userInteractSeqRef.current;
    if (userLocation) {
      setRecenterTarget({ lat: userLocation.lat, lng: userLocation.lng, seq: Date.now() });
      setCompassFollow(true);
    }

    setIsLocating(true);
    try {
      const fix = await getAccurateCurrentLocation();
      const loc = { lat: fix.lat, lng: fix.lng };
      onUpdateUserLocation?.(loc);
      if (userInteractSeqRef.current === reqInteractSeq) {
        setRecenterTarget({ lat: fix.lat, lng: fix.lng, seq: Date.now() });
        setCompassFollow(true);
      }
    } catch (err: any) {
      if (!userLocation) {
        alert(err?.message || 'Unable to retrieve GPS location. Please turn on Location/GPS.');
      }
    } finally {
      setIsLocating(false);
    }
  };

  const handleLoadNearbyCategory = async (cat: string) => {
    if (selectedNearbyCategory === cat) {
      setSelectedNearbyCategory(null);
      setOsmPlaces([]);
      return;
    }
    const anchor = viewportCenter || searchedLocation || userLocation;
    if (!anchor) {
      alert('Wait for GPS or search a city first to explore nearby places.');
      return;
    }
    setSelectedNearbyCategory(cat);
    setIsLoadingNearby(true);
    try {
      const res = await api.get('/places/osm-nearby', {
        params: { lat: anchor.lat, lng: anchor.lng, category: cat, radius: 4000 }
      });
      setOsmPlaces(res.data?.places || []);
    } catch {
      setOsmPlaces([]);
    } finally {
      setIsLoadingNearby(false);
    }
  };

  const handleSearchInputChange = (val: string) => {
    setSearchQuery(val);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);

    if (!val.trim()) {
      latestSearchIdRef.current += 1;
      setIsSearching(false);
      setSearchedLocation(null);
      setRouteDestination(null);
      setSearchResults([]);
      setIsNavigating(false);
      return;
    }

    if (val.trim().length < 2) {
      setSearchResults([]);
      return;
    }

    const reqId = ++latestSearchIdRef.current;
    searchDebounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const data = await geocodeSearch(val, userLocation);
        if (reqId === latestSearchIdRef.current) setSearchResults(data);
      } catch {
        if (reqId === latestSearchIdRef.current) setSearchResults([]);
      } finally {
        if (reqId === latestSearchIdRef.current) setIsSearching(false);
      }
    }, 320);
  };

  const handleLocationSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    latestSearchIdRef.current += 1;
    searchInputRef.current?.blur();

    const queryText = searchQuery.trim();
    if (!queryText) {
      setSearchedLocation(null);
      setRouteDestination(null);
      setSearchResults([]);
      setIsNavigating(false);
      return;
    }

    const cachedTop = searchResults[0];
    setSearchResults([]);
    setIsSearching(true);

    try {
      const data = await geocodeSearch(queryText, userLocation);
      const top = data[0] || cachedTop;
      if (top) {
        const newLoc = { lat: parseFloat(top.lat), lng: parseFloat(top.lon), name: top.display_name };
        setSearchQuery(top.display_name);
        setSearchedLocation(newLoc);
        setRouteDestination(null);
        addToSearchHistory({ name: top.display_name, address: top.display_name, lat: newLoc.lat, lng: newLoc.lng });
        onSelectPlaceToNavigate?.(newLoc);
      } else {
        alert(`No location found for "${queryText}". Try adding city or area name.`);
      }
    } catch {
      alert('Unable to search location right now. Check your internet connection.');
    } finally {
      setIsSearching(false);
      setSearchResults([]);
    }
  };

  const handleSelectSearchResult = (item: GeocodeCandidate) => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    latestSearchIdRef.current += 1;
    searchInputRef.current?.blur();

    const loc = { lat: parseFloat(item.lat), lng: parseFloat(item.lon), name: item.display_name };
    setSearchedLocation(loc);
    setRouteDestination(null);
    setIsDirectionsMode(false);
    setSearchQuery(item.display_name);
    addToSearchHistory({ name: item.display_name, address: item.display_name, lat: loc.lat, lng: loc.lng });
    onSelectPlaceToNavigate?.(loc);
    setSearchResults([]);
    const cat = (item.category || '').toLowerCase();
    const exactType =
      cat === 'country'
        ? 'Country'
        : cat === 'state'
          ? 'State'
          : ['district', 'county', 'state_district'].includes(cat)
            ? 'District'
            : ['city', 'municipality', 'administrative'].includes(cat)
              ? 'City'
              : cat === 'town'
                ? 'Town'
                : ['village', 'hamlet'].includes(cat)
                  ? 'Village'
                  : ['suburb', 'locality', 'neighbourhood'].includes(cat)
                    ? 'Locality'
                    : undefined;
    const searchZoom =
      exactType === 'Country'
        ? 4
        : exactType === 'State'
          ? 6
          : exactType === 'District'
            ? 8
            : exactType === 'City' || exactType === 'Town'
              ? 10
              : exactType === 'Village' || exactType === 'Locality'
                ? 13
                : undefined;
    handleInspectPoint(loc.lat, loc.lng, item.display_name.split(',')[0], searchZoom, exactType);
  };

  const currentNavStep = activeRoute?.steps?.[currentStepIdx] || activeRoute?.steps?.[0];

  // Build 2.5D extruded roof polygons from OSM building footprints
  const extrudedBuildings = useMemo(() => {
    if (!show3DBuildings) return [];
    return buildings.map((b) => {
      const offsetLat = (b.heightM / 111320) * 0.45;
      const offsetLng = (b.heightM / 111320) * 0.25;
      const roofCoords: [number, number][] = b.coords.map(([lat, lng]) => [lat + offsetLat, lng + offsetLng]);
      return { ...b, roofCoords };
    });
  }, [show3DBuildings, buildings]);

  const displayedPlaces: RichPlace[] = osmPlaces.length > 0 ? osmPlaces : [];
  const activeAlarmsList = locationAlarms.filter((a) => a.enabled && !a.triggered);
  const hasActiveDestAlarm = Boolean(
    activeDestination &&
      activeAlarmsList.some(
        (a) => Math.abs(a.lat - activeDestination.lat) < 0.002 && Math.abs(a.lng - activeDestination.lng) < 0.002
      )
  );

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-slate-950"
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}
    >
      {/* Google-Maps-Style Live Turn-by-Turn Navigation HUD */}
      {isNavigating && activeDestination && (
        <ActiveNavigationHUD
          isActive={isVisible}
          destinationName={activeDestination.name}
          currentStep={currentNavStep}
          steps={activeRoute?.steps || []}
          currentStepIdx={currentStepIdx}
          distToNextStepM={distToNextStepM}
          isRerouting={isRerouting}
          routeAlertMessage={routeAlertMessage}
          routeNoticeMessage={routeNoticeMessage}
          onDismissRouteAlert={() => setRouteAlertMessage(null)}
          userSpeed={userSpeed}
          effectiveHeading={effectiveHeading}
          mapBearing={isMapRotated ? smoothBearing : 0}
          compassFollow={compassFollow}
          voiceEnabled={voiceEnabled}
          mapLayer={mapLayer}
          isLocating={isLocating}
          routeDurationMins={routeDurationMins}
          routeDistanceKm={routeDistanceKm}
          routes={allRoutes}
          selectedRouteIdx={selectedRouteIdx}
          userLocation={userLocation}
          hasActiveTrip={hasActiveTrip && isGroupTripRoute}
          hasActiveAlarm={hasActiveDestAlarm}
          hasActiveLiveShare={hasActiveLiveShare}
          hasActiveSafeCheckIn={Boolean(safeCheckIn)}
          onOpenAlarm={
            onOpenAlarmModal && activeDestination
              ? () => onOpenAlarmModal({ name: activeDestination.name, lat: activeDestination.lat, lng: activeDestination.lng })
              : undefined
          }
          onOpenLiveShare={onOpenLiveShare}
          onOpenRoadAlert={() => setRoadAlertModalState({ open: true, alert: null })}
          onOpenSafeRide={onOpenSafeRide}
          onSendPitStop={onSendPitStop}
          onOpenChat={() => onOpenChat?.()}
          onToggleCompass={() => setCompassFollow((v) => !v)}
          onToggleVoice={() => setVoiceEnabled((v) => !v)}
          onChangeMapLayer={setMapLayer}
          onRecenterLocation={handleNavigationRecenter}
          onExitNavigation={handleToggleNavigation}
          onSelectRouteIdx={handleSelectRouteOption}
          onAddStop={(pt) => {
            setRouteStops((prev) => (prev.length >= 6 ? prev : [...prev, pt]));
          }}
          onFocusStep={(lat, lng) => {
            setCompassFollow(false);
            setRecenterTarget({ lat, lng, seq: Date.now() });
          }}
          onFitRouteOverview={() => {
            setCompassFollow(false);
            setOverviewSeq((s) => s + 1);
          }}
        />
      )}

      {/* Floating Search Bar + Nearby Shops Bar */}
      {!isNavigating && !isDirectionsMode && (
        <div className="absolute top-3 left-3 right-3 md:left-auto md:right-4 md:w-[440px] z-20 flex flex-col gap-2">
          <form
            onSubmit={handleLocationSearch}
            className="flex items-center gap-1.5 bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-2xl p-1.5 shadow-2xl"
          >
            <Search className="w-4 h-4 text-indigo-400 ml-2 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              enterKeyHint="search"
              placeholder="Search place"
              value={searchQuery}
              onChange={(e) => handleSearchInputChange(e.target.value)}
              className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none px-1.5"
            />
            {isSearching && <Loader2 className="w-4 h-4 animate-spin text-indigo-400 shrink-0 mr-1" />}
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults([]);
                  setSearchedLocation(null);
                  setRouteDestination(null);
                  setIsNavigating(false);
                }}
                className="text-slate-400 hover:text-white p-1 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleVoiceSearch}
              className={`w-9 h-9 rounded-full border text-xs font-semibold flex items-center justify-center transition-all shrink-0 ${
                isListeningVoice
                  ? 'bg-rose-600 border-rose-400 text-white animate-pulse'
                  : 'bg-slate-800 border-slate-700 text-indigo-300 hover:text-white'
              }`}
              title={isListeningVoice ? 'Stop Listening' : 'Voice Search'}
            >
              {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <div
              ref={layerMenuRef}
              className="relative shrink-0"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMapLayerMenu((v) => !v);
                }}
                className={`w-9 h-9 rounded-full border text-xs font-semibold flex items-center justify-center transition-all ${
                  showMapLayerMenu || mapLayer !== 'default'
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
                title="Map Type"
                aria-label="Choose Map Type"
              >
                <Layers className="w-4 h-4" />
              </button>

              {showMapLayerMenu && (
                <div
                  className="absolute right-0 top-11 w-52 bg-slate-900 border border-slate-700 rounded-2xl p-2.5 shadow-2xl z-30 space-y-2"
                  style={{ backgroundColor: '#0f172a' }}
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
                      Map Type
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowMapLayerMenu(false);
                      }}
                      className="p-0.5 text-slate-400 hover:text-white"
                      aria-label="Close map type menu"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {MAP_TYPE_OPTIONS.map((opt) => {
                      const active = mapLayer === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMapLayer(opt.id);
                            setShowMapLayerMenu(false);
                          }}
                          className={`w-full text-left p-2 rounded-xl border transition-all flex items-center gap-2.5 ${
                            active
                              ? 'bg-indigo-600/25 border-indigo-400 text-white'
                              : 'bg-slate-800/80 border-slate-700/80 text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          <span
                            className="w-8 h-8 rounded-full border border-white/20 shrink-0 flex items-center justify-center shadow-inner"
                            style={{ background: opt.swatch }}
                          >
                            {active ? (
                              <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                            ) : (
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-white/70"
                                style={{ backgroundColor: opt.dot }}
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-extrabold leading-tight truncate">
                              {opt.label}
                            </span>
                            <span className="block text-[10px] text-slate-400 leading-tight truncate">
                              {opt.subtitle}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </form>

          {/* Optional Nearby Explorer Pills (only shown when Store button toggled) */}
          {showNearbyBar && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {[
                { id: 'food', label: 'Food' },
                { id: 'fuel', label: 'Fuel / EV' },
                { id: 'hospital', label: 'Hospitals' },
                { id: 'stay', label: 'Stays' },
                { id: 'atm', label: 'ATMs' },
                { id: 'sights', label: 'Sights' }
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleLoadNearbyCategory(c.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border whitespace-nowrap shadow transition-all ${
                    selectedNearbyCategory === c.id
                      ? 'bg-indigo-600 text-white border-indigo-400'
                      : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {c.label}
                </button>
              ))}
              {isLoadingNearby && <Loader2 className="w-4 h-4 animate-spin text-indigo-400 shrink-0 ml-1" />}
            </div>
          )}

          {/* 1-Tap Daily Commute Cards (Home / Work / College with live traffic & shortest ETA) */}
          {!showNearbyBar && searchResults.length === 0 && !selectedPlaceDetail && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(['home', 'work', 'college'] as CommuteSlotKey[]).map((slotKey) => {
                const slot = commutePlaces[slotKey];
                if (!slot) return null;
                const eta = commuteEtas[slotKey];
                const SlotIcon = slotKey === 'home' ? Home : slotKey === 'work' ? Briefcase : GraduationCap;
                const dotColor =
                  eta?.trafficState === 'heavy'
                    ? 'bg-rose-400'
                    : eta?.trafficState === 'moderate'
                      ? 'bg-amber-400'
                      : 'bg-emerald-400';
                return (
                  <button
                    key={slotKey}
                    type="button"
                    onClick={() => openDirectionsForPlace({ lat: slot.lat, lng: slot.lng, name: slot.name })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/92 hover:bg-slate-800 text-slate-100 border border-slate-700/90 text-[11px] font-bold shadow-lg whitespace-nowrap shrink-0 transition-all active:scale-95"
                  >
                    <SlotIcon className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{slot.label}</span>
                    {eta && (
                      <>
                        <span className={`w-1.5 h-1.5 rounded-full ${dotColor} shrink-0`} />
                        <span className="text-cyan-300 font-extrabold">{eta.durationMins}m</span>
                      </>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setIsCommuteModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-900/85 hover:bg-slate-800 text-slate-300 border border-slate-700/80 text-[11px] font-bold shadow-md whitespace-nowrap shrink-0 transition-all active:scale-95"
                title="Set Home / Work / College Commute"
              >
                <Home className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span>
                  {commutePlaces.home || commutePlaces.work || commutePlaces.college
                    ? 'Edit Commute'
                    : 'Home / Work'}
                </span>
              </button>
            </div>
          )}

          {/* Geocoding Search Dropdown Results */}
          {searchResults.length > 0 && (
            <div className="bg-slate-900/95 border border-slate-700 rounded-2xl p-2 shadow-2xl space-y-1 max-h-56 overflow-y-auto">
              <span className="text-[10px] font-bold text-slate-400 px-2 uppercase">
                Search Results ({searchResults.length})
              </span>
              {searchResults.map((res, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSelectSearchResult(res)}
                  className="w-full text-left p-2 hover:bg-indigo-950/80 rounded-xl text-xs text-slate-200 border border-transparent hover:border-indigo-500/40 flex items-start gap-2 transition-all"
                >
                  <MapPin className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <span className="line-clamp-2 block">{res.display_name}</span>
                    {(res.distanceKm != null || res.category) && (
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {res.distanceKm != null && (
                          <span className="text-[10px] font-bold text-emerald-400">{res.distanceKm} km</span>
                        )}
                        {res.category && (
                          <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
                            {res.category}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Active Travel Alarm Quick Pill */}
          {activeAlarmsList.length > 0 && onOpenAlarmModal && (
            <button
              type="button"
              onClick={() => onOpenAlarmModal(null)}
              className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/95 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold shadow-lg border border-amber-300 transition-all active:scale-95"
            >
              <BellRing className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-[240px]">
                Alarm: {activeAlarmsList[0].name.split(',')[0]} (@ {formatRadiusLabel(activeAlarmsList[0].radiusM)})
                {activeAlarmsList.length > 1 ? ` +${activeAlarmsList.length - 1}` : ''}
              </span>
            </button>
          )}

          {/* Active Live Browser Tracking Link Pill */}
          {hasActiveLiveShare && onOpenLiveShare && (
            <button
              type="button"
              onClick={onOpenLiveShare}
              className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/95 hover:bg-emerald-400 text-slate-950 text-[11px] font-extrabold shadow-lg border border-emerald-300 transition-all active:scale-95"
            >
              <Radio className="w-3.5 h-3.5 shrink-0 animate-pulse" />
              <span>Live Link Active · Share / Stop</span>
            </button>
          )}

          {/* Active Safe-Ride Check-In Guard Pill */}
          {safeCheckIn && onOpenSafeRide && (
            <button
              type="button"
              onClick={onOpenSafeRide}
              className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-teal-500/95 hover:bg-teal-400 text-slate-950 text-[11px] font-extrabold shadow-lg border border-teal-200 transition-all active:scale-95"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 animate-pulse" />
              <span>Safe-Ride: {formatCountdownMmSs(Math.max(0, safeCheckIn.checkInAt - safeNowMs))} · I&apos;m Safe</span>
            </button>
          )}

          {/* Active Parked Vehicle & Offline Breadcrumb Pills */}
          {(parkedSpot || (breadcrumbTrail && breadcrumbTrail.points.length > 0)) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {parkedSpot && (
                <button
                  type="button"
                  onClick={() => setParkingModalState({ open: true, tab: 'parking' })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600/95 hover:bg-indigo-500 text-white text-[11px] font-extrabold shadow-lg border border-indigo-400 transition-all active:scale-95"
                >
                  <Car className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[180px]">
                    P: {parkedSpot.floorNote || parkedSpot.label}
                    {userLocation
                      ? ` · ${formatDistanceShort(getDistanceKm(userLocation.lat, userLocation.lng, parkedSpot.lat, parkedSpot.lng))}`
                      : ''}
                  </span>
                </button>
              )}
              {breadcrumbTrail && breadcrumbTrail.points.length > 0 && (
                <button
                  type="button"
                  onClick={() => setParkingModalState({ open: true, tab: 'trail' })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-extrabold shadow-lg border transition-all active:scale-95 ${
                    breadcrumbTrail.isReturning
                      ? 'bg-amber-500/95 text-slate-950 border-amber-300'
                      : 'bg-emerald-600/95 text-white border-emerald-400'
                  }`}
                >
                  {breadcrumbTrail.isReturning ? (
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Footprints className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {breadcrumbTrail.isReturning ? 'Backtrack' : 'Trail'} ·{' '}
                    {formatDistanceShort(computeTrailTotalKm(breadcrumbTrail.points))}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Top-Right Red & White North Compass (shown whenever map is rotated via compass OR 2-finger twist) */}
      {!isKeyboardOpen && !isNavigating && isMapRotated && (
        <button
          type="button"
          onClick={handleResetNorth}
          className={`absolute ${
            isDirectionsMode ? 'top-44' : 'top-20'
          } right-3 z-20 w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl border border-slate-200 flex items-center justify-center active:scale-95 transition-all`}
          title="Reset North-Up"
          aria-label="Reset map to North-Up"
        >
          <svg
            viewBox="0 0 24 24"
            className="w-6 h-6"
            style={{
              transform: `rotate(${(-smoothBearing).toFixed(1)}deg)`,
              transition: isTwistingMap
                ? 'none'
                : isHeadingUpActive
                  ? 'transform 60ms linear'
                  : 'transform 260ms ease-out'
            }}
          >
            <polygon points="12,3 15.2,12 8.8,12" fill="#dc2626" />
            <polygon points="12,21 15.2,12 8.8,12" fill="#cbd5e1" stroke="#94a3b8" strokeWidth="0.4" />
            <circle cx="12" cy="12" r="1.4" fill="#ffffff" />
          </svg>
        </button>
      )}

      {/* Right Floating Map Controls: Separate Heading-Up Compass, Current Location, and Directions */}
      {!isKeyboardOpen && !isNavigating && (
        <div
          className={`absolute ${
            isDirectionsMode && !isNavigating
              ? 'bottom-56'
              : selectedPlaceDetail
                ? 'bottom-44'
                : 'bottom-6'
          } right-3 z-20 flex flex-col gap-2.5 items-center transition-all`}
        >
          {/* Waze-Style Report Road Hazard Circle */}
          <button
            type="button"
            onClick={() => setRoadAlertModalState({ open: true, alert: null })}
            className="w-11 h-11 rounded-full bg-white hover:bg-amber-50 text-amber-600 shadow-2xl border border-slate-200 flex items-center justify-center transition-all duration-200 active:scale-90 relative"
            title="Report Road Alert (Accident, Police, Traffic, Waterlogging)"
            aria-label="Report Road Hazard"
          >
            <AlertTriangle className="w-5 h-5" />
            {roadAlerts.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-amber-500 border-2 border-white" />
            )}
          </button>

          {/* Dedicated 1-Tap Vehicle Parking & Offline Breadcrumb Trail Button */}
          {!isDirectionsMode && (
            <button
              type="button"
              onClick={() =>
                setParkingModalState({
                  open: true,
                  tab: breadcrumbTrail?.isRecording || breadcrumbTrail?.isReturning ? 'trail' : 'parking'
                })
              }
              className={`w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl flex items-center justify-center transition-all duration-200 active:scale-90 relative ${
                breadcrumbTrail?.isReturning
                  ? 'border-2 border-amber-500 text-amber-600 ring-2 ring-amber-300/60'
                  : breadcrumbTrail?.isRecording
                    ? 'border-2 border-emerald-500 text-emerald-600 ring-2 ring-emerald-300/60'
                    : parkedSpot
                      ? 'border-2 border-indigo-500 text-indigo-600 ring-2 ring-indigo-300/60'
                      : 'border border-slate-200 text-slate-800'
              }`}
              title="1-Tap Parking Finder & Offline Trail"
              aria-label="Vehicle Parking and Offline Breadcrumb Trail"
            >
              {breadcrumbTrail?.isRecording || breadcrumbTrail?.isReturning ? (
                <Footprints className="w-5 h-5" />
              ) : (
                <Car className="w-5 h-5" />
              )}
              {(parkedSpot || breadcrumbTrail?.isRecording || breadcrumbTrail?.isReturning) && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                    breadcrumbTrail?.isReturning
                      ? 'bg-amber-500 animate-pulse'
                      : breadcrumbTrail?.isRecording
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-indigo-600'
                  }`}
                />
              )}
            </button>
          )}

          {/* Dedicated White / Blue Heading-Up Compass Toggle */}
          <button
            type="button"
            onClick={handleToggleHeadingCompass}
            disabled={isLocating}
            className={`w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl flex items-center justify-center transition-all duration-200 active:scale-90 ${
              locationMode === 'compass'
                ? 'border-2 border-blue-500 ring-2 ring-blue-300/60 text-blue-600'
                : 'border border-slate-200 text-slate-800'
            }`}
            title={
              locationMode === 'compass'
                ? 'Disable Compass Heading-Up'
                : 'Enable Compass Heading-Up'
            }
            aria-label={
              locationMode === 'compass'
                ? 'Disable Compass Heading-Up'
                : 'Enable Compass Heading-Up'
            }
          >
            <Compass
              className={`w-5 h-5 ${
                locationMode === 'compass' ? 'text-blue-600' : 'text-slate-800'
              }`}
            />
          </button>

          {/* Dedicated Current Location Recenter Button */}
          <button
            type="button"
            onClick={handleCenterCurrentLocation}
            disabled={isLocating}
            className={`w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl flex items-center justify-center transition-all duration-200 active:scale-90 ${
              locationMode === 'centered'
                ? 'border-2 border-blue-500/80 text-blue-600'
                : 'border border-slate-200 text-slate-800'
            }`}
            title="Center on My Location"
            aria-label="Center on My Location"
          >
            {isLocating ? (
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
            ) : (
              <LocateFixed
                className={`w-5 h-5 ${
                  locationMode === 'centered' ? 'text-blue-600' : 'text-slate-800'
                }`}
              />
            )}
          </button>

          {/* Directions */}
          {!isDirectionsMode && (
            <button
              onClick={() => setShowDirectionModal(true)}
              className="w-12 h-12 bg-gradient-to-tr from-cyan-600 via-teal-500 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white rounded-full shadow-2xl shadow-cyan-500/30 flex items-center justify-center transition-all duration-200 active:scale-90 group border border-cyan-300/40"
              title="Get Directions"
            >
              <CornerUpRight className="w-5 h-5 group-hover:scale-110 transition-transform" />
            </button>
          )}
        </div>
      )}

      {/* Optional Meeting Point Card */}
      {hasActiveTrip && meetingPointSuggestion && (
        <div className="absolute bottom-6 left-3 right-16 sm:right-4 z-20 max-w-lg mx-auto bg-slate-900/95 backdrop-blur-md border-2 border-emerald-500/60 rounded-2xl p-3.5 shadow-2xl text-slate-100">
          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[11px] font-bold border border-emerald-500/40">
            Optional Meeting Point (+{meetingPointSuggestion.avgDetourMins}m avg detour)
          </span>
          <h3 className="text-sm sm:text-base font-bold text-white mt-1.5">📍 {meetingPointSuggestion.name}</h3>
          <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">
            {meetingPointSuggestion.rationale.join(' • ')}
          </p>
          <div className="flex items-center gap-2 mt-2.5">
            <button
              onClick={() => onAcceptMeetingPoint?.(meetingPointSuggestion)}
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1"
            >
              <Check className="w-4 h-4" /> Accept
            </button>
            <button
              onClick={() => onAcceptMeetingPoint?.(null as any)}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold border border-slate-700"
            >
              Ignore
            </button>
          </div>
        </div>
      )}

      {/* Google-Maps-Style Directions Preview Overlay */}
      {isDirectionsMode && !isNavigating && activeDestination && (
        <DirectionsPanel
          isActive={isVisible}
          groupMemberCount={Math.max(1, groupMembers.length)}
          origin={routeOrigin}
          destination={activeDestination}
          stops={routeStops}
          userLocation={userLocation}
          travelMode={travelMode}
          modeEtas={modeEtas}
          routes={allRoutes}
          selectedRouteIdx={selectedRouteIdx}
          isLoadingRoute={isLoadingRoute}
          showTrafficLayer={showTrafficLayer}
          avoidTolls={avoidTolls}
          searchHistory={searchHistory}
          onClose={exitDirectionsMode}
          onChangeTravelMode={setTravelMode}
          onSelectRouteIdx={setSelectedRouteIdx}
          onToggleTraffic={() => setShowTrafficLayer((v) => !v)}
          onToggleAvoidTolls={() => setAvoidTolls((v) => !v)}
          onChangeOrigin={(pt) => setRouteOrigin(pt)}
          onChangeDestination={(pt) => {
            const loc = { lat: pt.lat, lng: pt.lng, name: pt.name };
            setRouteDestination(loc);
            setSearchedLocation(loc);
          }}
          onSwapEndpoints={() => {
            if (!effectiveOrigin || !activeDestination) return;
            const prevDest = { ...activeDestination };
            const prevOrigin = { ...effectiveOrigin };
            setRouteOrigin(prevDest);
            setRouteDestination(prevOrigin);
            setSearchedLocation(prevOrigin);
          }}
          onAddStop={(pt) => {
            setRouteStops((prev) => (prev.length >= 6 ? prev : [...prev, pt]));
          }}
          onRemoveStop={(index) => {
            setRouteStops((prev) => prev.filter((_, idx) => idx !== index));
          }}
          onStartNavigation={handleToggleNavigation}
          onFocusStep={(lat, lng) => setRecenterTarget({ lat, lng, seq: Date.now() })}
          onUpdateUserLocation={onUpdateUserLocation}
          onRouteWeatherPointsChange={setRouteWeatherPoints}
        />
      )}

      {/* Main Full-Height Interactive Leaflet Map Component */}
      <div
        ref={mapShellRef}
        className="absolute inset-0 z-0 overflow-hidden"
        style={
          {
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 0,
            touchAction: 'none',
            '--map-counter-rot': `${-visualAngleDeg}deg`,
            '--map-counter-trans': isTwistingMap
              ? 'none'
              : isHeadingUpActive
                ? 'transform 60ms linear'
                : 'transform 260ms ease-out'
          } as React.CSSProperties
        }
      >
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: `${activeCanvasW}px`,
            height: `${activeCanvasH}px`,
            transform: `translate(-50%, -50%) rotate(${visualAngleDeg}deg)`,
            transition: isTwistingMap
              ? 'none'
              : isHeadingUpActive
                ? 'transform 60ms linear'
                : 'transform 260ms ease-out',
            transformOrigin: 'center center'
          }}
        >
        <MapContainer
          center={[
            searchedLocation ? searchedLocation.lat : userLocation ? userLocation.lat : 20.5937,
            searchedLocation ? searchedLocation.lng : userLocation ? userLocation.lng : 78.9629
          ]}
          zoom={searchedLocation ? 15 : userLocation ? 16 : 5}
          zoomSnap={0}
          zoomDelta={0.5}
          bounceAtZoomLimits={false}
          minZoom={2}
          maxZoom={20}
          inertia={true}
          zoomControl={false}
          attributionControl={false}
          className="w-full h-full"
          style={{ height: '100%', width: '100%', overflow: 'visible' }}
        >
          <CachedMapTileLayer mapLayer={mapLayer} />
          <ViewportObserver
            padX={canvasPadX}
            padY={canvasPadY}
            onCenterChange={setViewportCenter}
            onUserInteract={() => {
              userInteractSeqRef.current += 1;
            }}
            onUserDrag={() => {
              setLocationMode('free');
              setCompassFollow(false);
            }}
          />
          <RotatedMapGestureController
            shellRef={mapShellRef}
            visualAngleDeg={visualAngleDeg}
            currentBearing={rawBearing}
            isRotated={isMapRotated}
            justTwistedAtRef={justTwistedAtRef}
            onStartTwist={() => {
              setIsTwistingMap(true);
              setCompassFollow(false);
              setLocationMode('free');
            }}
            onTwistBearing={(nextB) => setManualBearing(nextB)}
            onEndTwist={(finalB) => {
              setManualBearing(finalB);
              setIsTwistingMap(false);
            }}
            onUserInteract={() => {
              userInteractSeqRef.current += 1;
            }}
            onUserDrag={() => {
              setLocationMode('free');
              setCompassFollow(false);
            }}
          />
          <MapTapInspector
            disabled={isNavigating || isDirectionsMode}
            shellRef={mapShellRef}
            visualAngleDeg={visualAngleDeg}
            isRotated={isMapRotated}
            justTwistedAtRef={justTwistedAtRef}
            onMapTap={() => setActiveMemberTag(null)}
            onInspect={(lat, lng, zoom) => handleInspectPoint(lat, lng, undefined, zoom)}
          />
          <MapRecenter
            userLocation={userLocation}
            searchedLocation={searchedLocation}
            recenterTarget={recenterTarget}
            compassFollow={compassFollow}
            locationMode={locationMode}
            isNavigating={isNavigating}
            activeCanvasW={activeCanvasW}
            activeCanvasH={activeCanvasH}
            isVisible={isVisible}
          />
          {routeBounds && (
            <MapFitBounds
              bounds={routeBounds}
              isDirectionsMode={isDirectionsMode}
              isNavigating={isNavigating}
              isVisible={isVisible}
              overviewSeq={overviewSeq}
              padX={canvasPadX}
              padY={canvasPadY}
              routeKey={
                activeDestination
                  ? `${routeOrigin ? `${routeOrigin.lat.toFixed(4)},${routeOrigin.lng.toFixed(4)}` : effectiveRouteOrigin ? 'gps' : ''},${activeDestination.lat.toFixed(4)},${activeDestination.lng.toFixed(4)},${travelMode},${avoidTolls},${stops.length},${routeStopsKey},${isDirectionsMode ? 1 : 0}`
                  : ''
              }
            />
          )}

          {/* 2.5D/3D Building Polygons */}
          {show3DBuildings &&
            extrudedBuildings.map((b) => (
              <React.Fragment key={b.id}>
                <Polygon
                  positions={b.coords}
                  pathOptions={{ color: '#0f172a', fillColor: '#1e293b', fillOpacity: 0.65, weight: 1 }}
                />
                <Polygon
                  positions={b.roofCoords}
                  pathOptions={{ color: '#38bdf8', fillColor: '#334155', fillOpacity: 0.85, weight: 1.2 }}
                >
                  <Popup>
                    <div className="text-xs font-sans text-slate-900">
                      <strong>{b.name}</strong>
                      <p>Est. Height: ~{Math.round(b.heightM)}m</p>
                    </div>
                  </Popup>
                </Polygon>
              </React.Fragment>
            ))}

          {/* Other Group Members' Unique Unmerged Route Branches (stops cleanly where merging into an ahead member or YOUR Violet trunk) */}
          {memberRouteBranches.map(({ member: m, branchCoords, color: routeColor }) => {
            const labelPt = branchCoords[Math.floor(branchCoords.length / 2)];
            return (
              <React.Fragment key={`member-route-${m.id}`}>
                <Polyline
                  positions={branchCoords}
                  color="#0f172a"
                  weight={7.5}
                  opacity={0.5}
                  lineCap="round"
                  lineJoin="round"
                />
                <Polyline
                  positions={branchCoords}
                  color={routeColor}
                  weight={4.5}
                  opacity={0.96}
                  lineCap="round"
                  lineJoin="round"
                />
                <Marker
                  position={labelPt}
                  icon={createMemberRouteLabelIcon(m.name, m.selected_route?.durationMins, routeColor)}
                  zIndexOffset={380}
                >
                  <Popup>
                    <div className="p-1 text-slate-900 text-xs font-sans space-y-0.5">
                      <strong className="block">{m.name}&apos;s Route Branch</strong>
                      <p className="text-slate-600 capitalize">
                        Mode: {(m.selected_route?.travelMode || 'driving').replace('_', ' ')}
                        {m.selected_route?.durationMins ? ` • ${m.selected_route.durationMins} min` : ''}
                        {m.selected_route?.distanceKm ? ` • ${m.selected_route.distanceKm} km` : ''}
                      </p>
                    </div>
                  </Popup>
                </Marker>
              </React.Fragment>
            );
          })}

          {/* Unselected Alternate Routes with Google-Maps-style clickable ETA pills */}
          {allRoutes.map((rt, idx) => {
            if (idx === selectedRouteIdx || rt.coords.length < 2) return null;
            const labelPt = findDivergentRoutePoint(rt.coords, routePoints);
            return (
              <React.Fragment key={`alt-${idx}-${rt.distanceKm}`}>
                <Polyline
                  positions={rt.coords}
                  color="#334155"
                  weight={8}
                  opacity={0.5}
                  lineCap="round"
                  lineJoin="round"
                  eventHandlers={{
                    click: () => handleSelectRouteOption(idx)
                  }}
                />
                <Polyline
                  positions={rt.coords}
                  color="#94a3b8"
                  weight={5}
                  opacity={0.9}
                  lineCap="round"
                  lineJoin="round"
                  eventHandlers={{
                    click: () => handleSelectRouteOption(idx)
                  }}
                />
                <Marker
                  position={labelPt}
                  icon={createAltRouteLabelIcon(rt.durationMins, rt.distanceKm)}
                  zIndexOffset={400}
                  eventHandlers={{
                    click: (e) => {
                      L.DomEvent.stopPropagation(e);
                      handleSelectRouteOption(idx);
                    }
                  }}
                />
              </React.Fragment>
            );
          })}

          {/* Selected Active Route (Solo Travel = Blue/Traffic, Group Trip = Light/Dark Violet) */}
          {routePoints.length > 1 && (() => {
            const hasLiveSplit = isNavigating && activeRouteProjection !== null;
            const traveledPts = hasLiveSplit ? activeRouteProjection.traveledCoords : [];
            const remainingPts = hasLiveSplit ? activeRouteProjection.remainingCoords : routePoints;
            const isGroupViolet = hasActiveTrip && isGroupTripRoute;
            const useSegmentedColors =
              !isGroupViolet && (showTrafficLayer || activeRoute?.isTransit) && remainingSpeedSegments.length > 0;

            const traveledOutlineColor = isGroupViolet ? '#8b5cf6' : '#64748b';
            const traveledInnerColor = isGroupViolet ? '#ddd6fe' : '#cbd5e1';
            const activeOutlineColor = isGroupViolet ? '#3b0764' : '#1e3a8a';
            const activeInnerColor = isGroupViolet ? '#7c3aed' : '#2563eb';
            const walkOutlineColor = isGroupViolet ? '#3b0764' : '#0f172a';
            const walkInnerColor = isGroupViolet ? '#7c3aed' : '#0ea5e9';
            const walkTraveledOutlineColor = isGroupViolet ? '#7c3aed' : '#475569';
            const walkTraveledInnerColor = isGroupViolet ? '#ddd6fe' : '#cbd5e1';

            return (
              <>
                {travelMode === 'walking' ? (
                  <>
                    {/* Already traveled portion (faded light dotted line) */}
                    {traveledPts.length > 1 && (
                      <>
                        <Polyline
                          positions={traveledPts}
                          color={walkTraveledOutlineColor}
                          weight={7}
                          opacity={isGroupViolet ? 0.35 : 0.22}
                          dashArray="2, 11"
                          lineCap="round"
                          lineJoin="round"
                        />
                        <Polyline
                          positions={traveledPts}
                          color={walkTraveledInnerColor}
                          weight={5}
                          opacity={isGroupViolet ? 0.85 : 0.62}
                          dashArray="2, 11"
                          lineCap="round"
                          lineJoin="round"
                        />
                      </>
                    )}
                    {/* Remaining portion (bright dotted sky-blue for travel / dark violet for group trip) */}
                    {remainingPts.length > 1 && (
                      <>
                        <Polyline
                          positions={remainingPts}
                          color={walkOutlineColor}
                          weight={8}
                          opacity={isGroupViolet ? 0.55 : 0.35}
                          dashArray="2, 11"
                          lineCap="round"
                          lineJoin="round"
                        />
                        <Polyline
                          positions={remainingPts}
                          color={walkInnerColor}
                          weight={6}
                          opacity={0.98}
                          dashArray="2, 11"
                          lineCap="round"
                          lineJoin="round"
                        />
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {/* Already traveled portion (Start -> Current Location: light gray/blue for travel, light violet for group trip) */}
                    {traveledPts.length > 1 && (
                      <>
                        <Polyline
                          positions={traveledPts}
                          color={traveledOutlineColor}
                          weight={9}
                          opacity={isGroupViolet ? 0.48 : 0.38}
                          lineCap="round"
                          lineJoin="round"
                        />
                        <Polyline
                          positions={traveledPts}
                          color={traveledInnerColor}
                          weight={5}
                          opacity={isGroupViolet ? 0.9 : 0.82}
                          lineCap="round"
                          lineJoin="round"
                        />
                      </>
                    )}
                    {/* Remaining portion (Current Location -> Destination: dark blue/traffic for travel, dark violet for group trip) */}
                    {remainingPts.length > 1 && (
                      <>
                        <Polyline
                          positions={remainingPts}
                          color={activeOutlineColor}
                          weight={10}
                          opacity={0.88}
                          lineCap="round"
                          lineJoin="round"
                        />
                        {useSegmentedColors ? (
                          remainingSpeedSegments.map((seg, idx) => (
                            <Polyline
                              key={`seg-${idx}`}
                              positions={seg.positions}
                              color={seg.color}
                              weight={6}
                              opacity={0.98}
                              lineCap="round"
                              lineJoin="round"
                            />
                          ))
                        ) : (
                          <Polyline
                            positions={remainingPts}
                            color={activeInnerColor}
                            weight={6}
                            opacity={0.98}
                            lineCap="round"
                            lineJoin="round"
                          />
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            );
          })()}

          {/* Traffic Signals & Toll Booth Markers */}
          {showTrafficLayer &&
            signalMarkers.map((sig) => (
              <Marker key={sig.id} position={[sig.lat, sig.lng]} icon={createPlaceIcon('signals')}>
                <Popup>
                  <div className="p-1 text-slate-900 text-xs font-sans">
                    <strong>🚦 {sig.name}</strong>
                  </div>
                </Popup>
              </Marker>
            ))}

          {/* Transit Station / Bus Stop Markers */}
          {travelMode === 'transit' &&
            transitStops.map((ts) => (
              <Marker key={ts.id} position={[ts.lat, ts.lng]} icon={createTransitIcon(ts.transitType)}>
                <Popup>
                  <div className="p-1 text-slate-900 text-xs font-sans">
                    <strong>{ts.name}</strong>
                    <p className="capitalize">Type: {ts.transitType}</p>
                    {ts.lines && <p>Lines: {ts.lines}</p>}
                    <p>{ts.distanceKm} km away</p>
                  </div>
                </Popup>
              </Marker>
            ))}

          {/* Searched Location Pin */}
          {searchedLocation && (
            <Marker position={[searchedLocation.lat, searchedLocation.lng]} icon={createSearchPinIcon()}>
              <Popup>
                <div className="p-1 text-slate-900 max-w-xs font-sans space-y-1.5">
                  <strong className="text-sm text-rose-600 block">🎯 Searched Location</strong>
                  <p className="text-xs font-semibold text-slate-800">{searchedLocation.name}</p>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => {
                        setIsGroupTripRoute(false);
                        setRouteDestination(searchedLocation);
                        handleToggleNavigation();
                      }}
                      className="flex-1 bg-indigo-600 text-white font-bold py-1.5 px-2 rounded text-xs shadow"
                    >
                      {isNavigating ? 'Exit Nav' : 'Navigate'}
                    </button>
                    <button
                      onClick={() => setStreetViewTarget(searchedLocation)}
                      className="bg-cyan-600 text-white font-bold py-1.5 px-2 rounded text-xs shadow flex items-center gap-1"
                    >
                      <Camera className="w-3 h-3" /> View
                    </button>
                    <button
                      onClick={() =>
                        handleInspectPoint(
                          searchedLocation.lat,
                          searchedLocation.lng,
                          searchedLocation.name.split(',')[0]
                        )
                      }
                      className="bg-slate-800 text-white font-bold py-1.5 px-2 rounded text-xs shadow flex items-center"
                      title="Place Details"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Co-located User & Group Members: Single Circle (1), 2..5 Teardrop Petals (2-5), or 5 Petals + '+' (6+) */}
          {markerClusters.map((cluster) => {
            const isSnappedToRoute =
              cluster.containsSelf &&
              isNavigating &&
              activeRouteProjection != null &&
              activeRouteProjection.distanceM <= 35;
            const anchorPos: [number, number] =
              cluster.containsSelf && isSnappedToRoute && activeRouteProjection
                ? activeRouteProjection.projectedPoint
                : [cluster.lat, cluster.lng];

            const accRadius =
              cluster.containsSelf && userAccuracy != null && Number.isFinite(userAccuracy) && userAccuracy > 10
                ? Math.min(250, userAccuracy)
                : 0;

            const accuracyCircleEl =
              accRadius > 0 ? (
                <Circle
                  key={`acc-${cluster.key}`}
                  center={anchorPos}
                  radius={accRadius}
                  pathOptions={{
                    color: isGroupViolet ? '#7c3aed' : '#2563eb',
                    weight: 1.2,
                    opacity: 0.42,
                    fillColor: isGroupViolet ? '#a78bfa' : '#38bdf8',
                    fillOpacity: 0.14
                  }}
                  interactive={false}
                />
              ) : null;

            // Case 1: Single member alone at this spot -> normal circle (or gliding nav arrow for self)
            if (cluster.items.length === 1) {
              const single = cluster.items[0];
              if (single.isSelf) {
                const arrowHeadingDeg =
                  effectiveHeading != null && Number.isFinite(effectiveHeading)
                    ? isHeadingUpActive
                      ? rawBearing
                      : effectiveHeading
                    : null;
                return (
                  <React.Fragment key={`self-${cluster.key}`}>
                    {accuracyCircleEl}
                    <SmoothUserMarker
                      position={anchorPos}
                      icon={currentUserMarkerIcon}
                      headingDeg={arrowHeadingDeg}
                      onClick={() => openSingleMemberTag(single.id, cluster.key)}
                    />
                  </React.Fragment>
                );
              }

              return (
                <Marker
                  key={`member-${single.id}`}
                  position={anchorPos}
                  icon={createUserIcon(single.name, single.avatar, false, single.color)}
                  eventHandlers={{
                    click: (e) => {
                      L.DomEvent.stopPropagation(e);
                      openSingleMemberTag(single.id, cluster.key);
                    }
                  }}
                />
              );
            }

            // Case 2: 2..5 (or 5+ with '+') co-located members -> Flower Teardrop Pinwheel Marker
            return (
              <React.Fragment key={`cluster-${cluster.key}`}>
                {accuracyCircleEl}
                <Marker
                  position={anchorPos}
                  icon={createFlowerClusterIcon(cluster.items)}
                  zIndexOffset={cluster.containsSelf ? 920 : 450}
                  eventHandlers={{
                    click: (e) => {
                      L.DomEvent.stopPropagation(e);
                      const targetEl = e.originalEvent?.target as HTMLElement | null;
                      const plusHit = targetEl?.closest?.('[data-petal-plus]');
                      if (plusHit) {
                        openClusterMemberList(cluster.key, cluster.items);
                        return;
                      }
                      const petalHit = targetEl?.closest?.('[data-petal-id]') as HTMLElement | null;
                      const safeId = petalHit?.getAttribute?.('data-petal-id');
                      if (safeId) {
                        const match = cluster.items.find((it) => it.id.replace(/[^a-zA-Z0-9_-]/g, '') === safeId);
                        if (match) {
                          openSingleMemberTag(match.id, cluster.key);
                          return;
                        }
                      }
                      openClusterMemberList(cluster.key, cluster.items);
                    }
                  }}
                />
              </React.Fragment>
            );
          })}

          {/* Meeting Point Marker */}
          {hasActiveTrip && meetingPointSuggestion && (
            <Marker
              position={[meetingPointSuggestion.lat, meetingPointSuggestion.lng]}
              icon={createMeetingPointIcon()}
            >
              <Popup>
                <div className="p-1 text-slate-900 font-sans">
                  <strong className="text-sm font-bold text-emerald-700">🤝 Suggested Meeting Point</strong>
                  <p className="text-xs font-semibold">{meetingPointSuggestion.name}</p>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Live OpenStreetMap Nearby Places Markers */}
          {displayedPlaces.map((p) => (
            <Marker
              key={p.id}
              position={[p.lat, p.lng]}
              icon={createPlaceIcon(p.category)}
              eventHandlers={{
                click: (e) => {
                  L.DomEvent.stopPropagation(e);
                  setSelectedPlaceDetail(p);
                }
              }}
            />
          ))}

          {/* Saved & Custom-Labeled User Pins */}
          {userPins.map((up) => (
            <Marker
              key={`saved-${up.placeId}`}
              position={[up.lat, up.lng]}
              icon={createSavedPinIcon(up.customLabel)}
              eventHandlers={{
                click: (e) => {
                  L.DomEvent.stopPropagation(e);
                  handleInspectPoint(up.lat, up.lng, up.name);
                }
              }}
            />
          ))}

          {/* Active Group Pit-Stop Alert Pin */}
          {hasActiveTrip && activePitStop && (
            <Marker
              position={[activePitStop.lat, activePitStop.lng]}
              icon={createPitStopIcon(activePitStop.type)}
            >
              <Popup>
                <div className="p-1 text-slate-900 text-xs font-sans space-y-1.5">
                  <strong className="block capitalize">
                    {activePitStop.type === 'fuel'
                      ? '⛽ Low Fuel'
                      : activePitStop.type === 'food'
                        ? '🍽️ Food Break'
                        : activePitStop.type === 'breakdown'
                          ? '🔧 Breakdown'
                          : '🚻 Restroom'}
                  </strong>
                  <p className="text-[11px] text-slate-700">From: {activePitStop.userName}</p>
                  <button
                    type="button"
                    onClick={() =>
                      openDirectionsForPlace({
                        lat: activePitStop.lat,
                        lng: activePitStop.lng,
                        name: `${activePitStop.userName} (${activePitStop.type})`
                      })
                    }
                    className="w-full py-1 px-2 rounded bg-amber-600 text-white font-bold text-[11px]"
                  >
                    Route Here
                  </button>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Custom Route Origin Marker (when swapped or manually chosen) */}
          {routeOrigin && (
            <Marker position={[routeOrigin.lat, routeOrigin.lng]} icon={createOriginPinIcon()}>
              <Popup>
                <div className="p-1 text-slate-900 text-xs font-sans">
                  <strong>Start: {routeOrigin.name}</strong>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Numbered Intermediate Route Stops */}
          {routeStops.map((st, idx) => (
            <Marker
              key={`rstop-${st.id || idx}`}
              position={[st.lat, st.lng]}
              icon={createRouteStopIcon(idx + 1)}
            >
              <Popup>
                <div className="p-1 text-slate-900 text-xs font-sans">
                  <strong>Stop {idx + 1}: {st.name}</strong>
                </div>
              </Popup>
            </Marker>
          ))}

          {/* Google-Maps-Style Administrative Boundary Outline (Red & White Dashed Real GeoJSON Polygon) */}
          {selectedPlaceDetail?.boundaryPolygons &&
            selectedPlaceDetail.boundaryPolygons.length > 0 &&
            !isDirectionsMode &&
            !isNavigating && (
              <>
                <BoundaryFitBounds
                  bounds={selectedPlaceDetail.boundaryBounds || null}
                  fitSeq={boundaryFitSeq}
                  padX={canvasPadX}
                  padY={canvasPadY}
                />
                {selectedPlaceDetail.boundaryPolygons.map((coords, idx) => (
                  <React.Fragment key={`bnd-${selectedPlaceDetail.id}-${idx}`}>
                    <Polygon
                      positions={coords}
                      interactive={false}
                      pathOptions={{
                        color: '#ffffff',
                        weight: 4.5,
                        opacity: 0.95,
                        fillColor: '#ef4444',
                        fillOpacity: 0.08
                      }}
                    />
                    <Polygon
                      positions={coords}
                      interactive={false}
                      pathOptions={{
                        color: '#ef4444',
                        weight: 3,
                        opacity: 0.98,
                        dashArray: '6, 6',
                        fill: false
                      }}
                    />
                  </React.Fragment>
                ))}
              </>
            )}

          {/* Zoom-Adaptive Clickable Settlement Labels (Oor / Town / City / District / State) */}
          {!isDirectionsMode &&
            !isNavigating &&
            viewportLabels.map((lbl) => (
              <Marker
                key={lbl.id}
                position={[lbl.lat, lbl.lng]}
                icon={createSettlementLabelIcon(lbl.name, lbl.placeType, mapLayer)}
                zIndexOffset={
                  lbl.placeType === 'Country'
                    ? 350
                    : lbl.placeType === 'State'
                      ? 300
                      : lbl.placeType === 'City'
                        ? 250
                        : 200
                }
                eventHandlers={{
                  click: (e) => {
                    L.DomEvent.stopPropagation(e);
                    handleInspectPoint(lbl.lat, lbl.lng, lbl.name, viewportCenter?.zoom, lbl.placeType);
                  }
                }}
              />
            ))}

          {/* Armed Travel Alarm Radius Circles */}
          {locationAlarms
            .filter((a) => a.enabled && !a.triggered)
            .map((a) => (
              <Circle
                key={`alarm-${a.id}`}
                center={[a.lat, a.lng]}
                radius={a.radiusM}
                interactive={false}
                pathOptions={{
                  color: '#f59e0b',
                  weight: 1.8,
                  opacity: 0.75,
                  dashArray: '6, 6',
                  fillColor: '#fbbf24',
                  fillOpacity: 0.1
                }}
              />
            ))}

          {/* Crowdsourced Live Road Alerts (Waze Style) */}
          {roadAlerts.map((alertItem) => (
            <Marker
              key={`rdalert-${alertItem.id}`}
              position={[alertItem.lat, alertItem.lng]}
              icon={createRoadAlertIcon(alertItem.type)}
              zIndexOffset={450}
              eventHandlers={{
                click: (e) => {
                  L.DomEvent.stopPropagation(e);
                  setRoadAlertModalState({ open: true, alert: alertItem });
                }
              }}
            />
          ))}

          {/* Route Weather Checkpoints (25km / 50km along planned route) */}
          {(isDirectionsMode || isNavigating) &&
            routeWeatherPoints.map((pt) => (
              <Marker
                key={pt.id}
                position={[pt.lat, pt.lng]}
                icon={createRouteWeatherIcon(pt)}
                zIndexOffset={360}
                eventHandlers={{
                  click: (e) => {
                    L.DomEvent.stopPropagation(e);
                    setRecenterTarget({ lat: pt.lat, lng: pt.lng, seq: Date.now() });
                  }
                }}
              />
            ))}

          {/* Parked Vehicle Pin Marker */}
          {parkedSpot && (
            <Marker
              position={[parkedSpot.lat, parkedSpot.lng]}
              icon={createParkedVehicleIcon(parkedSpot.vehicleType)}
              zIndexOffset={420}
              eventHandlers={{
                click: (e) => {
                  L.DomEvent.stopPropagation(e);
                  setParkingModalState({ open: true, tab: 'parking' });
                }
              }}
            />
          )}

          {/* Offline Trekking Breadcrumb Trail */}
          {breadcrumbTrail && breadcrumbTrail.points.length >= 1 && (
            <>
              {breadcrumbTrail.points.length >= 2 && (
                <Polyline
                  positions={breadcrumbTrail.points.map((pt) => [pt.lat, pt.lng] as [number, number])}
                  pathOptions={{
                    color: breadcrumbTrail.isReturning ? '#f59e0b' : '#10b981',
                    weight: 4.5,
                    opacity: 0.9,
                    dashArray: '6, 7'
                  }}
                />
              )}
              <Marker
                position={[breadcrumbTrail.points[0].lat, breadcrumbTrail.points[0].lng]}
                icon={createTrailStartIcon()}
                zIndexOffset={410}
                eventHandlers={{
                  click: (e) => {
                    L.DomEvent.stopPropagation(e);
                    setParkingModalState({ open: true, tab: 'trail' });
                  }
                }}
              />
            </>
          )}

          {/* Direct Guide Vector Line (Backtrack Next Waypoint OR Parked Vehicle Offline Compass) */}
          {offlineGuideInfo && userLocation && (
            <Polyline
              positions={[
                [userLocation.lat, userLocation.lng],
                [offlineGuideInfo.targetPoint.lat, offlineGuideInfo.targetPoint.lng]
              ]}
              pathOptions={{
                color: offlineGuideInfo.mode === 'trail' ? '#fbbf24' : '#818cf8',
                weight: 3.5,
                opacity: 0.95,
                dashArray: '4, 6'
              }}
            />
          )}

          {/* Active Friend Arrival / Departure Zone Circles */}
          {friendZones
            .filter((z) => z.enabled)
            .map((z) => (
              <Circle
                key={`zone-${z.id}`}
                center={[z.lat, z.lng]}
                radius={z.radiusM}
                interactive={false}
                pathOptions={{
                  color: '#06b6d4',
                  weight: 1.8,
                  opacity: 0.7,
                  dashArray: '5, 6',
                  fillColor: '#22d3ee',
                  fillOpacity: 0.08
                }}
              />
            ))}

          {/* Dropped Inspection Pin */}
          {droppedPin && (
            <Marker
              position={[droppedPin.lat, droppedPin.lng]}
              icon={createDroppedPinIcon()}
              eventHandlers={{
                click: (e) => {
                  L.DomEvent.stopPropagation(e);
                  handleInspectPoint(droppedPin.lat, droppedPin.lng, selectedPlaceDetail?.name, viewportCenter?.zoom);
                }
              }}
            />
          )}
        </MapContainer>
        </div>
      </div>

      {/* Floating Member Tag Card (tapping solo circle or any individual pinwheel petal) */}
      {activeTagData?.mode === 'single' && (
        <div
          className={`absolute left-3 right-[4.25rem] sm:right-auto sm:w-[330px] z-40 pointer-events-auto ${
            isNavigating ? 'bottom-28' : isDirectionsMode ? 'bottom-56' : 'bottom-6'
          }`}
        >
          <MemberTagCard
            member={activeTagData.member}
            userLocation={userLocation}
            hasActiveTrip={hasActiveTrip}
            canCall={!activeTagData.member.isSelf && (hasActiveTrip || Boolean(activeTagData.member.isFriend)) && Boolean(onCallMember)}
            clusterSize={activeTagData.parentCluster?.items.length || 1}
            onFocusCluster={
              activeTagData.parentCluster && activeTagData.parentCluster.items.length > 1
                ? () => openClusterMemberList(activeTagData.parentCluster!.key, activeTagData.parentCluster!.items)
                : undefined
            }
            onOpenChat={() => {
              setActiveMemberTag(null);
              onOpenChat?.();
            }}
            onStartVoiceCall={() => handleCallFromMap(activeTagData.member, 'voice')}
            onStartVideoCall={() => handleCallFromMap(activeTagData.member, 'video')}
            onClose={() => setActiveMemberTag(null)}
          />
        </div>
      )}

      {/* Side Member Tags List (tapping '+' on 6+ pinwheel or switching from cluster tag) */}
      {activeTagData?.mode === 'list' && (
        <div
          className={`absolute right-3 w-[300px] sm:w-[330px] max-w-[calc(100vw-1.5rem)] z-40 bg-slate-950/92 backdrop-blur-xl border border-slate-700/85 rounded-2xl p-3 shadow-[0_18px_48px_rgba(2,6,23,0.78)] flex flex-col pointer-events-auto ${
            isNavigating ? 'top-36 bottom-28' : isDirectionsMode ? 'top-44 bottom-56' : 'top-20 bottom-6'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h4 className="text-sm font-extrabold text-white truncate">
                  {activeTagData.items.length} Members Here
                </h4>
                {activeTagData.items.length > 5 && (
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-indigo-500/25 text-indigo-300 border border-indigo-400/40 shrink-0">
                    5 + {activeTagData.items.length - 5}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-slate-400 truncate">
                Tap chat, voice, or video on any member tag
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveMemberTag(null)}
              className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 shrink-0 transition-colors"
              title="Close member tags list"
              aria-label="Close member tags list"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 mt-2.5 pr-0.5">
            {activeTagData.items.map((item) => (
              <MemberTagCard
                key={item.id}
                compact
                member={item}
                userLocation={userLocation}
                hasActiveTrip={hasActiveTrip}
                canCall={!item.isSelf && (hasActiveTrip || Boolean(item.isFriend)) && Boolean(onCallMember)}
                onSelectMember={() => {
                  setRecenterTarget({ lat: item.lat, lng: item.lng, seq: Date.now() });
                  openSingleMemberTag(item.id, activeTagData.clusterKey);
                }}
                onOpenChat={() => {
                  setActiveMemberTag(null);
                  onOpenChat?.();
                }}
                onStartVoiceCall={() => handleCallFromMap(item, 'voice')}
                onStartVideoCall={() => handleCallFromMap(item, 'video')}
              />
            ))}
          </div>
        </div>
      )}

      {/* Places Along Route Drawer */}
      {hasActiveTrip && showAlongRouteDrawer && (
        <div className="absolute top-20 bottom-24 right-4 z-30 w-80 max-w-[90vw] bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-4 shadow-2xl flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="text-sm font-bold text-white">Places Along Route ({places.length})</h3>
            <button onClick={() => setShowAlongRouteDrawer(false)} className="p-1 text-slate-400 hover:text-white rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2.5 pt-3">
            {places.map((p) => (
              <div key={p.id} className="bg-slate-800/80 border border-slate-700/70 p-3 rounded-xl space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-indigo-400">{p.category}</span>
                    <h4 className="text-xs font-bold text-white">{p.name}</h4>
                    <p className="text-[11px] text-slate-400 line-clamp-1">{p.address}</p>
                  </div>
                  <span className="text-[11px] font-bold text-amber-400 shrink-0">⭐ {p.rating}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      const loc = { lat: p.lat, lng: p.lng, name: p.name };
                      setSearchedLocation(loc);
                      setRouteDestination(loc);
                      setShowAlongRouteDrawer(false);
                    }}
                    className="flex-1 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold"
                  >
                    Route Here
                  </button>
                  <button
                    onClick={() => setSelectedPlaceDetail(p)}
                    className="px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg text-[11px] font-bold"
                  >
                    Info
                  </button>
                  {onAddStop && (
                    <button
                      onClick={() => onAddStop(p)}
                      className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold"
                    >
                      + Stop
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modals: Direction Planner, Street Photos, Offline Maps, Place Details */}
      <DirectionModal
        isOpen={showDirectionModal}
        isActive={isVisible}
        onClose={() => setShowDirectionModal(false)}
        travelMode={travelMode}
        onTravelModeChange={setTravelMode}
        userLocation={userLocation}
        onUpdateUserLocation={onUpdateUserLocation}
        searchHistory={searchHistory}
        onClearHistory={() => {
          setSearchHistory([]);
          try {
            localStorage.removeItem('tripsync_search_history');
          } catch {}
        }}
        onSelectRoute={async (place, customOrigin) => {
          setSearchQuery(place.name);
          addToSearchHistory({ name: place.name, address: place.address || place.name, lat: place.lat, lng: place.lng });
          onSelectPlaceToNavigate?.({ lat: place.lat, lng: place.lng, name: place.name });
          openDirectionsForPlace(
            { lat: place.lat, lng: place.lng, name: place.name },
            customOrigin ? { name: customOrigin.name, lat: customOrigin.lat, lng: customOrigin.lng } : null
          );
        }}
      />

      <StreetViewModal target={streetViewTarget} onClose={() => setStreetViewTarget(null)} />

      {/* Offline Compass Backtrack / Find-Vehicle Guidance HUD (Works 100% Without Network) */}
      {!isKeyboardOpen && !isNavigating && !isDirectionsMode && !selectedPlaceDetail && !activeTagData && offlineGuideInfo && (
        <div className="absolute bottom-6 left-3 right-[4.25rem] sm:right-auto sm:w-[320px] z-30 bg-slate-900/95 backdrop-blur-md border border-amber-400/50 rounded-2xl p-3 shadow-2xl flex items-center gap-3 pointer-events-auto">
          <div className="w-12 h-12 rounded-full bg-amber-500/20 border-2 border-amber-400 flex items-center justify-center shrink-0">
            <ArrowUp
              className="w-6 h-6 text-amber-300 transition-transform duration-150"
              style={{ transform: `rotate(${Math.round(offlineGuideInfo.relativeDeg)}deg)` }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-amber-300">
                {offlineGuideInfo.arrived ? 'Arrived!' : formatDistanceShort(offlineGuideInfo.distanceKm)}
              </span>
              <span className="text-[11px] font-bold text-white truncate">{offlineGuideInfo.title}</span>
            </div>
            <p className="text-[10.5px] text-slate-300 truncate mt-0.5">{offlineGuideInfo.sublabel}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (offlineGuideInfo.mode === 'trail') {
                setBreadcrumbTrail((prev) => (prev ? { ...prev, isReturning: false } : prev));
              } else {
                setOfflineCompassTarget(null);
              }
            }}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            title="Stop Offline Compass Guide"
            aria-label="Stop offline compass guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <OfflineMapModal
        isOpen={showOfflineModal}
        center={
          searchedLocation ||
          viewportCenter ||
          (userLocation ? { ...userLocation, name: 'Current Area' } : { lat: 13.0827, lng: 80.2707, name: 'Chennai' })
        }
        onClose={() => setShowOfflineModal(false)}
        onJumpToRegion={(lat, lng) => setRecenterTarget({ lat, lng, seq: Date.now() })}
      />

      <PlaceDetailSheet
        isActive={isVisible}
        place={selectedPlaceDetail}
        currentUser={currentUser}
        hasActiveTrip={hasActiveTrip}
        userPin={
          selectedPlaceDetail ? userPins.find((p) => p.placeId === selectedPlaceDetail.id) || null : null
        }
        onClose={() => {
          setSelectedPlaceDetail(null);
          setDroppedPin(null);
        }}
        onNavigate={(p) => {
          openDirectionsForPlace({ lat: p.lat, lng: p.lng, name: p.name });
        }}
        onOpenStreetView={(p) => {
          setSelectedPlaceDetail(null);
          setStreetViewTarget({ lat: p.lat, lng: p.lng, name: p.name });
        }}
        onAddStop={onAddStop}
        onSetAlarm={
          onOpenAlarmModal
            ? (p) => {
                setSelectedPlaceDetail(null);
                onOpenAlarmModal({ name: p.name, lat: p.lat, lng: p.lng });
              }
            : undefined
        }
        onUpdateUserPin={handleUpdateUserPin}
      />

      <ParkingTrailModal
        isOpen={parkingModalState.open}
        initialTab={parkingModalState.tab}
        parkedSpot={parkedSpot}
        trail={breadcrumbTrail}
        userLocation={userLocation}
        onSaveParkedSpot={(spot) => {
          setParkedSpot(spot);
          setOfflineCompassTarget(null);
          setRecenterTarget({ lat: spot.lat, lng: spot.lng, seq: Date.now() });
        }}
        onClearParkedSpot={() => {
          setParkedSpot(null);
          setOfflineCompassTarget(null);
        }}
        onWalkToParkedSpot={(spot) => {
          setOfflineCompassTarget(null);
          setTravelMode('walking');
          openDirectionsForPlace({ lat: spot.lat, lng: spot.lng, name: spot.label });
        }}
        onStartCompassToSpot={(spot) => {
          setOfflineCompassTarget({ name: spot.label, lat: spot.lat, lng: spot.lng });
          setRecenterTarget({ lat: spot.lat, lng: spot.lng, seq: Date.now() });
        }}
        onFocusParkedSpot={(spot) => {
          setRecenterTarget({ lat: spot.lat, lng: spot.lng, seq: Date.now() });
        }}
        onStartTrail={(name) => {
          const initialPts = userLocation
            ? [{ lat: userLocation.lat, lng: userLocation.lng, ts: Date.now() }]
            : [];
          setBreadcrumbTrail({
            id: `trail-${Date.now()}`,
            name,
            isRecording: true,
            isReturning: false,
            startedAt: new Date().toISOString(),
            points: initialPts
          });
          setOfflineCompassTarget(null);
        }}
        onToggleTrailPause={() => {
          setBreadcrumbTrail((prev) =>
            prev ? { ...prev, isRecording: !prev.isRecording } : prev
          );
        }}
        onToggleBacktrack={() => {
          setBreadcrumbTrail((prev) =>
            prev ? { ...prev, isReturning: !prev.isReturning } : prev
          );
          if (userLocation) {
            setRecenterTarget({ lat: userLocation.lat, lng: userLocation.lng, seq: Date.now() });
          }
        }}
        onClearTrail={() => {
          setBreadcrumbTrail(null);
        }}
        onFocusTrail={() => {
          const first = breadcrumbTrail?.points?.[0];
          if (first) {
            setRecenterTarget({ lat: first.lat, lng: first.lng, seq: Date.now() });
          }
        }}
        onClose={() => setParkingModalState((prev) => ({ ...prev, open: false }))}
      />

      <RoadAlertModal
        isOpen={roadAlertModalState.open}
        selectedAlert={roadAlertModalState.alert}
        hasLocation={Boolean(userLocation || viewportCenter)}
        isSubmitting={isSubmittingRoadAlert}
        onReportAlert={handlePublishRoadAlert}
        onVoteAlert={handleVoteRoadAlert}
        onClose={() => setRoadAlertModalState({ open: false, alert: null })}
      />

      <CommuteModal
        isOpen={isCommuteModalOpen}
        commutePlaces={commutePlaces}
        userLocation={userLocation}
        onSaveSlot={(place) => {
          const next = { ...commutePlaces, [place.slot]: place };
          setCommutePlaces(next);
          saveCommutePlaces(storageUserId, next);
        }}
        onClearSlot={(slot) => {
          const next = { ...commutePlaces };
          delete next[slot];
          setCommutePlaces(next);
          saveCommutePlaces(storageUserId, next);
        }}
        onNavigateSlot={(place) => {
          openDirectionsForPlace({ lat: place.lat, lng: place.lng, name: place.name });
        }}
        onClose={() => setIsCommuteModalOpen(false)}
      />
    </div>
  );
};

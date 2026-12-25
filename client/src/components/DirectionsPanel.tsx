import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Bike,
  Car,
  Clock,
  CloudRain,
  Flag,
  Footprints,
  Fuel,
  ListOrdered,
  Loader2,
  LocateFixed,
  MapPin,
  Mic,
  MicOff,
  Navigation,
  Plus,
  PlusCircle,
  RotateCcw,
  Search,
  TrainFront,
  X
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { MapTravelMode } from './DirectionModal';
import { NavigationStep } from '../utils/mapExtras';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import {
  checkDeviceLocationReady,
  getAccurateCurrentLocation,
  requestEnableDeviceLocation
} from '../utils/gps';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';
import { useBackHandler } from '../utils/backNavigation';
import { useSmoothBottomSheet } from '../utils/useSmoothBottomSheet';
import { estimateFuelCost, getFuelPrefs, saveFuelPrefs, FuelPrefs } from '../utils/fuelEstimator';
import {
  fetchPointWeather,
  fetchRouteWeatherCheckpoints,
  RouteWeather,
  RouteWeatherCheckpoint
} from '../utils/weather';

export interface RoutePoint {
  id?: string;
  name: string;
  lat: number;
  lng: number;
}

export interface DirectionsRouteOption {
  index: number;
  label: string;
  coords: [number, number][];
  distanceKm: number;
  durationMins: number;
  steps: NavigationStep[];
  speedSegments: { positions: [number, number][]; color: string }[];
  isTransit?: boolean;
  transitSummary?: string;
}

export function formatDurationHrMin(mins: number, compact = false): string {
  const safe = Math.max(1, Math.round(mins));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (compact) {
    if (h === 0) return `${safe}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }
  if (h === 0) return `${safe} min`;
  if (m === 0) return `${h} hr`;
  return `${h} hr ${m} min`;
}

export function formatStepDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.max(10, Math.round(meters))} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function computeTrafficStatus(route: DirectionsRouteOption | null): {
  label: string;
  detail: string;
  textClass: string;
  dotClass: string;
} {
  if (route?.isTransit) {
    return {
      label: 'Transit route',
      detail: route.transitSummary || 'Public transit',
      textClass: 'text-violet-400',
      dotClass: 'bg-violet-500'
    };
  }

  const segs = route?.speedSegments || [];
  let totalPts = 0;
  let redPts = 0;
  let amberPts = 0;

  for (const s of segs) {
    const w = Math.max(1, s.positions.length - 1);
    totalPts += w;
    if (s.color === '#ef4444') redPts += w;
    else if (s.color === '#f59e0b') amberPts += w;
  }

  if (totalPts > 0) {
    const redShare = redPts / totalPts;
    const slowShare = (redPts + amberPts) / totalPts;
    if (redShare >= 0.25) {
      return {
        label: 'Heavy traffic',
        detail: 'Slower road speeds on route',
        textClass: 'text-rose-400',
        dotClass: 'bg-rose-500'
      };
    }
    if (slowShare >= 0.45) {
      return {
        label: 'Moderate traffic',
        detail: 'Usual city traffic flow',
        textClass: 'text-amber-400',
        dotClass: 'bg-amber-500'
      };
    }
  }

  return {
    label: 'Light traffic',
    detail: 'Fastest route, usual flow',
    textClass: 'text-emerald-400',
    dotClass: 'bg-emerald-500'
  };
}

interface DirectionsPanelProps {
  origin: RoutePoint | null;
  destination: RoutePoint;
  stops: RoutePoint[];
  userLocation?: { lat: number; lng: number } | null;
  travelMode: MapTravelMode;
  modeEtas: Partial<Record<MapTravelMode, number>>;
  routes: DirectionsRouteOption[];
  selectedRouteIdx: number;
  isLoadingRoute: boolean;
  showTrafficLayer: boolean;
  avoidTolls: boolean;
  isActive?: boolean;
  groupMemberCount?: number;
  searchHistory: { name: string; address: string; lat: number; lng: number }[];
  onClose: () => void;
  onChangeTravelMode: (mode: MapTravelMode) => void;
  onSelectRouteIdx: (idx: number) => void;
  onToggleTraffic: () => void;
  onToggleAvoidTolls: () => void;
  onChangeOrigin: (pt: RoutePoint | null) => void;
  onChangeDestination: (pt: RoutePoint) => void;
  onSwapEndpoints: () => void;
  onAddStop: (pt: RoutePoint) => void;
  onRemoveStop: (index: number) => void;
  onStartNavigation: () => void;
  onFocusStep: (lat: number, lng: number) => void;
  onUpdateUserLocation?: (loc: { lat: number; lng: number }) => void;
  onRouteWeatherPointsChange?: (points: RouteWeatherCheckpoint[]) => void;
}

const MODE_TABS: { id: MapTravelMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'driving', label: 'Car', icon: Car },
  { id: 'two_wheeler', label: 'Bike', icon: Bike },
  { id: 'transit', label: 'Train', icon: TrainFront },
  { id: 'walking', label: 'Walk', icon: Footprints }
];

const shortLabel = (name: string) => name.split(',')[0].trim() || name;

export const DirectionsPanel: React.FC<DirectionsPanelProps> = ({
  origin,
  destination,
  stops,
  userLocation,
  travelMode,
  modeEtas,
  routes,
  selectedRouteIdx,
  isLoadingRoute,
  showTrafficLayer,
  avoidTolls,
  isActive = true,
  groupMemberCount = 1,
  searchHistory,
  onClose,
  onChangeTravelMode,
  onSelectRouteIdx,
  onToggleTraffic,
  onToggleAvoidTolls,
  onChangeOrigin,
  onChangeDestination,
  onSwapEndpoints,
  onAddStop,
  onRemoveStop,
  onStartNavigation,
  onFocusStep,
  onUpdateUserLocation,
  onRouteWeatherPointsChange
}) => {
  const [showSteps, setShowSteps] = useState(false);
  const [stepsMaxHeight, setStepsMaxHeight] = useState<number>(() =>
    Math.min(360, Math.round((typeof window !== 'undefined' ? window.innerHeight : 760) * 0.44))
  );
  const [showModeDropdown, setShowModeDropdown] = useState(false);
  const [showFuelCalc, setShowFuelCalc] = useState(false);
  const [showRouteWeather, setShowRouteWeather] = useState(false);
  const [fuelPrefs, setFuelPrefs] = useState<FuelPrefs>(() => getFuelPrefs());
  const [ridersCount, setRidersCount] = useState<number>(() => Math.max(1, groupMemberCount));
  const [destWeather, setDestWeather] = useState<RouteWeather | null>(null);
  const [routeWeatherPoints, setRouteWeatherPoints] = useState<RouteWeatherCheckpoint[]>([]);
  const [searchTarget, setSearchTarget] = useState<'origin' | 'destination' | 'add_stop' | null>(null);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const [showLocationPopup, setShowLocationPopup] = useState(false);
  const [isEnablingLocation, setIsEnablingLocation] = useState(false);
  const [isLocatingOrigin, setIsLocatingOrigin] = useState(false);
  const [locationPromptError, setLocationPromptError] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const modeDropdownRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqIdRef = useRef(0);
  const voiceStopRef = useRef<(() => void) | null>(null);

  const activeRoute = routes[selectedRouteIdx] || routes[0] || null;
  const traffic = computeTrafficStatus(activeRoute);

  const {
    currentHeight: stepsSheetHeight,
    isDragging: isDraggingSteps,
    progress: stepsProgress,
    justDraggedRef: justDraggedStepsRef,
    dragHandlers: stepsDragHandlers
  } = useSmoothBottomSheet({
    minHeight: 0,
    maxHeight: stepsMaxHeight,
    isExpanded: showSteps,
    onExpandedChange: setShowSteps,
    disabled: !activeRoute || activeRoute.steps.length === 0
  });

  useEffect(() => {
    const onResize = () => {
      setStepsMaxHeight(Math.min(360, Math.round(window.innerHeight * 0.44)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Unconditional Android back button hooks
  useBackHandler(isActive && showLocationPopup, () => setShowLocationPopup(false), 92);
  useBackHandler(
    isActive && searchTarget !== null,
    () => {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      setIsListeningVoice(false);
      setSearchTarget(null);
    },
    88
  );
  useBackHandler(isActive && showModeDropdown, () => setShowModeDropdown(false), 87);
  useBackHandler(isActive && showSteps, () => setShowSteps(false), 80);
  useBackHandler(isActive && showRouteWeather, () => setShowRouteWeather(false), 79);
  useBackHandler(isActive && showFuelCalc, () => setShowFuelCalc(false), 78);

  useEffect(() => {
    setRidersCount(Math.max(1, groupMemberCount));
  }, [groupMemberCount]);

  useEffect(() => {
    let cancelled = false;
    setDestWeather(null);
    fetchPointWeather(destination.lat, destination.lng).then((w) => {
      if (!cancelled) setDestWeather(w);
    });
    return () => {
      cancelled = true;
    };
  }, [destination.lat, destination.lng]);

  const activeRouteWeatherKey =
    activeRoute && activeRoute.coords.length >= 2
      ? `${activeRoute.index}:${activeRoute.distanceKm}:${activeRoute.coords[0][0].toFixed(3)},${activeRoute.coords[activeRoute.coords.length - 1][0].toFixed(3)}`
      : '';

  useEffect(() => {
    let cancelled = false;
    if (!activeRoute || activeRoute.coords.length < 2) {
      setRouteWeatherPoints([]);
      onRouteWeatherPointsChange?.([]);
      return;
    }
    fetchRouteWeatherCheckpoints(activeRoute.coords, activeRoute.distanceKm).then((pts) => {
      if (!cancelled) {
        setRouteWeatherPoints(pts);
        onRouteWeatherPointsChange?.(pts);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeRouteWeatherKey]);

  useEffect(() => {
    if (!showModeDropdown) return;
    const handleOutside = (e: PointerEvent) => {
      if (modeDropdownRef.current && !modeDropdownRef.current.contains(e.target as Node)) {
        setShowModeDropdown(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [showModeDropdown]);

  useEffect(() => {
    if (searchTarget) {
      setSearchText('');
      setSearchResults([]);
      setTimeout(() => searchInputRef.current?.focus(), 60);
    } else {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      setIsListeningVoice(false);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    }
  }, [searchTarget]);

  useEffect(() => {
    return () => {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const applySelectedPoint = (pt: RoutePoint) => {
    if (searchTarget === 'origin') onChangeOrigin(pt);
    else if (searchTarget === 'destination') onChangeDestination(pt);
    else if (searchTarget === 'add_stop') onAddStop(pt);
    setSearchTarget(null);
  };

  const handleSelectYourLocation = async () => {
    setIsLocatingOrigin(true);
    try {
      const status = await checkDeviceLocationReady();
      const isReady = status.enabled || (!Capacitor.isNativePlatform() && Boolean(userLocation));
      if (isReady) {
        if (!userLocation) {
          try {
            const fix = await getAccurateCurrentLocation();
            onUpdateUserLocation?.({ lat: fix.lat, lng: fix.lng });
          } catch {}
        }
        onChangeOrigin(null);
        setSearchTarget(null);
      } else {
        setLocationPromptError(null);
        setShowLocationPopup(true);
      }
    } finally {
      setIsLocatingOrigin(false);
    }
  };

  const handleAllowLocation = async () => {
    setIsEnablingLocation(true);
    setLocationPromptError(null);
    try {
      const res = await requestEnableDeviceLocation();
      if (res.enabled) {
        if (res.fix) {
          onUpdateUserLocation?.({ lat: res.fix.lat, lng: res.fix.lng });
        }
        onChangeOrigin(null);
        setShowLocationPopup(false);
        setSearchTarget(null);
      } else {
        setLocationPromptError(res.error || 'Please turn on Location/GPS and tap Allow again.');
      }
    } finally {
      setIsEnablingLocation(false);
    }
  };
  const runSearch = (val: string) => {
    setSearchText(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = val.trim();
    if (trimmed.length < 2) {
      reqIdRef.current += 1;
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const reqId = ++reqIdRef.current;
    debounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await geocodeSearch(trimmed, userLocation);
        if (reqId === reqIdRef.current) setSearchResults(res);
      } catch {
        if (reqId === reqIdRef.current) setSearchResults([]);
      } finally {
        if (reqId === reqIdRef.current) setIsSearching(false);
      }
    }, 260);
  };

  const handleToggleVoice = () => {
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
      onResult: (transcript) => runSearch(transcript),
      onError: (msg) => alert(msg),
      onEnd: () => {
        voiceStopRef.current = null;
        setIsListeningVoice(false);
      }
    });
  };

  const renderStepIcon = (modifier?: string, type?: string) => {
    if (type === 'arrive') return <Flag className="w-4 h-4 text-rose-400" />;
    if (type === 'roundabout' || type === 'rotary' || modifier === 'uturn') {
      return <RotateCcw className="w-4 h-4 text-amber-400" />;
    }
    if (modifier?.includes('left')) return <ArrowLeft className="w-4 h-4 text-sky-400" />;
    if (modifier?.includes('right')) return <ArrowRight className="w-4 h-4 text-sky-400" />;
    return <ArrowUp className="w-4 h-4 text-emerald-400" />;
  };

  const searchPlaceholder = 'Search place';

  const activeModeObj = MODE_TABS.find((t) => t.id === travelMode) || MODE_TABS[0];
  const ActiveModeIcon = activeModeObj.icon;

  return (
    <>
      {/* Top Google-Maps-Style Directions Header Card + Right-Side Circle Mode Dropdown */}
      <div className="absolute top-0 left-0 right-0 z-30 pointer-events-none">
        <div className="bg-slate-900/95 backdrop-blur-md border-b border-slate-800 shadow-2xl px-2.5 py-2.5 pointer-events-auto">
          <div className="max-w-xl mx-auto">
            <div className="flex items-start gap-2">
              {/* Left Back + Route Dots Rail */}
              <div className="flex flex-col items-center shrink-0 pt-0.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  title="Back to Map"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="flex flex-col items-center gap-0.5 mt-1">
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-sky-400 bg-slate-900" />
                  <span className="w-0.5 h-3 border-l border-dotted border-slate-500" />
                  {stops.map((s, idx) => (
                    <React.Fragment key={s.id || `${s.lat}-${s.lng}-${idx}`}>
                      <span className="w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span className="w-0.5 h-2.5 border-l border-dotted border-slate-500" />
                    </React.Fragment>
                  ))}
                  <MapPin className="w-3.5 h-3.5 text-rose-500 fill-rose-500/25" />
                </div>
              </div>

              {/* Middle Origin / Stops / Destination Fields */}
              <div className="flex-1 min-w-0 space-y-1.5">
                <button
                  type="button"
                  onClick={() => setSearchTarget('origin')}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold truncate flex items-center gap-1.5 transition-colors"
                >
                  <span className={origin ? 'text-white truncate' : 'text-sky-300 truncate'}>
                    {origin ? shortLabel(origin.name) : 'Your location'}
                  </span>
                </button>

                {stops.map((st, idx) => (
                  <div
                    key={st.id || `${st.lat}-${st.lng}-${idx}`}
                    className="w-full px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs font-semibold text-amber-200 flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      Stop {idx + 1}: {shortLabel(st.name)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveStop(idx)}
                      className="p-0.5 rounded-full hover:bg-amber-500/25 text-amber-300 shrink-0"
                      title="Remove stop"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() => setSearchTarget('destination')}
                  className="w-full text-left px-3 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-white truncate transition-colors"
                >
                  {shortLabel(destination.name)}
                </button>
              </div>

              {/* Right Swap + Quick Add Stop */}
              <div className="flex flex-col items-center gap-1 shrink-0 pt-1">
                <button
                  type="button"
                  onClick={onSwapEndpoints}
                  className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  title="Swap start and destination"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </button>
                {stops.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setSearchTarget('add_stop')}
                    className="p-2 rounded-full text-indigo-300 hover:text-white hover:bg-slate-800 transition-colors"
                    title="Add stop"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right-Side Circle Travel Mode Dropdown (Icon Only — No Text) */}
        <div className="max-w-xl mx-auto px-3 pt-2 flex justify-end">
          <div ref={modeDropdownRef} className="relative pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowModeDropdown((v) => !v)}
              className="w-11 h-11 rounded-full bg-blue-600 hover:bg-blue-500 text-white border-2 border-blue-300/70 shadow-2xl flex items-center justify-center active:scale-95 transition-all"
              title={activeModeObj.label}
              aria-label={`Travel mode: ${activeModeObj.label}`}
            >
              <ActiveModeIcon className="w-5 h-5" />
            </button>

            {showModeDropdown && (
              <div className="absolute top-12 right-0 flex flex-col gap-2 pt-1.5 items-center">
                {MODE_TABS.filter((tab) => tab.id !== travelMode).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        onChangeTravelMode(tab.id);
                        setShowModeDropdown(false);
                      }}
                      className="w-10 h-10 rounded-full flex items-center justify-center shadow-xl border bg-slate-900/95 border-slate-700 text-slate-200 hover:bg-slate-800 transition-all active:scale-95"
                      title={tab.label}
                      aria-label={tab.label}
                    >
                      <Icon className="w-4 h-4" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Google-Maps-Style Directions Sheet (Smooth Finger-Draggable Steps Drawer) */}
      <div
        className="absolute bottom-0 left-0 right-0 z-30 bg-slate-900 border-t border-slate-700/90 rounded-t-3xl shadow-2xl"
        style={{ backgroundColor: '#0f172a', boxShadow: '0 -10px 28px rgba(0, 0, 0, 0.5)' }}
      >
        <div className="max-w-xl mx-auto px-4 pb-3.5 pt-2">
          <div style={{ touchAction: 'pan-x' }} {...stepsDragHandlers} className="select-none">
            {/* Drag Handle Pill */}
            <button
              type="button"
              style={{ touchAction: 'none' }}
              onClick={() => {
                if (justDraggedStepsRef.current) return;
                setShowSteps((v) => !v);
              }}
              className="w-full flex justify-center py-1.5 mb-1 cursor-grab active:cursor-grabbing"
              aria-label="Toggle route steps"
            >
              <span className="w-11 h-1.5 rounded-full bg-slate-500" />
            </button>

            {/* Route Summary (hr + min, km, Traffic status) */}
            {isLoadingRoute ? (
            <div className="flex items-center gap-2.5 py-2">
              <Loader2 className="w-5 h-5 animate-spin text-blue-400 shrink-0" />
              <div>
                <p className="text-sm font-bold text-white">Calculating best route...</p>
                <p className="text-[11px] text-slate-400">Checking roads & live speeds</p>
              </div>
            </div>
          ) : activeRoute ? (
            <div className="space-y-0.5">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className={`text-2xl font-black tracking-tight ${traffic.textClass}`}>
                  {formatDurationHrMin(activeRoute.durationMins)}
                </span>
                <span className="text-base font-bold text-slate-300">
                  ({activeRoute.distanceKm} km)
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-slate-300 flex-wrap">
                <span className={`w-2 h-2 rounded-full shrink-0 ${traffic.dotClass}`} />
                <span className="font-semibold text-white">{traffic.label}</span>
                <span className="text-slate-500">•</span>
                <span>{activeRoute.label === 'Fastest' ? 'Fastest route' : activeRoute.label}</span>
                <span className="text-slate-500">•</span>
                <span className="text-slate-400 truncate">{traffic.detail}</span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 py-1.5">
              <div>
                <p className="text-sm font-bold text-slate-200">Waiting for start location</p>
                <p className="text-[11px] text-slate-400">Turn on GPS or choose a start point</p>
              </div>
              <button
                type="button"
                onClick={() => setSearchTarget('origin')}
                className="px-3 py-1.5 rounded-full bg-blue-600 text-white text-xs font-bold shrink-0"
              >
                Set Start
              </button>
            </div>
          )}
          </div>

          {/* Live Destination Weather, 25/50km Route Checkpoints & Fuel Cost Pills */}
          {(() => {
            const fuelEst = activeRoute
              ? estimateFuelCost(activeRoute.distanceKm, travelMode, fuelPrefs, ridersCount)
              : null;
            if (!destWeather && !fuelEst && routeWeatherPoints.length === 0) return null;
            const hazardPoints = routeWeatherPoints.filter((pt) => pt.weather.isHazardWeather);
            const currentMileage =
              travelMode === 'two_wheeler' ? fuelPrefs.bikeMileageKmL : fuelPrefs.carMileageKmL;
            return (
              <div className="mt-2 space-y-2">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {destWeather && (
                    <div
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap flex items-center gap-1 shrink-0 ${
                        destWeather.isHazardWeather
                          ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                          : 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                      }`}
                    >
                      <span>{destWeather.emoji}</span>
                      <span>{destWeather.tempC}°C</span>
                      <span>
                        {destWeather.isRainAlert
                          ? `Rain ${destWeather.rainProbPct}%`
                          : destWeather.isFogAlert
                            ? 'Fog Alert'
                            : destWeather.label}
                      </span>
                    </div>
                  )}

                  {routeWeatherPoints.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowRouteWeather((v) => !v);
                        setShowFuelCalc(false);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap flex items-center gap-1 shrink-0 transition-all ${
                        showRouteWeather
                          ? 'bg-indigo-600/35 border-indigo-400 text-white'
                          : hazardPoints.length > 0
                            ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                            : 'bg-slate-800/90 border-slate-700 text-cyan-200 hover:bg-slate-800'
                      }`}
                    >
                      <CloudRain className="w-3 h-3" />
                      <span>
                        {hazardPoints.length > 0
                          ? `${hazardPoints[0].weather.emoji} ${hazardPoints.length} Weather Alert${hazardPoints.length > 1 ? 's' : ''} (${hazardPoints[0].label})`
                          : `Route Weather (${routeWeatherPoints.length} pts)`}
                      </span>
                    </button>
                  )}

                  {fuelEst && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowFuelCalc((v) => !v);
                        setShowRouteWeather(false);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap flex items-center gap-1 shrink-0 transition-all ${
                        showFuelCalc
                          ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                          : 'bg-slate-800/90 border-slate-700 text-emerald-300 hover:bg-slate-800'
                      }`}
                    >
                      <Fuel className="w-3 h-3" />
                      <span>Est. ₹{fuelEst.totalCost}</span>
                      {ridersCount > 1 && <span className="text-slate-300">• ₹{fuelEst.perPersonCost}/head</span>}
                    </button>
                  )}
                </div>

                {showRouteWeather && routeWeatherPoints.length > 0 && (
                  <div className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-1">
                    {routeWeatherPoints.map((pt) => (
                      <button
                        key={pt.id}
                        type="button"
                        onClick={() => onFocusStep(pt.lat, pt.lng)}
                        className={`min-w-[112px] p-2 rounded-xl border text-left shrink-0 transition-all active:scale-95 ${
                          pt.weather.isHazardWeather
                            ? 'bg-amber-500/15 border-amber-400/50 text-amber-100'
                            : 'bg-slate-800/85 border-slate-700/80 text-slate-200 hover:border-cyan-500/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-black uppercase text-cyan-300 truncate">{pt.label}</span>
                          <span className="text-sm">{pt.weather.emoji}</span>
                        </div>
                        <div className="text-xs font-extrabold text-white mt-0.5">{pt.weather.tempC}°C · {pt.weather.label}</div>
                        <div className="text-[10px] text-slate-300">
                          {pt.weather.isRainAlert
                            ? `Rain ${pt.weather.rainProbPct}%`
                            : pt.weather.isFogAlert
                              ? 'Low visibility fog'
                              : `Wind ${pt.weather.windKmh} km/h`}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {showFuelCalc && fuelEst && (
                  <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-2.5 space-y-2">
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="text-[10px] text-slate-400 font-semibold block mb-0.5">
                          {travelMode === 'two_wheeler' ? 'Bike km/L' : 'Car km/L'}
                        </span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={currentMileage}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            const next: FuelPrefs =
                              travelMode === 'two_wheeler'
                                ? { ...fuelPrefs, bikeMileageKmL: val }
                                : { ...fuelPrefs, carMileageKmL: val };
                            setFuelPrefs(next);
                            saveFuelPrefs(next);
                          }}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-slate-400 font-semibold block mb-0.5">Fuel ₹/L</span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={fuelPrefs.fuelPricePerL}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            const next: FuelPrefs = { ...fuelPrefs, fuelPricePerL: val };
                            setFuelPrefs(next);
                            saveFuelPrefs(next);
                          }}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-slate-400 font-semibold block mb-0.5">People</span>
                        <input
                          type="number"
                          min="1"
                          max="50"
                          value={ridersCount}
                          onChange={(e) => setRidersCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                          className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                        />
                      </label>
                    </div>
                    <p className="text-[11px] text-emerald-300 font-semibold flex items-center justify-between">
                      <span>{fuelEst.litres} L needed • Total ₹{fuelEst.totalCost}</span>
                      <span className="text-white">₹{fuelEst.perPersonCost}/person</span>
                    </p>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Alternate Routes Switcher */}
          {routes.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mt-2.5 pb-0.5">
              {routes.map((rt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onSelectRouteIdx(idx)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition-all ${
                    idx === selectedRouteIdx
                      ? 'bg-blue-600/25 text-blue-200 border-blue-400/70'
                      : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  {rt.label} • {formatDurationHrMin(rt.durationMins, true)} ({rt.distanceKm} km)
                </button>
              ))}
            </div>
          )}

          {/* Action Pills Row: Start, Steps, Add stops, Traffic, Avoid tolls */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar mt-3 pb-0.5">
            <button
              type="button"
              onClick={onStartNavigation}
              disabled={!activeRoute}
              className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0 shadow-lg transition-all ${
                activeRoute
                  ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-600/30 active:scale-95'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Navigation className="w-3.5 h-3.5 fill-current" />
              Start
            </button>

            <button
              type="button"
              onClick={() => setShowSteps((v) => !v)}
              disabled={!activeRoute || activeRoute.steps.length === 0}
              className={`px-3.5 py-2 rounded-full text-xs font-bold border flex items-center gap-1.5 shrink-0 transition-all ${
                showSteps
                  ? 'bg-indigo-600 border-indigo-400 text-white'
                  : activeRoute && activeRoute.steps.length > 0
                    ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
                    : 'bg-slate-800/60 border-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              <ListOrdered className="w-3.5 h-3.5" />
              Steps
            </button>

            <button
              type="button"
              onClick={() => setSearchTarget('add_stop')}
              disabled={stops.length >= 6}
              className={`px-3.5 py-2 rounded-full text-xs font-bold border flex items-center gap-1.5 shrink-0 transition-all ${
                stops.length >= 6
                  ? 'bg-slate-800/60 border-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5 text-amber-400" />
              Add stops{stops.length > 0 ? ` (${stops.length})` : ''}
            </button>

            <button
              type="button"
              onClick={onToggleTraffic}
              className={`px-3.5 py-2 rounded-full text-xs font-bold border flex items-center gap-1.5 shrink-0 transition-all ${
                showTrafficLayer
                  ? 'bg-emerald-600/25 border-emerald-500/60 text-emerald-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Traffic
            </button>

            {travelMode === 'driving' && (
              <button
                type="button"
                onClick={onToggleAvoidTolls}
                className={`px-3.5 py-2 rounded-full text-xs font-bold border whitespace-nowrap shrink-0 transition-all ${
                  avoidTolls
                    ? 'bg-amber-600/25 border-amber-400/70 text-amber-200'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
                }`}
              >
                {avoidTolls ? 'Tolls avoided' : 'Avoid tolls'}
              </button>
            )}
          </div>

          {/* Smoothly Expandable Turn-by-Turn Steps List */}
          {activeRoute && activeRoute.steps.length > 0 && (
            <div
              className="border-t border-slate-800 pr-1"
              style={{
                height: `${Math.round(stepsSheetHeight)}px`,
                marginTop: stepsProgress > 0.02 ? 12 : 0,
                paddingTop: stepsProgress > 0.02 ? 10 : 0,
                opacity: stepsProgress > 0.02 ? 1 : 0,
                borderTopWidth: stepsProgress > 0.02 ? 1 : 0,
                overflow: isDraggingSteps || !showSteps ? 'hidden' : 'auto',
                pointerEvents: showSteps ? 'auto' : 'none',
                transition: isDraggingSteps
                  ? 'none'
                  : 'height 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease'
              }}
            >
              <div className="space-y-1.5">
              <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl bg-slate-800/60">
                <span className="w-6 h-6 rounded-full bg-sky-500/20 border border-sky-400/50 flex items-center justify-center shrink-0">
                  <LocateFixed className="w-3.5 h-3.5 text-sky-400" />
                </span>
                <p className="text-xs font-bold text-sky-200 truncate">
                  {origin ? origin.name : 'Your location'}
                </p>
              </div>

              {activeRoute.steps.map((st, idx) => (
                <button
                  key={`${idx}-${st.lat}-${st.lng}`}
                  type="button"
                  onClick={() => {
                    onFocusStep(st.lat, st.lng);
                    setShowSteps(false);
                  }}
                  className="w-full text-left flex items-start gap-2.5 px-2 py-2 rounded-xl hover:bg-slate-800/90 border border-transparent hover:border-slate-700 transition-colors"
                >
                  <span className="w-6 h-6 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    {renderStepIcon(st.modifier, st.maneuverType)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white leading-snug">{st.instruction}</p>
                    {st.roadName && <p className="text-[11px] text-slate-400 truncate">{st.roadName}</p>}
                  </div>
                  <span className="text-[11px] font-mono font-bold text-slate-300 shrink-0 mt-0.5">
                    {formatStepDistance(st.distanceM)}
                  </span>
                </button>
              ))}

              {stops.length > 0 && (
                <div className="px-2 py-1 text-[11px] text-amber-300/90 font-semibold">
                  Includes {stops.length} stop{stops.length > 1 ? 's' : ''}: {stops.map((s) => shortLabel(s.name)).join(' → ')}
                </div>
              )}

              <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                <span className="w-6 h-6 rounded-full bg-rose-500/20 flex items-center justify-center shrink-0">
                  <MapPin className="w-3.5 h-3.5 text-rose-400" />
                </span>
                <p className="text-xs font-bold text-rose-200 truncate">{destination.name}</p>
              </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full Inline Location Search Overlay (Origin / Destination / Add Stop) — Solid Opaque Background */}
      {searchTarget && (
        <div
          className="absolute inset-0 z-40 bg-slate-950 flex flex-col"
          style={{ backgroundColor: '#020617' }}
        >
          <div className="px-3 py-3 border-b border-slate-800 flex items-center gap-2 bg-slate-900">
            <button
              type="button"
              onClick={() => setSearchTarget(null)}
              className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-slate-800"
              title="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-2xl px-3 py-2">
              <Search className="w-4 h-4 text-indigo-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchText}
                onChange={(e) => runSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none"
              />
              {isSearching && <Loader2 className="w-4 h-4 animate-spin text-indigo-400 shrink-0" />}
              {searchText && (
                <button
                  type="button"
                  onClick={() => runSearch('')}
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleToggleVoice}
                className={`p-1.5 rounded-full transition-all shrink-0 ${
                  isListeningVoice ? 'bg-rose-600 text-white animate-pulse' : 'text-indigo-300 hover:bg-slate-700'
                }`}
                title="Voice search"
              >
                {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5 max-w-xl w-full mx-auto">
            {searchTarget === 'origin' && (
              <button
                type="button"
                onClick={handleSelectYourLocation}
                disabled={isLocatingOrigin}
                className="w-full text-left p-3 rounded-2xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 flex items-center gap-3 transition-colors disabled:opacity-60"
              >
                <span className="w-8 h-8 rounded-full bg-sky-500/20 flex items-center justify-center shrink-0">
                  {isLocatingOrigin ? (
                    <Loader2 className="w-4 h-4 text-sky-400 animate-spin" />
                  ) : (
                    <LocateFixed className="w-4 h-4 text-sky-400" />
                  )}
                </span>
                <div>
                  <p className="text-xs font-bold text-sky-200">Your location</p>
                  <p className="text-[11px] text-slate-300">
                    {userLocation ? 'Use live GPS position' : 'Turn on GPS & use current location'}
                  </p>
                </div>
              </button>
            )}

            {searchResults.length > 0 ? (
              searchResults.map((item, idx) => (
                <button
                  key={`${item.lat}-${item.lon}-${idx}`}
                  type="button"
                  onClick={() =>
                    applySelectedPoint({
                      id: `stop-${Date.now()}-${idx}`,
                      name: item.display_name,
                      lat: parseFloat(item.lat),
                      lng: parseFloat(item.lon)
                    })
                  }
                  className="w-full text-left p-3 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-start gap-3 transition-colors"
                >
                  <MapPin className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white line-clamp-2">{item.display_name}</p>
                    {(item.distanceKm != null || item.category) && (
                      <div className="flex items-center gap-2 mt-1">
                        {item.distanceKm != null && (
                          <span className="text-[10px] font-bold text-emerald-400">{item.distanceKm} km</span>
                        )}
                        {item.category && (
                          <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700">
                            {item.category}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              ))
            ) : searchText.trim().length < 2 && searchHistory.length > 0 ? (
              <>
                <p className="text-[10px] font-bold uppercase text-slate-500 px-1 pt-1">Recent</p>
                {searchHistory.map((h, idx) => (
                  <button
                    key={`${h.name}-${idx}`}
                    type="button"
                    onClick={() =>
                      applySelectedPoint({
                        id: `hist-${Date.now()}-${idx}`,
                        name: h.address || h.name,
                        lat: h.lat,
                        lng: h.lng
                      })
                    }
                    className="w-full text-left p-3 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-start gap-3 transition-colors"
                  >
                    <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{h.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{h.address}</p>
                    </div>
                  </button>
                ))}
              </>
            ) : !isSearching && searchText.trim().length >= 2 ? (
              <p className="text-xs text-slate-400 text-center py-8">No matching locations found.</p>
            ) : null}
          </div>
        </div>
      )}
      {/* Turn On Location Allow Popup (Cancel / Allow) */}
      {showLocationPopup && (
        <div className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4"
            style={{ backgroundColor: '#0f172a' }}
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-full bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                <LocateFixed className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-white">Turn on Location</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Turn on device location to use your current location as the start point.
                </p>
              </div>
            </div>

            {locationPromptError && (
              <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
                {locationPromptError}
              </p>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowLocationPopup(false);
                  setLocationPromptError(null);
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAllowLocation}
                disabled={isEnablingLocation}
                className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg transition-colors"
              >
                {isEnablingLocation ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Allowing...
                  </>
                ) : (
                  'Allow'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

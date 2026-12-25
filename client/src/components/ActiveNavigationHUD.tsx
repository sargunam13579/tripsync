import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BellRing,
  Check,
  Flag,
  GitFork,
  Layers,
  Loader2,
  LocateFixed,
  MapPin,
  MessageCircle,
  Mic,
  MicOff,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Volume2,
  VolumeX,
  Wrench,
  X
} from 'lucide-react';
import { PitStopType } from '../types';
import { NavigationStep } from '../utils/mapExtras';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';
import { useBackHandler } from '../utils/backNavigation';
import { useSmoothBottomSheet } from '../utils/useSmoothBottomSheet';
import { DirectionsRouteOption, RoutePoint, formatDurationHrMin, formatStepDistance } from './DirectionsPanel';

export type NavMapLayerType = 'default' | 'satellite' | 'terrain';

const NAV_MAP_TYPE_OPTIONS: {
  id: NavMapLayerType;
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

interface ActiveNavigationHUDProps {
  isActive?: boolean;
  destinationName: string;
  currentStep?: NavigationStep | null;
  steps: NavigationStep[];
  currentStepIdx: number;
  distToNextStepM: number | null;
  isRerouting: boolean;
  routeAlertMessage?: string | null;
  routeNoticeMessage?: string | null;
  onDismissRouteAlert?: () => void;
  userSpeed: number;
  effectiveHeading: number | null;
  mapBearing?: number;
  compassFollow: boolean;
  voiceEnabled: boolean;
  mapLayer: NavMapLayerType;
  isLocating?: boolean;
  routeDurationMins: number | null;
  routeDistanceKm: number | null;
  routes: DirectionsRouteOption[];
  selectedRouteIdx: number;
  userLocation?: { lat: number; lng: number } | null;
  hasActiveTrip?: boolean;
  hasActiveAlarm?: boolean;
  hasActiveLiveShare?: boolean;
  onOpenAlarm?: () => void;
  onOpenLiveShare?: () => void;
  onOpenRoadAlert?: () => void;
  hasActiveSafeCheckIn?: boolean;
  onOpenSafeRide?: () => void;
  onSendPitStop?: (type: PitStopType) => void;
  onOpenChat: () => void;
  onToggleCompass: () => void;
  onToggleVoice: () => void;
  onChangeMapLayer: (layer: NavMapLayerType) => void;
  onRecenterLocation: () => void;
  onExitNavigation: () => void;
  onSelectRouteIdx: (idx: number) => void;
  onAddStop: (pt: RoutePoint) => void;
  onFocusStep: (lat: number, lng: number) => void;
  onFitRouteOverview: () => void;
}

function formatArrivalClock(nowMs: number, durationMins: number | null): string | null {
  if (durationMins == null || !Number.isFinite(durationMins)) return null;
  const arrival = new Date(nowMs + Math.max(1, Math.round(durationMins)) * 60000);
  let hours = arrival.getHours();
  const minutes = arrival.getMinutes().toString().padStart(2, '0');
  const suffix = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${suffix}`;
}

function formatRemainingDistance(distKm: number | null): string | null {
  if (distKm == null || !Number.isFinite(distKm)) return null;
  if (distKm < 1) {
    return `${Math.max(10, Math.round(distKm * 1000))} m`;
  }
  return `${distKm} km`;
}

export const ActiveNavigationHUD: React.FC<ActiveNavigationHUDProps> = ({
  isActive = true,
  destinationName,
  currentStep,
  steps,
  currentStepIdx,
  distToNextStepM,
  isRerouting,
  routeAlertMessage,
  routeNoticeMessage,
  onDismissRouteAlert,
  userSpeed,
  effectiveHeading,
  mapBearing = 0,
  compassFollow,
  voiceEnabled,
  mapLayer,
  isLocating = false,
  routeDurationMins,
  routeDistanceKm,
  routes,
  selectedRouteIdx,
  userLocation,
  hasActiveTrip = false,
  hasActiveAlarm = false,
  hasActiveLiveShare = false,
  onOpenAlarm,
  onOpenLiveShare,
  onOpenRoadAlert,
  hasActiveSafeCheckIn = false,
  onOpenSafeRide,
  onSendPitStop,
  onOpenChat,
  onToggleCompass,
  onToggleVoice,
  onChangeMapLayer,
  onRecenterLocation,
  onExitNavigation,
  onSelectRouteIdx,
  onAddStop,
  onFocusStep,
  onFitRouteOverview
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showOverviewDrawer, setShowOverviewDrawer] = useState(false);
  const [drawerMaxHeight, setDrawerMaxHeight] = useState<number>(() =>
    Math.min(360, Math.round((typeof window !== 'undefined' ? window.innerHeight : 760) * 0.45))
  );
  const [showPitStopMenu, setShowPitStopMenu] = useState(false);
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [showNavSearch, setShowNavSearch] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const layerMenuRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqIdRef = useRef(0);
  const voiceStopRef = useRef<(() => void) | null>(null);

  const closeNavSearch = () => {
    voiceStopRef.current?.();
    voiceStopRef.current = null;
    setIsListeningVoice(false);
    setShowNavSearch(false);
  };

  const {
    currentHeight: drawerHeight,
    isDragging: isDraggingDrawer,
    progress: drawerProgress,
    justDraggedRef: justDraggedDrawerRef,
    dragHandlers: drawerDragHandlers
  } = useSmoothBottomSheet({
    minHeight: 0,
    maxHeight: drawerMaxHeight,
    isExpanded: showOverviewDrawer,
    onExpandedChange: (next) => {
      setShowOverviewDrawer(next);
      if (next) onFitRouteOverview();
    }
  });

  useEffect(() => {
    const onResize = () => {
      setDrawerMaxHeight(Math.min(360, Math.round(window.innerHeight * 0.45)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Unconditional Android back button handlers
  useBackHandler(isActive && showNavSearch, closeNavSearch, 89);
  useBackHandler(isActive && showLayerMenu, () => setShowLayerMenu(false), 84);
  useBackHandler(isActive && showPitStopMenu, () => setShowPitStopMenu(false), 83);
  useBackHandler(isActive && showOverviewDrawer, () => setShowOverviewDrawer(false), 81);

  useEffect(() => {
    if (!showLayerMenu) return;
    const handleOutside = (ev: MouseEvent | TouchEvent) => {
      if (layerMenuRef.current && !layerMenuRef.current.contains(ev.target as Node)) {
        setShowLayerMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showLayerMenu]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (showNavSearch) {
      setSearchText('');
      setSearchResults([]);
      setTimeout(() => searchInputRef.current?.focus(), 60);
    } else if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
  }, [showNavSearch]);

  useEffect(() => {
    return () => {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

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
      onResult: (transcript) => runSearch(transcript),
      onError: (msg) => alert(msg),
      onEnd: () => {
        voiceStopRef.current = null;
        setIsListeningVoice(false);
      }
    });
  };

  const renderBannerIcon = (modifier?: string, type?: string) => {
    if (type === 'arrive') return <Flag className="w-8 h-8 text-white" />;
    if (type === 'roundabout' || type === 'rotary' || modifier === 'uturn') {
      return <RotateCcw className="w-8 h-8 text-white" />;
    }
    if (modifier?.includes('left')) return <ArrowLeft className="w-8 h-8 text-white" />;
    if (modifier?.includes('right')) return <ArrowRight className="w-8 h-8 text-white" />;
    return <ArrowUp className="w-8 h-8 text-white" />;
  };

  const renderSmallStepIcon = (modifier?: string, type?: string) => {
    if (type === 'arrive') return <Flag className="w-4 h-4 text-rose-500" />;
    if (type === 'roundabout' || type === 'rotary' || modifier === 'uturn') {
      return <RotateCcw className="w-4 h-4 text-amber-600" />;
    }
    if (modifier?.includes('left')) return <ArrowLeft className="w-4 h-4 text-emerald-700" />;
    if (modifier?.includes('right')) return <ArrowRight className="w-4 h-4 text-emerald-700" />;
    return <ArrowUp className="w-4 h-4 text-emerald-700" />;
  };

  const remainingDistText = formatRemainingDistance(routeDistanceKm);
  const arrivalText = formatArrivalClock(nowMs, routeDurationMins);
  const remainingSteps = steps.slice(Math.max(0, currentStepIdx));

  const renderBannerInstruction = () => {
    if (isRerouting) {
      return (
        <span className="text-lg sm:text-xl font-bold leading-snug flex items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-100 shrink-0" />
          Rerouting from your location...
        </span>
      );
    }
    if (currentStep?.roadName) {
      const prefix =
        currentStep.maneuverType === 'turn'
          ? currentStep.modifier?.includes('left')
            ? 'left onto'
            : currentStep.modifier?.includes('right')
              ? 'right onto'
              : 'onto'
          : 'towards';
      return (
        <span className="text-lg sm:text-xl font-normal leading-snug line-clamp-2">
          {prefix} <strong className="font-bold">{currentStep.roadName}</strong>
        </span>
      );
    }
    return (
      <span className="text-lg sm:text-xl font-bold leading-snug line-clamp-2">
        {currentStep?.instruction || destinationName.split(',')[0]}
      </span>
    );
  };

  const needleDeg = compassFollow ? -mapBearing : 0;

  return (
    <>
      {/* Top Emerald-Green Google-Maps-Style Maneuver Banner + Top-Right Map Type Picker */}
      <div className="absolute top-3 left-3 right-3 z-30 max-w-xl mx-auto pointer-events-none">
        <div className="bg-[#0d6548] text-white rounded-2xl shadow-2xl px-4 py-3.5 flex items-center gap-3.5 border border-emerald-500/30 pointer-events-auto">
          <div className="flex flex-col items-center justify-center shrink-0 min-w-[44px]">
            {renderBannerIcon(currentStep?.modifier, currentStep?.maneuverType)}
            {distToNextStepM != null && !isRerouting && (
              <span className="text-[11px] font-bold text-emerald-100 mt-0.5 whitespace-nowrap">
                {formatStepDistance(distToNextStepM)}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">{renderBannerInstruction()}</div>
        </div>

        {/* Unreachable / No-Route Alert Banner */}
        {routeAlertMessage && (
          <div className="mt-2 bg-rose-600 text-white rounded-2xl shadow-2xl px-3.5 py-2.5 flex items-center gap-2.5 border border-rose-300/60 pointer-events-auto">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-200" />
            <span className="text-xs sm:text-sm font-bold leading-snug flex-1">
              {routeAlertMessage}
            </span>
            {onDismissRouteAlert && (
              <button
                type="button"
                onClick={onDismissRouteAlert}
                className="w-7 h-7 rounded-full bg-rose-700/80 hover:bg-rose-800 flex items-center justify-center shrink-0 active:scale-95 transition-all"
                aria-label="Dismiss alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Route Switched / Rerouted Notice Pill */}
        {!routeAlertMessage && routeNoticeMessage && (
          <div className="mt-2 flex justify-center pointer-events-none">
            <div className="px-3.5 py-1.5 rounded-full bg-slate-900/95 text-white text-xs font-bold shadow-xl border border-indigo-400/50">
              {routeNoticeMessage}
            </div>
          </div>
        )}

        {/* Top-Right Circular Map Type Button */}
        <div className="mt-2.5 flex justify-end">
          <div ref={layerMenuRef} className="relative pointer-events-auto">
            <button
              type="button"
              onClick={() => setShowLayerMenu((v) => !v)}
              className={`w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl flex items-center justify-center active:scale-95 transition-all ${
                showLayerMenu || mapLayer !== 'default'
                  ? 'border-2 border-indigo-500 text-indigo-600'
                  : 'border border-slate-200 text-slate-800'
              }`}
              title="Choose Map Type"
              aria-label="Choose Map Type"
            >
              <Layers className="w-5 h-5" />
            </button>

            {showLayerMenu && (
              <div
                className="absolute right-0 mt-2 w-52 bg-slate-900 border border-slate-700 rounded-2xl p-2.5 shadow-2xl z-40 space-y-2"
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
                    onClick={() => setShowLayerMenu(false)}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800"
                    aria-label="Close map type menu"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-col gap-1.5">
                  {NAV_MAP_TYPE_OPTIONS.map((opt) => {
                    const active = mapLayer === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onChangeMapLayer(opt.id);
                          setShowLayerMenu(false);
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
        </div>
      </div>

      {/* Right-Side White Circular Controls Stack: Chat (Group Trip only), Compass, Search, Speaker, Current Location */}
      <div className="absolute right-3 bottom-28 z-30 flex flex-col gap-2.5 items-center pointer-events-auto">
        {/* Chat Shortcut (Group Trip navigation only) */}
        {hasActiveTrip && (
          <button
            type="button"
            onClick={onOpenChat}
            className="w-11 h-11 rounded-full bg-white hover:bg-slate-100 text-indigo-600 shadow-2xl border border-slate-200 flex items-center justify-center active:scale-95 transition-transform"
            title="Open Group Chat"
            aria-label="Open Group Chat"
          >
            <MessageCircle className="w-5 h-5" />
          </button>
        )}

        {/* Compass Toggle */}
        <button
          type="button"
          onClick={onToggleCompass}
          className={`w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl flex items-center justify-center active:scale-95 transition-transform ${
            compassFollow ? 'border-2 border-blue-500 ring-2 ring-blue-300/60' : 'border border-slate-200'
          }`}
          title={compassFollow ? 'Switch to North-Up' : 'Switch to Heading-Up'}
          aria-label={compassFollow ? 'Switch to North-Up' : 'Switch to Heading-Up'}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-6 h-6"
            style={{
              transform: `rotate(${needleDeg.toFixed(1)}deg)`,
              transition: compassFollow ? 'transform 60ms linear' : 'transform 260ms ease-out'
            }}
          >
            <polygon points="12,3 15.2,12 8.8,12" fill="#dc2626" />
            <polygon points="12,21 15.2,12 8.8,12" fill="#cbd5e1" stroke="#94a3b8" strokeWidth="0.4" />
            <circle cx="12" cy="12" r="1.4" fill="#ffffff" />
          </svg>
        </button>

        {/* Search / Add Stop Along Route */}
        <button
          type="button"
          onClick={() => setShowNavSearch(true)}
          className="w-11 h-11 rounded-full bg-white hover:bg-slate-100 text-slate-800 shadow-2xl border border-slate-200 flex items-center justify-center active:scale-95 transition-transform"
          title="Search & add stop"
          aria-label="Search and add stop"
        >
          <Search className="w-5 h-5" />
        </button>

        {/* Speaker / Voice Toggle */}
        <button
          type="button"
          onClick={onToggleVoice}
          className="w-11 h-11 rounded-full bg-white hover:bg-slate-100 text-slate-800 shadow-2xl border border-slate-200 flex items-center justify-center active:scale-95 transition-transform"
          title={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
          aria-label={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
        >
          {voiceEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 text-slate-500" />}
        </button>

        {/* Current Location Recenter Button */}
        <button
          type="button"
          onClick={onRecenterLocation}
          disabled={isLocating}
          className={`w-11 h-11 rounded-full bg-white hover:bg-slate-100 shadow-2xl flex items-center justify-center active:scale-95 transition-all ${
            compassFollow ? 'border-2 border-blue-500/80 text-blue-600' : 'border border-slate-200 text-slate-800'
          }`}
          title="Center on My Location"
          aria-label="Center on My Location"
        >
          {isLocating ? (
            <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
          ) : (
            <LocateFixed className={`w-5 h-5 ${compassFollow ? 'text-blue-600' : 'text-slate-800'}`} />
          )}
        </button>
      </div>

      {/* Bottom-Left One-Tap Group Pit-Stop Trigger (active trip only) */}
      {hasActiveTrip && onSendPitStop && (
        <div className="absolute left-3 bottom-[196px] z-30 flex flex-col items-start gap-2 pointer-events-auto">
          {showPitStopMenu && (
            <div className="bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-2 shadow-2xl grid grid-cols-2 gap-1.5 w-48">
              {[
                { type: 'fuel' as PitStopType, emoji: '⛽', label: 'Low Fuel' },
                { type: 'food' as PitStopType, emoji: '🍽️', label: 'Food Break' },
                { type: 'breakdown' as PitStopType, emoji: '🔧', label: 'Breakdown' },
                { type: 'restroom' as PitStopType, emoji: '🚻', label: 'Restroom' }
              ].map((item) => (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => {
                    onSendPitStop(item.type);
                    setShowPitStopMenu(false);
                  }}
                  className="px-2 py-2 rounded-xl bg-slate-800 hover:bg-amber-600 text-white text-[11px] font-bold flex items-center justify-center gap-1 transition-colors"
                >
                  <span>{item.emoji}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowPitStopMenu((v) => !v)}
            className={`w-12 h-12 rounded-full bg-white hover:bg-amber-50 text-amber-600 shadow-2xl border flex items-center justify-center active:scale-95 transition-all ${
              showPitStopMenu ? 'border-amber-500 ring-2 ring-amber-300/70' : 'border-slate-200'
            }`}
            title="Send Group Pit-Stop Alert"
            aria-label="Send Group Pit-Stop Alert"
          >
            <Wrench className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* Bottom-Left Live Speedometer Circle + Quick Wake-Me Alarm Circle */}
      <div className="absolute left-3 bottom-32 z-30 flex items-center gap-2 pointer-events-auto">
        <div className="w-14 h-14 rounded-full bg-white text-slate-900 shadow-2xl border border-slate-200 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-lg font-black leading-none">{Math.max(0, Math.round(userSpeed || 0))}</span>
          <span className="text-[10px] font-bold text-slate-500 mt-0.5 leading-none">km/h</span>
        </div>
        {onOpenAlarm && (
          <button
            type="button"
            onClick={onOpenAlarm}
            className={`w-11 h-11 rounded-full shadow-2xl border flex items-center justify-center active:scale-95 transition-all ${
              hasActiveAlarm
                ? 'bg-amber-500 text-slate-950 border-amber-300 ring-2 ring-amber-300/60'
                : 'bg-white hover:bg-amber-50 text-amber-600 border-slate-200'
            }`}
            title={hasActiveAlarm ? 'Wake-Me Alarm Active (Tap to edit)' : 'Set Wake-Me Location Alarm'}
            aria-label="Wake-Me Location Alarm"
          >
            <BellRing className="w-5 h-5" />
          </button>
        )}
        {onOpenLiveShare && (
          <button
            type="button"
            onClick={onOpenLiveShare}
            className={`w-11 h-11 rounded-full shadow-2xl border flex items-center justify-center active:scale-95 transition-all ${
              hasActiveLiveShare
                ? 'bg-emerald-500 text-white border-emerald-300 ring-2 ring-emerald-300/70 animate-pulse'
                : 'bg-white hover:bg-emerald-50 text-emerald-600 border-slate-200'
            }`}
            title={hasActiveLiveShare ? 'Live Browser Link Active (Share / Stop)' : 'Share Live Browser Link'}
            aria-label="Share Live Browser Tracking Link"
          >
            <Share2 className="w-5 h-5" />
          </button>
        )}
        {onOpenRoadAlert && (
          <button
            type="button"
            onClick={onOpenRoadAlert}
            className="w-11 h-11 rounded-full shadow-2xl border bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-300 flex items-center justify-center active:scale-95 transition-all"
            title="Report Road Hazard (Accident, Police, Traffic, Waterlogging)"
            aria-label="Report Road Hazard"
          >
            <AlertTriangle className="w-5 h-5" />
          </button>
        )}
        {onOpenSafeRide && (
          <button
            type="button"
            onClick={onOpenSafeRide}
            className={`w-11 h-11 rounded-full shadow-2xl border flex items-center justify-center active:scale-95 transition-all ${
              hasActiveSafeCheckIn
                ? 'bg-emerald-500 text-slate-950 border-emerald-300 ring-2 ring-emerald-300/70 animate-pulse'
                : 'bg-white hover:bg-emerald-50 text-emerald-600 border-slate-200'
            }`}
            title={hasActiveSafeCheckIn ? "Safe-Ride Timer Active (Tap to Check In)" : "Start Safe-Ride Night Check-In Timer"}
            aria-label="Safe-Ride Check-In Timer"
          >
            <ShieldCheck className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Google-Maps-Style White Navigation Card (Smooth Finger-Draggable Drawer) */}
      <div className="absolute bottom-0 left-0 right-0 z-30 bg-white text-slate-900 rounded-t-3xl shadow-2xl border-t border-slate-200 pointer-events-auto">
        <div className="max-w-xl mx-auto">
          <div style={{ touchAction: 'pan-x' }} {...drawerDragHandlers} className="select-none">
            <button
              type="button"
              style={{ touchAction: 'none' }}
              onClick={() => {
                if (justDraggedDrawerRef.current) return;
                const next = !showOverviewDrawer;
                setShowOverviewDrawer(next);
                if (next) onFitRouteOverview();
              }}
              className="w-full flex justify-center pt-2.5 pb-1 cursor-grab active:cursor-grabbing"
              aria-label="Toggle route overview"
            >
              <span className="w-10 h-1.5 rounded-full bg-slate-300" />
            </button>

            <div className="px-4 pt-0.5 pb-4 flex items-center justify-between gap-3">
              {/* Exit Circle (✕) */}
              <button
                type="button"
                onClick={onExitNavigation}
                className="w-12 h-12 rounded-full border-2 border-slate-300 hover:bg-slate-100 text-slate-800 flex items-center justify-center active:scale-95 transition-all shrink-0"
                title="Exit navigation"
                aria-label="Exit navigation"
              >
                <X className="w-6 h-6" />
              </button>

              {/* Center Live ETA / Distance / Arrival Clock */}
              <button
                type="button"
                onClick={() => {
                  if (justDraggedDrawerRef.current) return;
                  const next = !showOverviewDrawer;
                  setShowOverviewDrawer(next);
                  if (next) onFitRouteOverview();
                }}
                className="min-w-0 flex-1 text-center"
              >
                <div className="text-2xl font-extrabold text-emerald-700 leading-tight">
                  {routeDurationMins != null ? formatDurationHrMin(routeDurationMins) : '--'}
                </div>
                <div className="text-sm font-medium text-slate-600 mt-0.5 truncate">
                  {remainingDistText && arrivalText
                    ? `${remainingDistText} • ${arrivalText}`
                    : remainingDistText || arrivalText || destinationName.split(',')[0]}
                </div>
              </button>

              {/* Route Overview / Steps Fork Circle */}
              <button
                type="button"
                onClick={() => {
                  const next = !showOverviewDrawer;
                  setShowOverviewDrawer(next);
                  if (next) onFitRouteOverview();
                }}
                className={`w-12 h-12 rounded-full border-2 flex items-center justify-center active:scale-95 transition-all shrink-0 ${
                  showOverviewDrawer
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                    : 'border-slate-300 hover:bg-slate-100 text-slate-800'
                }`}
                title="Route overview & steps"
                aria-label="Route overview and steps"
              >
                <GitFork className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Smoothly Expandable Alternate Routes & Remaining Steps Drawer */}
          <div
            className="border-t border-slate-200"
            style={{
              height: `${Math.round(drawerHeight)}px`,
              opacity: drawerProgress > 0.02 ? 1 : 0,
              borderTopWidth: drawerProgress > 0.02 ? 1 : 0,
              overflow: isDraggingDrawer || !showOverviewDrawer ? 'hidden' : 'auto',
              pointerEvents: showOverviewDrawer ? 'auto' : 'none',
              transition: isDraggingDrawer
                ? 'none'
                : 'height 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease'
            }}
          >
            <div className="px-4 py-3 space-y-2.5">
              {routes.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {routes.map((rt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onSelectRouteIdx(idx)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border whitespace-nowrap transition-all ${
                        idx === selectedRouteIdx
                          ? 'bg-emerald-700 border-emerald-700 text-white'
                          : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {rt.label} • {formatDurationHrMin(rt.durationMins, true)} ({rt.distanceKm} km)
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                {remainingSteps.map((st, idx) => (
                  <button
                    key={`${idx}-${st.lat}-${st.lng}`}
                    type="button"
                    onClick={() => {
                      onFocusStep(st.lat, st.lng);
                      setShowOverviewDrawer(false);
                    }}
                    className="w-full text-left flex items-start gap-2.5 px-2.5 py-2 rounded-xl hover:bg-slate-100 border border-slate-100 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                      {renderSmallStepIcon(st.modifier, st.maneuverType)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-900 leading-snug">{st.instruction}</p>
                      {st.roadName && <p className="text-[11px] text-slate-500 truncate">{st.roadName}</p>}
                    </div>
                    <span className="text-[11px] font-mono font-bold text-slate-600 shrink-0 mt-0.5">
                      {formatStepDistance(st.distanceM)}
                    </span>
                  </button>
                ))}
                {remainingSteps.length === 0 && (
                  <p className="text-xs text-slate-500 text-center py-3">
                    Following active route to {destinationName.split(',')[0]}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Search Overlay (Add Stop Along Route) */}
      {showNavSearch && (
        <div
          className="absolute inset-0 z-40 bg-slate-950 flex flex-col"
          style={{ backgroundColor: '#020617' }}
        >
          <div className="px-3 py-3 border-b border-slate-800 flex items-center gap-2 bg-slate-900">
            <button
              type="button"
              onClick={closeNavSearch}
              className="p-2 rounded-full text-slate-300 hover:text-white hover:bg-slate-800"
              title="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-2xl px-3 py-2">
              <Search className="w-4 h-4 text-emerald-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchText}
                onChange={(e) => runSearch(e.target.value)}
                placeholder="Search place"
                className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none"
              />
              {isSearching && <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />}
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
                onClick={handleToggleVoiceSearch}
                className={`p-1.5 rounded-full transition-all shrink-0 ${
                  isListeningVoice ? 'bg-rose-600 text-white animate-pulse' : 'text-emerald-300 hover:bg-slate-700'
                }`}
                title="Voice search"
              >
                {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-1.5 max-w-xl w-full mx-auto">
            {searchResults.map((item, idx) => (
              <button
                key={`${item.lat}-${item.lon}-${idx}`}
                type="button"
                onClick={() => {
                  onAddStop({
                    id: `nav-stop-${Date.now()}-${idx}`,
                    name: item.display_name,
                    lat: parseFloat(item.lat),
                    lng: parseFloat(item.lon)
                  });
                  closeNavSearch();
                }}
                className="w-full text-left p-3 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-start gap-3 transition-colors"
              >
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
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
            ))}
            {!isSearching && searchText.trim().length >= 2 && searchResults.length === 0 && (
              <p className="text-xs text-slate-400 text-center py-8">No matching stops found.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
};

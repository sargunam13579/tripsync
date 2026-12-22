import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  MapPin,
  MapPinned,
  Clock,
  Loader2,
  LocateFixed,
  Car,
  Bike,
  Footprints,
  TrainFront,
  Navigation,
  X,
  Mic,
  MicOff
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import {
  checkDeviceLocationReady,
  getAccurateCurrentLocation,
  requestEnableDeviceLocation
} from '../utils/gps';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';
import { useBackHandler } from '../utils/backNavigation';
import { LocationPickerModal } from './LocationPickerModal';

export type MapTravelMode = 'driving' | 'two_wheeler' | 'walking' | 'transit';

interface DirectionModalProps {
  isOpen: boolean;
  isActive?: boolean;
  onClose: () => void;
  travelMode: MapTravelMode;
  onTravelModeChange: (mode: MapTravelMode) => void;
  userLocation?: { lat: number; lng: number } | null;
  onUpdateUserLocation?: (loc: { lat: number; lng: number }) => void;
  searchHistory: { name: string; address: string; lat: number; lng: number }[];
  onClearHistory?: () => void;
  onSelectRoute: (
    destination: { name: string; lat: number; lng: number; address?: string },
    origin?: { name: string; lat: number; lng: number } | null
  ) => void;
}

export const DirectionModal: React.FC<DirectionModalProps> = ({
  isOpen,
  isActive = true,
  onClose,
  travelMode,
  onTravelModeChange,
  userLocation,
  onUpdateUserLocation,
  searchHistory,
  onClearHistory,
  onSelectRoute
}) => {
  const [originInput, setOriginInput] = useState('');
  const [selectedOrigin, setSelectedOrigin] = useState<{ name: string; lat: number; lng: number } | null>(null);
  const [isUsingCurrentLocation, setIsUsingCurrentLocation] = useState(false);
  const [isLocationEnabled, setIsLocationEnabled] = useState(false);
  const [detectedLocation, setDetectedLocation] = useState<{ lat: number; lng: number } | null>(null);

  const [showLocationPopup, setShowLocationPopup] = useState(false);
  const [dismissedLocationPopup, setDismissedLocationPopup] = useState(false);
  const [isEnablingLocation, setIsEnablingLocation] = useState(false);
  const [locationPromptError, setLocationPromptError] = useState<string | null>(null);

  const [pinPickerTarget, setPinPickerTarget] = useState<'origin' | 'destination' | null>(null);

  const [destinationInput, setDestinationInput] = useState('');
  const [activeField, setActiveField] = useState<'origin' | 'destination'>('destination');
  const [liveResults, setLiveResults] = useState<GeocodeCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [listeningField, setListeningField] = useState<'origin' | 'destination' | null>(null);

  const originInputRef = useRef<HTMLInputElement | null>(null);
  const destInputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestReqIdRef = useRef(0);
  const voiceStopRef = useRef<(() => void) | null>(null);
  const userTouchedOriginRef = useRef(false);

  // Unconditional Android back button hooks
  useBackHandler(isActive && isOpen && pinPickerTarget !== null, () => setPinPickerTarget(null), 95);
  useBackHandler(isActive && isOpen && showLocationPopup, () => setShowLocationPopup(false), 92);
  useBackHandler(isActive && isOpen, () => onClose(), 85);

  useEffect(() => {
    if (userLocation) {
      setDetectedLocation(userLocation);
    }
  }, [userLocation?.lat, userLocation?.lng]);

  useEffect(() => {
    if (!isOpen) {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      setListeningField(null);
      setPinPickerTarget(null);
      setShowLocationPopup(false);
      setLocationPromptError(null);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      return;
    }

    let cancelled = false;
    userTouchedOriginRef.current = false;
    setOriginInput('');
    setSelectedOrigin(null);
    setIsUsingCurrentLocation(false);
    setDestinationInput('');
    setActiveField('destination');
    setLiveResults([]);
    setPinPickerTarget(null);
    setShowLocationPopup(false);
    setDismissedLocationPopup(false);
    setLocationPromptError(null);

    const checkLocationOnOpen = async () => {
      const status = await checkDeviceLocationReady();
      if (cancelled) return;

      const enabled = status.enabled || (!Capacitor.isNativePlatform() && Boolean(userLocation));
      if (enabled) {
        setIsLocationEnabled(true);
        if (!userTouchedOriginRef.current) {
          setIsUsingCurrentLocation(true);
          setOriginInput('Current Location');
          setSelectedOrigin(null);
        }
        if (userLocation) {
          setDetectedLocation(userLocation);
        } else {
          getAccurateCurrentLocation()
            .then((fix) => {
              if (cancelled) return;
              const loc = { lat: fix.lat, lng: fix.lng };
              setDetectedLocation(loc);
              onUpdateUserLocation?.(loc);
            })
            .catch(() => {});
        }
      } else {
        setIsLocationEnabled(false);
        if (!userTouchedOriginRef.current) {
          setIsUsingCurrentLocation(false);
          setOriginInput('');
          setSelectedOrigin(null);
        }
      }
    };

    checkLocationOnOpen();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Re-check device location when user returns from Quick Settings while modal is open
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const handleResumeCheck = async () => {
      if (document.visibilityState === 'hidden') return;
      const status = await checkDeviceLocationReady();
      if (cancelled) return;
      if (status.enabled) {
        setIsLocationEnabled(true);
        if (!originInput.trim() && !selectedOrigin && !userTouchedOriginRef.current) {
          setIsUsingCurrentLocation(true);
          setOriginInput('Current Location');
          setShowLocationPopup(false);
          setLocationPromptError(null);
          getAccurateCurrentLocation()
            .then((fix) => {
              if (cancelled) return;
              const loc = { lat: fix.lat, lng: fix.lng };
              setDetectedLocation(loc);
              onUpdateUserLocation?.(loc);
            })
            .catch(() => {});
        }
      } else {
        setIsLocationEnabled(false);
      }
    };

    window.addEventListener('focus', handleResumeCheck);
    document.addEventListener('visibilitychange', handleResumeCheck);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', handleResumeCheck);
      document.removeEventListener('visibilitychange', handleResumeCheck);
    };
  }, [isOpen, originInput, selectedOrigin]);

  useEffect(() => {
    return () => {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const anchorLocation = detectedLocation || userLocation || null;

  const triggerDebouncedSearch = (field: 'origin' | 'destination', val: string) => {
    setActiveField(field);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = val.trim();
    if (trimmed.length < 2) {
      latestReqIdRef.current += 1;
      setLiveResults([]);
      setIsSearching(false);
      return;
    }

    const reqId = ++latestReqIdRef.current;
    debounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const data = await geocodeSearch(trimmed, anchorLocation);
        if (reqId === latestReqIdRef.current) {
          setLiveResults(data);
        }
      } catch {
        if (reqId === latestReqIdRef.current) setLiveResults([]);
      } finally {
        if (reqId === latestReqIdRef.current) setIsSearching(false);
      }
    }, 280);
  };

  const handleOriginChange = (val: string) => {
    userTouchedOriginRef.current = true;
    setIsUsingCurrentLocation(false);
    setOriginInput(val);
    setSelectedOrigin(null);
    triggerDebouncedSearch('origin', val);
  };

  const handleOriginFocusOrClick = () => {
    setActiveField('origin');
    if (!isLocationEnabled && !originInput.trim() && !selectedOrigin && !dismissedLocationPopup) {
      originInputRef.current?.blur();
      setLocationPromptError(null);
      setShowLocationPopup(true);
      return;
    }
    if (isUsingCurrentLocation) {
      setTimeout(() => originInputRef.current?.select(), 0);
    }
  };

  const handleAllowLocation = async () => {
    setIsEnablingLocation(true);
    setLocationPromptError(null);
    try {
      const res = await requestEnableDeviceLocation();
      if (res.enabled) {
        if (res.fix) {
          const loc = { lat: res.fix.lat, lng: res.fix.lng };
          setDetectedLocation(loc);
          onUpdateUserLocation?.(loc);
        }
        userTouchedOriginRef.current = false;
        setIsLocationEnabled(true);
        setIsUsingCurrentLocation(true);
        setOriginInput('Current Location');
        setSelectedOrigin(null);
        setShowLocationPopup(false);
        setLiveResults([]);
        setActiveField('destination');
        setTimeout(() => destInputRef.current?.focus(), 60);
      } else {
        setLocationPromptError(res.error || 'Please turn on Location/GPS and tap Allow again.');
      }
    } finally {
      setIsEnablingLocation(false);
    }
  };

  const handleDestinationChange = (val: string) => {
    setDestinationInput(val);
    triggerDebouncedSearch('destination', val);
  };

  const handleToggleVoice = (field: 'origin' | 'destination') => {
    if (listeningField === field) {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      setListeningField(null);
      return;
    }
    voiceStopRef.current?.();
    if (!isVoiceSearchSupported()) {
      alert('Voice search is not supported on this device browser.');
      return;
    }
    setActiveField(field);
    setListeningField(field);
    voiceStopRef.current = startVoiceSearch({
      onResult: (transcript) => {
        if (field === 'origin') {
          handleOriginChange(transcript);
        } else {
          handleDestinationChange(transcript);
        }
      },
      onError: (msg) => alert(msg),
      onEnd: () => {
        voiceStopRef.current = null;
        setListeningField(null);
      }
    });
  };

  const resolveOptionalOrigin = async (): Promise<{ name: string; lat: number; lng: number } | null> => {
    if (isUsingCurrentLocation) {
      if (!userLocation && detectedLocation) {
        return { name: 'Your location', lat: detectedLocation.lat, lng: detectedLocation.lng };
      }
      return null;
    }
    if (selectedOrigin) return selectedOrigin;
    const cleanOrigin = originInput.trim();
    if (!cleanOrigin || cleanOrigin.toLowerCase() === 'current location') return null;
    const matches = await geocodeSearch(cleanOrigin, anchorLocation);
    if (matches.length > 0) {
      return {
        name: matches[0].display_name || cleanOrigin,
        lat: parseFloat(matches[0].lat),
        lng: parseFloat(matches[0].lon)
      };
    }
    return null;
  };

  const selectCandidate = async (item: GeocodeCandidate) => {
    if (activeField === 'origin') {
      const originObj = {
        name: item.display_name,
        lat: parseFloat(item.lat),
        lng: parseFloat(item.lon)
      };
      userTouchedOriginRef.current = true;
      setIsUsingCurrentLocation(false);
      setOriginInput(item.display_name.split(',')[0]);
      setSelectedOrigin(originObj);
      setLiveResults([]);
      setActiveField('destination');
      destInputRef.current?.focus();
      return;
    }

    await selectDestination({
      name: item.display_name,
      address: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon)
    });
  };

  const selectDestination = async (place: { name: string; lat: number; lng: number; address?: string }) => {
    setIsSearching(true);
    try {
      const customOrigin = await resolveOptionalOrigin();
      onSelectRoute(place, customOrigin);
      onClose();
    } finally {
      setIsSearching(false);
    }
  };

  const handleSwapEndpoints = () => {
    const prevOrigin = originInput;
    const prevDest = destinationInput;
    userTouchedOriginRef.current = true;
    setIsUsingCurrentLocation(false);
    setSelectedOrigin(null);
    setOriginInput(prevDest);
    setDestinationInput(prevOrigin);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (activeField === 'origin' && originInput.trim() && !isUsingCurrentLocation) {
      setIsSearching(true);
      try {
        const data = await geocodeSearch(originInput.trim(), anchorLocation);
        const top = data[0];
        if (!top) {
          setLiveResults([]);
          return;
        }
        userTouchedOriginRef.current = true;
        setIsUsingCurrentLocation(false);
        setOriginInput(top.display_name.split(',')[0]);
        setSelectedOrigin({
          name: top.display_name,
          lat: parseFloat(top.lat),
          lng: parseFloat(top.lon)
        });
        setLiveResults([]);
        setActiveField('destination');
        destInputRef.current?.focus();
      } finally {
        setIsSearching(false);
      }
      return;
    }

    const query = destinationInput.trim();
    if (!query) return;

    setIsSearching(true);
    try {
      const data = await geocodeSearch(query, anchorLocation);
      const top = data[0];
      if (!top) {
        setLiveResults([]);
        return;
      }
      await selectDestination({
        name: top.display_name || query,
        address: top.display_name || query,
        lat: parseFloat(top.lat),
        lng: parseFloat(top.lon)
      });
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      {/* Sleek Dark Route Planner Header */}
      <div className="p-3.5 bg-slate-900/95 border-b border-slate-800 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 flex items-center justify-center transition-colors"
              title="Back to map"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-sm font-extrabold text-white tracking-tight">Route Directions</h2>
              <p className="text-[11px] text-slate-400">Type, speak, or pin start &amp; destination</p>
            </div>
          </div>
        </div>

        {/* Origin & Destination Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-slate-950/90 border border-slate-800 rounded-2xl p-3 flex items-center gap-2.5 shadow-inner"
        >
          {/* Timeline Dots */}
          <div className="flex flex-col items-center justify-center py-1 shrink-0">
            <div className="w-3 h-3 rounded-full bg-indigo-500 ring-4 ring-indigo-500/20" />
            <div className="border-l-2 border-dotted border-slate-600 h-7 my-1" />
            <MapPin className="w-4 h-4 text-emerald-400" />
          </div>

          {/* Start & Destination Inputs (live smart autocomplete, voice mic & pin on map button) */}
          <div className="flex-1 flex flex-col gap-2 min-w-0">
            <div className="relative flex items-center">
              <input
                ref={originInputRef}
                type="text"
                enterKeyHint="search"
                value={originInput}
                onFocus={handleOriginFocusOrClick}
                onClick={handleOriginFocusOrClick}
                onChange={(e) => handleOriginChange(e.target.value)}
                placeholder={isLocationEnabled ? 'Current Location (or type start)' : 'Choose start location'}
                className={`w-full bg-slate-900 border border-slate-700/80 rounded-xl pl-3 ${
                  originInput ? 'pr-24' : 'pr-16'
                } py-2 text-xs placeholder-slate-500 focus:outline-none focus:border-indigo-500 ${
                  isUsingCurrentLocation ? 'text-sky-300 font-semibold' : 'text-slate-100'
                }`}
              />
              <div className="absolute right-1.5 flex items-center gap-0.5">
                {originInput && (
                  <button
                    type="button"
                    onClick={() => {
                      userTouchedOriginRef.current = true;
                      setIsUsingCurrentLocation(false);
                      setOriginInput('');
                      setSelectedOrigin(null);
                      if (activeField === 'origin') setLiveResults([]);
                    }}
                    className="text-slate-400 hover:text-white p-1"
                    title="Clear start location"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleToggleVoice('origin')}
                  className={`p-1 rounded-lg transition-colors ${
                    listeningField === 'origin'
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'text-indigo-400 hover:bg-slate-800'
                  }`}
                  title="Voice search start location"
                >
                  {listeningField === 'origin' ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    voiceStopRef.current?.();
                    voiceStopRef.current = null;
                    setListeningField(null);
                    setPinPickerTarget('origin');
                  }}
                  className="p-1 rounded-lg text-emerald-400 hover:bg-slate-800 transition-colors"
                  title="Pin start location on map"
                >
                  <MapPinned className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="relative flex items-center">
              <input
                ref={destInputRef}
                type="text"
                enterKeyHint="search"
                value={destinationInput}
                onFocus={() => setActiveField('destination')}
                onChange={(e) => handleDestinationChange(e.target.value)}
                autoFocus
                placeholder="Choose destination"
                className={`w-full bg-slate-900 border border-slate-700 rounded-xl pl-3 ${
                  destinationInput ? 'pr-24' : 'pr-16'
                } py-2 text-xs font-semibold text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500`}
              />
              <div className="absolute right-1.5 flex items-center gap-0.5">
                {destinationInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setDestinationInput('');
                      if (activeField === 'destination') setLiveResults([]);
                    }}
                    className="text-slate-400 hover:text-white p-1"
                    title="Clear destination"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleToggleVoice('destination')}
                  className={`p-1 rounded-lg transition-colors ${
                    listeningField === 'destination'
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'text-cyan-400 hover:bg-slate-800'
                  }`}
                  title="Voice search destination"
                >
                  {listeningField === 'destination' ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    voiceStopRef.current?.();
                    voiceStopRef.current = null;
                    setListeningField(null);
                    setPinPickerTarget('destination');
                  }}
                  className="p-1 rounded-lg text-emerald-400 hover:bg-slate-800 transition-colors"
                  title="Pin destination on map"
                >
                  <MapPinned className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Centered Swap Button (Go button removed) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleSwapEndpoints}
              className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors flex items-center justify-center"
              title="Swap start and destination"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>
        </form>

        {/* Travel Mode Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {[
            { id: 'driving', label: 'Car', icon: Car },
            { id: 'two_wheeler', label: 'Bike', icon: Bike },
            { id: 'walking', label: 'Walk', icon: Footprints },
            { id: 'transit', label: 'Transit', icon: TrainFront }
          ].map((m) => {
            const ModeIcon = m.icon;
            const isSelected = travelMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onTravelModeChange(m.id as MapTravelMode)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition-all shrink-0 ${
                  isSelected
                    ? 'bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-600/30'
                    : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:bg-slate-800'
                }`}
              >
                <ModeIcon className="w-3.5 h-3.5" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Search Results or Clean Recent List */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {isSearching && (
          <div className="flex items-center justify-center p-6 text-slate-400 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" /> Smart searching locations...
          </div>
        )}

        {liveResults.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-slate-400 px-1 uppercase tracking-wider block">
              {activeField === 'origin' ? 'Choose Start Location' : 'Matching Destinations'}
            </span>
            {liveResults.map((item, idx) => (
              <button
                key={idx}
                onClick={() => selectCandidate(item)}
                className="w-full text-left p-3 bg-slate-900/80 hover:bg-slate-800 border border-slate-800 rounded-2xl flex items-start gap-3 transition-colors"
              >
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border ${
                    activeField === 'origin'
                      ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400'
                      : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-400'
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="block text-xs font-bold text-white truncate">
                      {item.display_name.split(',')[0]}
                    </strong>
                    {item.distanceKm != null && (
                      <span className="text-[10px] font-bold text-emerald-400 shrink-0">
                        {item.distanceKm} km
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400 line-clamp-1 mt-0.5 block">
                    {item.display_name}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}

        {liveResults.length === 0 && !isSearching && (
          <>
            {searchHistory.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Recent Searches
                  </span>
                  {onClearHistory && (
                    <button
                      type="button"
                      onClick={onClearHistory}
                      className="text-[11px] font-semibold text-rose-400 hover:text-rose-300"
                    >
                      Clear
                    </button>
                  )}
                </div>
                {searchHistory.map((place, idx) => (
                  <button
                    key={idx}
                    onClick={() => selectDestination(place)}
                    className="w-full text-left p-3 bg-slate-900/80 hover:bg-slate-800 border border-slate-800 rounded-2xl flex items-start gap-3 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-full bg-slate-800 flex items-center justify-center text-indigo-400 shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold text-white truncate">{place.name}</h4>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">{place.address}</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="p-10 text-center space-y-2">
                <div className="w-12 h-12 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-cyan-400">
                  <Navigation className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-slate-200">Where do you want to go?</p>
                <p className="text-xs text-slate-400">
                  Supports Tamil names, nicknames (kovai, trichy, pondy), typos, voice search &amp; map pinning.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Full-Page Map Pin Location Picker */}
      {pinPickerTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950 overflow-y-auto">
          <LocationPickerModal
            isOpen={true}
            title={pinPickerTarget === 'origin' ? 'Pin Start Location' : 'Pin Destination Location'}
            initialLocation={
              pinPickerTarget === 'origin'
                ? selectedOrigin || detectedLocation || userLocation || null
                : detectedLocation || userLocation || null
            }
            onClose={() => setPinPickerTarget(null)}
            onConfirm={(picked) => {
              const target = pinPickerTarget;
              setPinPickerTarget(null);
              if (target === 'origin') {
                userTouchedOriginRef.current = true;
                setSelectedOrigin({ name: picked.name, lat: picked.lat, lng: picked.lng });
                setOriginInput(picked.name.split(',')[0]);
                setIsUsingCurrentLocation(false);
                setLiveResults([]);
                setActiveField('destination');
                setTimeout(() => destInputRef.current?.focus(), 80);
              } else {
                setDestinationInput(picked.name.split(',')[0]);
                selectDestination({
                  name: picked.name,
                  address: picked.name,
                  lat: picked.lat,
                  lng: picked.lng
                });
              }
            }}
          />
        </div>
      )}

      {/* Turn On Location Allow Popup */}
      {showLocationPopup && (
        <div className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-full bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                <LocateFixed className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-white">Turn on Location</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Turn on device location to automatically use your current location as the start point.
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
                  setDismissedLocationPopup(true);
                  setTimeout(() => originInputRef.current?.focus(), 40);
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition-colors"
              >
                Type manually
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
    </div>
  );
};

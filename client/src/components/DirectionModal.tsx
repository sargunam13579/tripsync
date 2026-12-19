import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Search,
  MapPin,
  Clock,
  Loader2,
  Car,
  Bike,
  Footprints,
  TrainFront,
  Navigation,
  X,
  Mic,
  MicOff
} from 'lucide-react';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';

export type MapTravelMode = 'driving' | 'two_wheeler' | 'walking' | 'transit';

interface DirectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  travelMode: MapTravelMode;
  onTravelModeChange: (mode: MapTravelMode) => void;
  userLocation?: { lat: number; lng: number } | null;
  searchHistory: { name: string; address: string; lat: number; lng: number }[];
  onClearHistory?: () => void;
  onSelectRoute: (
    destination: { name: string; lat: number; lng: number; address?: string },
    origin?: { name: string; lat: number; lng: number } | null
  ) => void;
}

export const DirectionModal: React.FC<DirectionModalProps> = ({
  isOpen,
  onClose,
  travelMode,
  onTravelModeChange,
  userLocation,
  searchHistory,
  onClearHistory,
  onSelectRoute
}) => {
  const [originInput, setOriginInput] = useState('');
  const [selectedOrigin, setSelectedOrigin] = useState<{ name: string; lat: number; lng: number } | null>(null);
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

  useEffect(() => {
    if (isOpen) {
      setOriginInput('');
      setSelectedOrigin(null);
      setDestinationInput('');
      setActiveField('destination');
      setLiveResults([]);
    } else {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      setListeningField(null);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      voiceStopRef.current?.();
      voiceStopRef.current = null;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  if (!isOpen) return null;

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
        const data = await geocodeSearch(trimmed, userLocation);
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
    setOriginInput(val);
    setSelectedOrigin(null);
    triggerDebouncedSearch('origin', val);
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
    if (selectedOrigin) return selectedOrigin;
    const cleanOrigin = originInput.trim();
    if (!cleanOrigin) return null;
    const matches = await geocodeSearch(cleanOrigin, userLocation);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = destinationInput.trim();
    if (!query) return;

    setIsSearching(true);
    try {
      const data = await geocodeSearch(query, userLocation);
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
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/80 transition-colors"
              title="Back to map"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-sm font-extrabold text-white tracking-tight">Route Directions</h2>
              <p className="text-[11px] text-slate-400">Type or speak start &amp; destination</p>
            </div>
          </div>
        </div>

        {/* Origin & Destination Card */}
        <form
          onSubmit={handleSubmit}
          className="bg-slate-950/90 border border-slate-800 rounded-2xl p-3 flex items-center gap-3 shadow-inner"
        >
          {/* Timeline Dots */}
          <div className="flex flex-col items-center justify-center py-1 shrink-0">
            <div className="w-3 h-3 rounded-full bg-indigo-500 ring-4 ring-indigo-500/20" />
            <div className="border-l-2 border-dotted border-slate-600 h-7 my-1" />
            <MapPin className="w-4 h-4 text-emerald-400" />
          </div>

          {/* Start & Destination Inputs (both with live smart autocomplete & voice mic) */}
          <div className="flex-1 flex flex-col gap-2 min-w-0">
            <div className="relative flex items-center">
              <input
                ref={originInputRef}
                type="text"
                value={originInput}
                onFocus={() => setActiveField('origin')}
                onChange={(e) => handleOriginChange(e.target.value)}
                placeholder="Start location (optional • uses GPS)"
                className="w-full bg-slate-900 border border-slate-700/80 rounded-xl pl-3 pr-14 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
              <div className="absolute right-1.5 flex items-center gap-1">
                {originInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setOriginInput('');
                      setSelectedOrigin(null);
                      if (activeField === 'origin') setLiveResults([]);
                    }}
                    className="text-slate-400 hover:text-white p-0.5"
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
              </div>
            </div>

            <div className="relative flex items-center">
              <input
                ref={destInputRef}
                type="text"
                value={destinationInput}
                onFocus={() => setActiveField('destination')}
                onChange={(e) => handleDestinationChange(e.target.value)}
                autoFocus
                placeholder="Choose destination"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-3 pr-14 py-2 text-xs font-semibold text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500"
              />
              <div className="absolute right-1.5 flex items-center gap-1">
                {destinationInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setDestinationInput('');
                      if (activeField === 'destination') setLiveResults([]);
                    }}
                    className="text-slate-400 hover:text-white p-0.5"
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
              </div>
            </div>
          </div>

          {/* Swap & Route Button */}
          <div className="flex flex-col gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                const prevOrigin = originInput;
                setOriginInput(destinationInput);
                setSelectedOrigin(null);
                setDestinationInput(prevOrigin);
              }}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors flex items-center justify-center"
              title="Swap start and destination"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
            <button
              type="submit"
              disabled={!destinationInput.trim() || isSearching}
              className="px-3 py-2 bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-40 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1 shadow-lg shadow-cyan-500/20"
            >
              {isSearching ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Search className="w-3.5 h-3.5" />
                  <span>Go</span>
                </>
              )}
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
                onClick={() => onTravelModeChange(m.id as any)}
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
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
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
                    <div className="w-9 h-9 rounded-xl bg-slate-800 flex items-center justify-center text-indigo-400 shrink-0">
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
                <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-cyan-400">
                  <Navigation className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-slate-200">Where do you want to go?</p>
                <p className="text-xs text-slate-400">
                  Supports Tamil names, nicknames (kovai, trichy, pondy), typos &amp; voice search.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

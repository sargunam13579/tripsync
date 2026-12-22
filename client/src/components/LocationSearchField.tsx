import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X, Mic, MicOff } from 'lucide-react';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';

interface LocationSearchFieldProps {
  label: string;
  placeholder?: string;
  value: string;
  hasPinnedCoords: boolean;
  userLocation?: { lat: number; lng: number } | null;
  onChangeText: (text: string) => void;
  onSelectLocation: (loc: { name: string; lat: number; lng: number }) => void;
  onOpenMapPicker: () => void;
}

/** Input field combining live map geocoding suggestions with a manual map-pin trigger. */
export const LocationSearchField: React.FC<LocationSearchFieldProps> = ({
  label,
  placeholder = 'Search place or pin on map',
  value,
  hasPinnedCoords,
  userLocation,
  onChangeText,
  onSelectLocation,
  onOpenMapPicker
}) => {
  const [results, setResults] = useState<GeocodeCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isListeningVoice, setIsListeningVoice] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestReqIdRef = useRef(0);
  const voiceStopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      voiceStopRef.current?.();
      voiceStopRef.current = null;
    };
  }, []);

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
      onResult: (transcript) => handleInputChange(transcript),
      onError: (msg) => alert(msg),
      onEnd: () => {
        voiceStopRef.current = null;
        setIsListeningVoice(false);
      }
    });
  };

  const handleInputChange = (nextVal: string) => {
    onChangeText(nextVal);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = nextVal.trim();
    if (trimmed.length < 2) {
      latestReqIdRef.current += 1;
      setIsSearching(false);
      setResults([]);
      setIsOpen(false);
      return;
    }

    const reqId = ++latestReqIdRef.current;
    debounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const candidates = await geocodeSearch(trimmed, userLocation);
        if (reqId === latestReqIdRef.current) {
          setResults(candidates);
          setIsOpen(candidates.length > 0);
        }
      } catch {
        if (reqId === latestReqIdRef.current) {
          setResults([]);
          setIsOpen(false);
        }
      } finally {
        if (reqId === latestReqIdRef.current) {
          setIsSearching(false);
        }
      }
    }, 320);
  };

  const selectCandidate = (item: GeocodeCandidate) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    latestReqIdRef.current += 1;
    setResults([]);
    setIsOpen(false);
    setIsSearching(false);
    inputRef.current?.blur();
    onSelectLocation({
      name: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon)
    });
  };

  const handleEnterSubmit = async () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    latestReqIdRef.current += 1;
    inputRef.current?.blur();

    const trimmed = value.trim();
    if (!trimmed) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    const cachedTop = results[0];
    setResults([]);
    setIsOpen(false);
    setIsSearching(true);

    try {
      const candidates = await geocodeSearch(trimmed, userLocation);
      const top = candidates[0] || cachedTop;
      if (top) {
        onSelectLocation({
          name: top.display_name,
          lat: parseFloat(top.lat),
          lng: parseFloat(top.lon)
        });
      }
    } finally {
      setIsSearching(false);
    }
  };

  const handleClear = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    latestReqIdRef.current += 1;
    setResults([]);
    setIsOpen(false);
    setIsSearching(false);
    onChangeText('');
    inputRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="text-xs text-slate-400 block mb-1">{label}</label>
      <div
        className={`flex items-center gap-1 bg-slate-800 border rounded-xl pl-2.5 pr-1.5 py-1.5 transition-colors ${
          hasPinnedCoords ? 'border-emerald-500/60' : 'border-slate-700 focus-within:border-indigo-500'
        }`}
      >
        <Search className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          enterKeyHint="search"
          placeholder={placeholder}
          value={value}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleEnterSubmit();
            }
          }}
          className="w-full min-w-0 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none py-1"
        />
        {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0" />}
        {value && !isSearching && (
          <button
            type="button"
            onClick={handleClear}
            className="p-1 text-slate-400 hover:text-white shrink-0"
            title="Clear"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={handleToggleVoice}
          className={`p-1.5 rounded-full transition-colors shrink-0 ${
            isListeningVoice
              ? 'bg-rose-600 text-white animate-pulse'
              : 'text-indigo-300 hover:bg-slate-700 hover:text-white'
          }`}
          title={isListeningVoice ? 'Stop Listening' : 'Voice Search'}
        >
          {isListeningVoice ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            onOpenMapPicker();
          }}
          className={`p-1.5 rounded-full border transition-colors shrink-0 ${
            hasPinnedCoords
              ? 'bg-emerald-600/25 border-emerald-500/50 text-emerald-300'
              : 'bg-slate-700/70 hover:bg-indigo-600 border-slate-600 text-indigo-300 hover:text-white'
          }`}
          title={`Pin ${label} on Map`}
        >
          <MapPin className="w-4 h-4" />
        </button>
      </div>

      {isOpen && results.length > 0 && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 bg-slate-900 border border-slate-700 rounded-xl p-1.5 shadow-2xl space-y-1 max-h-48 overflow-y-auto">
          <span className="text-[10px] font-bold text-slate-400 px-2 uppercase block">
            Suggestions ({results.length})
          </span>
          {results.map((item, idx) => (
            <button
              key={`${item.lat}-${item.lon}-${idx}`}
              type="button"
              onClick={() => selectCandidate(item)}
              className="w-full text-left p-2 hover:bg-indigo-950/80 rounded-lg text-xs text-slate-200 border border-transparent hover:border-indigo-500/40 flex items-start gap-2 transition-colors"
            >
              <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <span className="line-clamp-2 block">{item.display_name}</span>
                {item.distanceKm != null && (
                  <span className="text-[10px] font-bold text-emerald-400 mt-0.5 block">
                    {item.distanceKm} km away
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

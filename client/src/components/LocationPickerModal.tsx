import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Check, LocateFixed, MapPin, Search, Loader2, X, Mic, MicOff } from 'lucide-react';
import { geocodeSearch, reverseGeocode, GeocodeCandidate } from '../utils/geocode';
import { getAccurateCurrentLocation } from '../utils/gps';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';

interface LocationPickerModalProps {
  isOpen: boolean;
  title: string;
  initialLocation?: { lat: number; lng: number } | null;
  onConfirm: (picked: { name: string; lat: number; lng: number }) => void;
  onClose: () => void;
}

const pickerPinIcon = L.divIcon({
  className: 'picker-pin-icon',
  html: `
    <div style="width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;">
      <div style="background: #6366f1; width: 28px; height: 28px; border-radius: 50%; border: 3px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; color: white; font-size: 14px;">📍</div>
    </div>
  `,
  iconSize: [36, 36],
  iconAnchor: [18, 18]
});

function PickerMapController({
  center,
  flySeq,
  onPick,
  onUserInteract
}: {
  center: { lat: number; lng: number };
  flySeq: number;
  onPick: (lat: number, lng: number) => void;
  onUserInteract: () => void;
}) {
  const map = useMap();
  const lastFlySeqRef = useRef(flySeq);

  useEffect(() => {
    map.invalidateSize({ animate: false });
    const timer = setTimeout(() => map.invalidateSize({ animate: false }), 150);
    return () => clearTimeout(timer);
  }, [map]);

  // Only fly/zoom when explicitly triggered (search pick or Use GPS click)
  useEffect(() => {
    if (flySeq !== lastFlySeqRef.current) {
      lastFlySeqRef.current = flySeq;
      map.invalidateSize({ animate: false });
      map.flyTo([center.lat, center.lng], Math.max(map.getZoom(), 14), { duration: 0.45 });
    }
  }, [flySeq, center.lat, center.lng, map]);

  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
    },
    dragstart() {
      onUserInteract();
    },
    zoomstart() {
      onUserInteract();
    }
  });

  return null;
}

export const LocationPickerModal: React.FC<LocationPickerModalProps> = ({
  isOpen,
  title,
  initialLocation,
  onConfirm,
  onClose
}) => {
  const fallbackCenter = initialLocation || { lat: 11.1271, lng: 78.6569 };
  const [pin, setPin] = useState<{ lat: number; lng: number }>(fallbackCenter);
  const [flySeq, setFlySeq] = useState(0);
  const [label, setLabel] = useState<string>('Tap anywhere on map to drop pin');
  const [isResolving, setIsResolving] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<GeocodeCandidate[]>([]);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const initializedTitleRef = useRef<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestReqIdRef = useRef(0);
  const voiceStopRef = useRef<(() => void) | null>(null);
  const userInteractSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      voiceStopRef.current?.();
      voiceStopRef.current = null;
    };
  }, []);

  const runDebouncedSearch = (v: string) => {
    setSearchText(v);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const trimmed = v.trim();
    if (trimmed.length < 2) {
      latestReqIdRef.current += 1;
      setResults([]);
      return;
    }
    const reqId = ++latestReqIdRef.current;
    debounceRef.current = setTimeout(async () => {
      const found = await geocodeSearch(trimmed, pin);
      if (reqId === latestReqIdRef.current) {
        setResults(found);
      }
    }, 300);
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
      onResult: (transcript) => runDebouncedSearch(transcript),
      onError: (msg) => alert(msg),
      onEnd: () => {
        voiceStopRef.current = null;
        setIsListeningVoice(false);
      }
    });
  };

  // Initialize pin ONLY once when opened (never reset on 5-second background GPS ticks)
  useEffect(() => {
    if (!isOpen) {
      initializedTitleRef.current = null;
      return;
    }
    if (initializedTitleRef.current === title) return;
    initializedTitleRef.current = title;

    const startCenter = initialLocation || { lat: 11.1271, lng: 78.6569 };
    setPin(startCenter);
    setSearchText('');
    setResults([]);
    if (initialLocation) {
      setIsResolving(true);
      reverseGeocode(initialLocation.lat, initialLocation.lng)
        .then(setLabel)
        .finally(() => setIsResolving(false));
    } else {
      setLabel('Tap map or use GPS to pick location');
    }
  }, [isOpen, title]);

  if (!isOpen) return null;

  const handleMapTap = async (lat: number, lng: number, shouldFly = false) => {
    setPin({ lat, lng });
    if (shouldFly) setFlySeq((s) => s + 1);
    setResults([]);
    setIsResolving(true);
    try {
      const addr = await reverseGeocode(lat, lng);
      setLabel(addr);
    } finally {
      setIsResolving(false);
    }
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchText.trim()) return;
    setIsResolving(true);
    try {
      const found = await geocodeSearch(searchText, pin);
      if (found.length > 0) {
        const top = found[0];
        setPin({ lat: parseFloat(top.lat), lng: parseFloat(top.lon) });
        setFlySeq((s) => s + 1);
        setLabel(top.display_name);
        setResults([]);
      }
    } finally {
      setIsResolving(false);
    }
  };

  const handleUseGPS = async () => {
    const reqSeq = userInteractSeqRef.current;
    setIsResolving(true);
    try {
      const fix = await getAccurateCurrentLocation();
      const shouldFly = userInteractSeqRef.current === reqSeq;
      await handleMapTap(fix.lat, fix.lng, shouldFly);
    } catch {
      alert('Unable to fetch GPS. Please turn on Location/GPS.');
    } finally {
      setIsResolving(false);
    }
  };

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto space-y-4">
      {/* Page Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-extrabold text-white truncate">{title}</h2>
        <button
          type="button"
          onClick={handleUseGPS}
          className="px-3 py-1.5 rounded-xl bg-indigo-600/25 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 text-xs font-bold flex items-center gap-1.5 shrink-0"
        >
          <LocateFixed className="w-3.5 h-3.5" /> Use GPS
        </button>
      </div>

      {/* Main Page Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3.5 shadow-xl">
        {/* Quick Search Bar */}
        <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-1.5">
          <div className="flex-1 flex items-center bg-slate-800 border border-slate-700 rounded-xl px-3 py-1.5 gap-2 focus-within:border-indigo-500">
            <Search className="w-4 h-4 text-indigo-400 shrink-0" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => runDebouncedSearch(e.target.value)}
              placeholder="Search town or place to move pin..."
              className="w-full bg-transparent text-sm text-white placeholder-slate-400 focus:outline-none py-1"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => {
                  if (debounceRef.current) clearTimeout(debounceRef.current);
                  latestReqIdRef.current += 1;
                  setSearchText('');
                  setResults([]);
                }}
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
          </div>
        </form>

        {results.length > 0 && (
          <div className="max-h-44 overflow-y-auto bg-slate-950 border border-slate-700 rounded-xl divide-y divide-slate-800">
            {results.map((r, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  const lat = parseFloat(r.lat);
                  const lng = parseFloat(r.lon);
                  setPin({ lat, lng });
                  setFlySeq((s) => s + 1);
                  setLabel(r.display_name);
                  setSearchText(r.display_name.split(',')[0]);
                  setResults([]);
                }}
                className="w-full text-left p-2.5 text-xs text-slate-200 hover:bg-slate-800 flex items-start gap-2"
              >
                <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                  <span className="line-clamp-1">{r.display_name}</span>
                  {r.distanceKm != null && (
                    <span className="text-[10px] font-bold text-emerald-400 shrink-0">{r.distanceKm} km</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Interactive Map Container */}
        <div className="w-full h-[320px] sm:h-[380px] rounded-xl overflow-hidden border border-slate-700 relative">
          <MapContainer
            center={[pin.lat, pin.lng]}
            zoom={initialLocation ? 14 : 7}
            zoomSnap={0}
            zoomDelta={0.5}
            bounceAtZoomLimits={false}
            minZoom={3}
            maxZoom={20}
            className="w-full h-full z-10"
            zoomControl={false}
            attributionControl={false}
          >
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxNativeZoom={19} maxZoom={20} />
            <PickerMapController
              center={pin}
              flySeq={flySeq}
              onPick={(lat, lng) => handleMapTap(lat, lng, false)}
              onUserInteract={() => {
                userInteractSeqRef.current += 1;
              }}
            />
            <Marker position={[pin.lat, pin.lng]} icon={pickerPinIcon} />
          </MapContainer>
        </div>

        {/* Selected Location Preview */}
        <div className="flex items-start gap-2.5 bg-slate-800/70 border border-slate-700/80 rounded-xl p-3">
          <div className="w-8 h-8 rounded-full bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
            {isResolving ? <Loader2 className="w-4 h-4 animate-spin" /> : <MapPin className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-white line-clamp-2">{label}</p>
            <p className="text-[10px] font-mono text-slate-400 mt-0.5">
              {pin.lat.toFixed(5)}, {pin.lng.toFixed(5)}
            </p>
          </div>
        </div>

        {/* Page Actions */}
        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-sm font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const cleanLabel =
                label.startsWith('Tap ') ? `${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)}` : label;
              onConfirm({ name: cleanLabel, lat: pin.lat, lng: pin.lng });
            }}
            className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-lg"
          >
            <Check className="w-4 h-4" /> Confirm Pin Location
          </button>
        </div>
      </div>
    </div>
  );
};

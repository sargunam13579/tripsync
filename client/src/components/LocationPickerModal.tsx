import React, { useState, useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Check, LocateFixed, MapPin, Search, Loader2, X, Mic, MicOff } from 'lucide-react';
import { geocodeSearch, reverseGeocode, GeocodeCandidate } from '../utils/geocode';
import { getAccurateCurrentLocation } from '../utils/gps';
import { isVoiceSearchSupported, startVoiceSearch } from '../utils/voiceSearch';
import { getFallbackRasterStyle, getVectorMapStyle } from '../utils/vectorStyles';

interface LocationPickerModalProps {
  isOpen: boolean;
  title: string;
  initialLocation?: { lat: number; lng: number } | null;
  onConfirm: (picked: { name: string; lat: number; lng: number }) => void;
  onClose: () => void;
}

function makePickerPinEl(): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = '36px';
  el.style.height = '36px';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.innerHTML =
    '<div style="background:#6366f1;width:30px;height:30px;border-radius:50%;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;color:#ffffff;font-size:15px;">📍</div>';
  return el;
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

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const lastFlySeqRef = useRef(0);
  const initializedTitleRef = useRef<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestReqIdRef = useRef(0);
  const voiceStopRef = useRef<(() => void) | null>(null);
  const userInteractSeqRef = useRef(0);
  const mapTapRef = useRef<(lat: number, lng: number, hintName?: string) => void>(() => {});

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      voiceStopRef.current?.();
      voiceStopRef.current = null;
    };
  }, []);

  const handleMapTap = async (lat: number, lng: number, shouldFly = false, hintName?: string) => {
    setPin({ lat, lng });
    if (shouldFly) setFlySeq((s) => s + 1);
    setResults([]);
    setIsResolving(true);
    try {
      const addr = await reverseGeocode(lat, lng);
      setLabel(hintName && !addr.toLowerCase().includes(hintName.toLowerCase()) ? `${hintName}, ${addr}` : addr);
    } finally {
      setIsResolving(false);
    }
  };
  mapTapRef.current = (lat, lng, hintName) => {
    void handleMapTap(lat, lng, false, hintName);
  };

  // Initialize MapLibre GL vector map when opened
  useEffect(() => {
    if (!isOpen || !mapContainerRef.current || mapRef.current) return;

    const startCenter = initialLocation || { lat: 11.1271, lng: 78.6569 };
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: getFallbackRasterStyle('standard'),
      center: [startCenter.lng, startCenter.lat],
      zoom: initialLocation ? 14 : 7,
      minZoom: 3,
      maxZoom: 20,
      attributionControl: false
    });
    mapRef.current = map;

    const marker = new maplibregl.Marker({ element: makePickerPinEl(), anchor: 'center' })
      .setLngLat([startCenter.lng, startCenter.lat])
      .addTo(map);
    markerRef.current = marker;

    map.on('dragstart', () => {
      userInteractSeqRef.current += 1;
    });
    map.on('zoomstart', () => {
      userInteractSeqRef.current += 1;
    });

    map.on('click', (e) => {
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
      mapTapRef.current(e.lngLat.lat, e.lngLat.lng, hintName);
    });

    let cancelled = false;
    getVectorMapStyle('standard').then((styleSpec) => {
      if (cancelled || !mapRef.current) return;
      if (styleSpec.sources && 'carto-voyager-raster' in styleSpec.sources) return;
      map.setStyle(styleSpec);
    });

    const t = setTimeout(() => map.resize(), 150);

    return () => {
      cancelled = true;
      clearTimeout(t);
      marker.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [isOpen]);

  // Move marker cleanly when pin changes
  useEffect(() => {
    markerRef.current?.setLngLat([pin.lng, pin.lat]);
  }, [pin.lat, pin.lng]);

  // Only fly/zoom when explicitly triggered (search pick or Use GPS click)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || flySeq === lastFlySeqRef.current) return;
    lastFlySeqRef.current = flySeq;
    map.flyTo({
      center: [pin.lng, pin.lat],
      zoom: Math.max(map.getZoom(), 14.5),
      duration: 450
    });
  }, [flySeq, pin.lat, pin.lng]);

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
              className={`p-1.5 rounded-lg transition-colors shrink-0 ${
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

        {/* GPU Vector Map Container (MapLibre GL) */}
        <div className="w-full h-[320px] sm:h-[380px] rounded-xl overflow-hidden border border-slate-700 relative">
          <div ref={mapContainerRef} className="w-full h-full z-10" />
        </div>

        {/* Selected Location Preview */}
        <div className="flex items-start gap-2.5 bg-slate-800/70 border border-slate-700/80 rounded-xl p-3">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-300 shrink-0">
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
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm({ name: label, lat: pin.lat, lng: pin.lng });
              onClose();
            }}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg"
          >
            <Check className="w-4 h-4" /> Confirm Location
          </button>
        </div>
      </div>
    </div>
  );
};

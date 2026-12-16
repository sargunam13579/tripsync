import React, { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { ArrowLeft, Check, LocateFixed, MapPin, Search, Loader2 } from 'lucide-react';
import { geocodeSearch, reverseGeocode, GeocodeCandidate } from '../utils/geocode';
import { getAccurateCurrentLocation } from '../utils/gps';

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
  onPick
}: {
  center: { lat: number; lng: number };
  onPick: (lat: number, lng: number) => void;
}) {
  const map = useMap();

  useEffect(() => {
    map.invalidateSize({ animate: false });
    map.flyTo([center.lat, center.lng], Math.max(map.getZoom(), 14), { duration: 0.5 });
  }, [center.lat, center.lng, map]);

  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng);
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
  const [label, setLabel] = useState<string>('Tap anywhere on map to drop pin');
  const [isResolving, setIsResolving] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [results, setResults] = useState<GeocodeCandidate[]>([]);

  useEffect(() => {
    if (!isOpen) return;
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
  }, [isOpen, initialLocation?.lat, initialLocation?.lng]);

  if (!isOpen) return null;

  const handleMapTap = async (lat: number, lng: number) => {
    setPin({ lat, lng });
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
        setLabel(top.display_name);
        setResults([]);
      }
    } finally {
      setIsResolving(false);
    }
  };

  const handleUseGPS = async () => {
    setIsResolving(true);
    try {
      const fix = await getAccurateCurrentLocation();
      await handleMapTap(fix.lat, fix.lng);
    } catch {
      alert('Unable to fetch GPS. Please turn on Location/GPS.');
    } finally {
      setIsResolving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950 flex flex-col overflow-hidden">
      {/* Header & Quick Search */}
      <div className="shrink-0 bg-slate-900 border-b border-slate-800 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h3 className="text-sm font-extrabold text-white truncate">{title}</h3>
          <button
            type="button"
            onClick={handleUseGPS}
            className="px-2.5 py-1.5 rounded-xl bg-indigo-600/25 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 text-xs font-bold flex items-center gap-1"
          >
            <LocateFixed className="w-3.5 h-3.5" /> GPS
          </button>
        </div>

        <form onSubmit={handleSearchSubmit} className="relative flex items-center gap-1.5">
          <div className="flex-1 flex items-center bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 gap-2">
            <Search className="w-4 h-4 text-indigo-400 shrink-0" />
            <input
              type="text"
              value={searchText}
              onChange={async (e) => {
                const v = e.target.value;
                setSearchText(v);
                if (v.trim().length >= 2) {
                  const found = await geocodeSearch(v, pin);
                  setResults(found);
                } else {
                  setResults([]);
                }
              }}
              placeholder="Search town or place to move pin..."
              className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
            />
          </div>
        </form>

        {results.length > 0 && (
          <div className="max-h-40 overflow-y-auto bg-slate-950 border border-slate-700 rounded-xl divide-y divide-slate-800">
            {results.map((r, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  const lat = parseFloat(r.lat);
                  const lng = parseFloat(r.lon);
                  setPin({ lat, lng });
                  setLabel(r.display_name);
                  setSearchText(r.display_name.split(',')[0]);
                  setResults([]);
                }}
                className="w-full text-left p-2.5 text-xs text-slate-200 hover:bg-slate-800 flex items-start gap-2"
              >
                <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                <span className="line-clamp-1">{r.display_name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Map */}
      <div className="flex-1 min-h-0 relative">
        <MapContainer
          center={[pin.lat, pin.lng]}
          zoom={initialLocation ? 14 : 7}
          className="w-full h-full z-10"
          zoomControl={false}
          attributionControl={false}
        >
          <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <PickerMapController center={pin} onPick={handleMapTap} />
          <Marker position={[pin.lat, pin.lng]} icon={pickerPinIcon} />
        </MapContainer>
      </div>

      {/* Bottom Selected Coordinates Card */}
      <div className="shrink-0 bg-slate-900 border-t border-slate-800 p-3.5 space-y-3">
        <div className="flex items-start gap-2.5">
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

        <button
          type="button"
          onClick={() => {
            const cleanLabel =
              label.startsWith('Tap ') ? `${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)}` : label;
            onConfirm({ name: cleanLabel, lat: pin.lat, lng: pin.lng });
          }}
          className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg"
        >
          <Check className="w-4 h-4" /> Confirm Pin Location
        </button>
      </div>
    </div>
  );
};

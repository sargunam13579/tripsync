import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Search,
  MapPin,
  Clock,
  Loader2,
  Car,
  Bike,
  Bus,
  Footprints
} from 'lucide-react';
import { Place } from '../types';

interface DirectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  travelMode: 'driving' | 'two_wheeler' | 'walking';
  onTravelModeChange: (mode: 'driving' | 'two_wheeler' | 'walking') => void;
  searchHistory: { name: string; address: string; lat: number; lng: number }[];
  places?: Place[];
  initialDestination?: string;
  onSelectPlace: (place: { name: string; lat: number; lng: number; address?: string }) => void;
}

export const DirectionModal: React.FC<DirectionModalProps> = ({
  isOpen,
  onClose,
  travelMode,
  onTravelModeChange,
  searchHistory,
  places = [],
  initialDestination = '',
  onSelectPlace
}) => {
  const [directionOriginInput, setDirectionOriginInput] = useState('Your location');
  const [directionDestinationInput, setDirectionDestinationInput] = useState(initialDestination);
  const [directionSearchLiveResults, setDirectionSearchLiveResults] = useState<any[]>([]);
  const [isDirectionSearching, setIsDirectionSearching] = useState(false);

  useEffect(() => {
    setDirectionDestinationInput(initialDestination);
  }, [initialDestination]);

  if (!isOpen) return null;

  // Unified Multi-Tier Geocode Search Algorithm
  const fetchGeocodeMultiTier = async (queryText: string) => {
    if (!queryText || !queryText.trim()) return [];

    let cleanedQuery = queryText.trim()
      .replace(/\bstaion\b/gi, 'station')
      .replace(/\brailwy\b/gi, 'railway')
      .replace(/\barport\b/gi, 'airport')
      .replace(/\bhotl\b/gi, 'hotel')
      .replace(/\bresturant\b/gi, 'restaurant');

    const tryFetch = async (q: string) => {
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=5`
        );
        const data = await response.json();
        return Array.isArray(data) ? data : [];
      } catch (err) {
        return [];
      }
    };

    // Tier 1: Cleaned query search
    let data = await tryFetch(cleanedQuery);

    // Tier 2: First two words if multi-word
    if (data.length === 0 && cleanedQuery.split(' ').length > 1) {
      const primaryWords = cleanedQuery.split(' ').slice(0, 2).join(' ');
      data = await tryFetch(primaryWords);
    }

    // Tier 3: Local places array search
    if (data.length === 0) {
      const localMatches = places.filter(p =>
        p.name.toLowerCase().includes(cleanedQuery.toLowerCase()) ||
        (p.address && p.address.toLowerCase().includes(cleanedQuery.toLowerCase()))
      );
      if (localMatches.length > 0) {
        data = localMatches.map(m => ({
          lat: m.lat,
          lon: m.lng,
          display_name: `${m.name}, ${m.address}`
        }));
      }
    }

    // Do not substitute an unrelated fallback location.
    // Returning no result is safer than routing the user to the wrong place.
    return data;
  };

  const handleDirectionDestinationChange = async (val: string) => {
    setDirectionDestinationInput(val);
    if (!val.trim()) {
      setDirectionSearchLiveResults([]);
      return;
    }
    setIsDirectionSearching(true);
    try {
      const data = await fetchGeocodeMultiTier(val);
      setDirectionSearchLiveResults(data);
    } catch (err) {
      setDirectionSearchLiveResults([]);
    } finally {
      setIsDirectionSearching(false);
    }
  };

  const handleSelectPlaceItem = (place: { name: string; lat: number; lng: number; address?: string }) => {
    onSelectPlace(place);
    onClose();
  };

  const handleDirectionSubmit = async (e?: React.FormEvent | React.KeyboardEvent) => {
    if (e) e.preventDefault();
    const query = directionDestinationInput.trim();
    if (!query) return;

    setIsDirectionSearching(true);

    try {
      // Always resolve the exact text currently in the destination box.
      // This avoids using stale/empty live results when Enter is pressed quickly.
      const data = await fetchGeocodeMultiTier(query);
      const top = data[0];

      if (!top) {
        setDirectionSearchLiveResults([]);
        return;
      }

      handleSelectPlaceItem({
        name: top.display_name || query,
        address: top.display_name || query,
        lat: parseFloat(top.lat),
        lng: parseFloat(top.lon)
      });
    } catch (err) {
      setDirectionSearchLiveResults([]);
    } finally {
      setIsDirectionSearching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-white text-slate-900 flex flex-col animate-in fade-in duration-200 overflow-hidden">
      {/* Top Inputs Section */}
      <div className="p-4 bg-white border-b border-slate-200 shadow-xs flex flex-col gap-3">
        {/* Top Bar with Back Arrow */}
        <div className="flex items-center gap-2">
          <button
            onClick={onClose}
            className="p-2 hover:bg-slate-100 rounded-full text-slate-700 transition-colors"
            title="Back to map"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>

          {/* Origin & Destination Inputs Box */}
          <form onSubmit={handleDirectionSubmit} className="flex-1 flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-2.5">
            {/* Left indicators column */}
            <div className="flex flex-col items-center justify-center py-1">
              <div className="w-3 h-3 rounded-full bg-blue-600 border-2 border-white shadow-xs shrink-0" />
              <div className="border-l-2 border-dotted border-slate-300 h-6 my-0.5 ml-[0.5px]" />
              <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
            </div>

            {/* Center Inputs column */}
            <div className="flex-1 flex flex-col gap-2">
              <input
                type="text"
                value={directionOriginInput}
                onChange={(e) => setDirectionOriginInput(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-medium text-blue-600 focus:outline-none focus:border-blue-500 shadow-xs"
                placeholder="Your location"
              />
              <input
                type="text"
                value={directionDestinationInput}
                onChange={(e) => handleDirectionDestinationChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleDirectionSubmit(e);
                  }
                }}
                autoFocus
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:border-cyan-600 shadow-xs"
                placeholder="Choose destination"
              />
            </div>

            {/* Right controls: Swap & Route button */}
            <div className="flex items-center gap-1 shrink-0 ml-1">
              <button
                type="button"
                onClick={() => {
                  const temp = directionOriginInput;
                  setDirectionOriginInput(directionDestinationInput || 'Your location');
                  setDirectionDestinationInput(temp === 'Your location' ? '' : temp);
                }}
                className="p-2 text-slate-600 hover:bg-slate-200 rounded-full transition-colors"
                title="Swap origin and destination"
              >
                <ArrowUpDown className="w-5 h-5" />
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
                title="Search and show direction route on map"
              >
                {isDirectionSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Search className="w-3.5 h-3.5" />
                    <span>Route</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Travel Mode Pills Row */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1 pl-12">
          {[
            { id: 'driving', label: 'Driving', icon: Car },
            { id: 'two_wheeler', label: '2-Wheeler', icon: Bike },
            { id: 'transit', label: 'Transit', icon: Bus },
            { id: 'walking', label: 'Walking', icon: Footprints }
          ].map(m => {
            const ModeIcon = m.icon;
            const isSelected = travelMode === (m.id === 'transit' ? 'driving' : m.id);
            return (
              <button
                key={m.id}
                onClick={() => onTravelModeChange((m.id === 'transit' ? 'driving' : m.id) as any)}
                className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 transition-all border ${isSelected
                  ? 'bg-cyan-100 text-cyan-900 border-cyan-300 shadow-xs'
                  : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                  }`}
              >
                <ModeIcon className="w-4 h-4" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* List Section: Live Search Results OR User Search History */}
      <div className="flex-1 overflow-y-auto p-4 bg-white space-y-1">
        {isDirectionSearching && (
          <div className="flex items-center justify-center p-6 text-slate-500 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-600" /> Searching places...
          </div>
        )}

        {/* Live Search Results */}
        {directionSearchLiveResults.length > 0 && (
          <div className="space-y-1">
            <span className="text-[11px] font-bold text-slate-400 px-2 uppercase tracking-wider">Search Results</span>
            {directionSearchLiveResults.map((item, idx) => (
              <button
                key={idx}
                onClick={() => handleSelectPlaceItem({
                  name: item.display_name,
                  address: item.display_name,
                  lat: parseFloat(item.lat),
                  lng: parseFloat(item.lon)
                })}
                className="w-full text-left p-3 hover:bg-slate-100 rounded-xl text-xs sm:text-sm text-slate-800 flex items-start gap-3 transition-colors border-b border-slate-100"
              >
                <div className="w-9 h-9 rounded-full bg-cyan-50 flex items-center justify-center text-cyan-600 shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <strong className="block font-semibold text-slate-900 line-clamp-1">{item.display_name.split(',')[0]}</strong>
                  <span className="text-xs text-slate-500 line-clamp-1 mt-0.5">{item.display_name}</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* User Search History List (Only actual user searches) */}
        {directionSearchLiveResults.length === 0 && !isDirectionSearching && (
          <>
            {searchHistory.length > 0 ? (
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-slate-400 px-2 uppercase tracking-wider">Recent Searches</span>
                {searchHistory.map((place, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSelectPlaceItem(place)}
                    className="w-full text-left p-3 hover:bg-slate-100 rounded-xl flex items-start gap-3.5 transition-colors border-b border-slate-100"
                  >
                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 shrink-0 mt-0.5">
                      <Clock className="w-4 h-4 text-slate-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm sm:text-base font-semibold text-slate-800 truncate">{place.name}</h4>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{place.address}</p>
                    </div>
                  </button>
                ))}
                {searchHistory.length > 3 && (
                  <button
                    type="button"
                    className="w-full py-3 text-center text-xs sm:text-sm font-bold text-teal-700 hover:text-teal-800 transition-colors mt-2"
                  >
                    More from recent history
                  </button>
                )}
              </div>
            ) : (
              <div className="p-8 text-center text-slate-400">
                <Clock className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                <p className="text-sm font-semibold text-slate-600">No recent search history</p>
                <p className="text-xs text-slate-400 mt-1">Search a location above to get directions and store it in your history</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  Car,
  Bike,
  Footprints,
  Search,
  Navigation,
  Layers,
  MapPin,
  Volume2,
  VolumeX,
  Check,
  ChevronRight,
  Loader2,
  X,
  LocateFixed,
  CornerUpRight,
  ArrowUp
} from 'lucide-react';
import { Place, TripMember, TripStop, MeetingPoint } from '../types';
import { DirectionModal } from './DirectionModal';
import { getAccurateCurrentLocation } from '../utils/gps';

// Custom Marker Icons setup
const createUserIcon = (name: string, avatar?: string) => {
  return L.divIcon({
    className: 'custom-user-marker',
    html: `
      <div style="position: relative; width: 42px; height: 42px; display: flex; align-items: center; justify-content: center;">
        <div style="position: absolute; width: 42px; height: 42px; background: rgba(99, 102, 241, 0.35); border-radius: 50%; animation: pulse 2s infinite;"></div>
        <img src="${avatar || 'https://api.dicebear.com/7.x/avataaars/svg?seed=' + name}" style="width: 34px; height: 34px; border-radius: 50%; border: 3px solid #6366f1; background: #0f172a; box-shadow: 0 4px 12px rgba(0,0,0,0.5); object-fit: cover;" />
      </div>
    `,
    iconSize: [42, 42],
    iconAnchor: [21, 21]
  });
};

const createPlaceIcon = (category: string) => {
  let color = '#6366f1';
  if (category === 'food') color = '#f59e0b';
  if (category === 'stay') color = '#8b5cf6';
  if (category === 'essential') color = '#ef4444';
  if (category === 'entertainment') color = '#10b981';

  return L.divIcon({
    className: 'custom-place-marker',
    html: `
      <div style="background: ${color}; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.4); color: white; font-weight: bold;">
        📍
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15]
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

interface MapViewProps {
  userLocation?: { lat: number; lng: number } | null;
  userSpeed?: number;
  batteryLevel?: number;
  destination?: { lat: number; lng: number; name: string };
  hasActiveTrip?: boolean;
  isKeyboardOpen?: boolean;
  groupMembers?: TripMember[];
  places?: Place[];
  stops?: TripStop[];
  meetingPointSuggestion?: MeetingPoint | null;
  onSelectPlaceToNavigate?: (place: { lat: number; lng: number; name: string }) => void;
  onUpdateUserLocation?: (loc: { lat: number; lng: number }) => void;
  onAddStop?: (place: Place) => void;
  onAcceptMeetingPoint?: (mp: MeetingPoint) => void;
}

// Controller component to re-center map ONLY on explicit trigger, new search, or first GPS fix
function MapRecenter({
  userLocation,
  searchedLocation,
  recenterTarget
}: {
  userLocation?: { lat: number; lng: number } | null;
  searchedLocation?: { lat: number; lng: number; name?: string } | null;
  recenterTarget?: { lat: number; lng: number; seq: number } | null;
}) {
  const map = useMap();
  const hasCenteredInitialRef = useRef(false);
  const lastSearchKeyRef = useRef<string>('');
  const lastSeqRef = useRef<number>(0);

  useEffect(() => {
    const container = map.getContainer();
    const syncSize = () => map.invalidateSize({ animate: false, pan: false });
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
      map.invalidateSize({ animate: false, pan: false });
      map.flyTo([recenterTarget.lat, recenterTarget.lng], Math.max(map.getZoom(), 16), { duration: 0.7 });
      return;
    }

    if (searchedLocation) {
      const key = `${searchedLocation.lat},${searchedLocation.lng},${searchedLocation.name}`;
      if (key !== lastSearchKeyRef.current) {
        lastSearchKeyRef.current = key;
        hasCenteredInitialRef.current = true;
        map.invalidateSize({ animate: false, pan: false });
        map.flyTo([searchedLocation.lat, searchedLocation.lng], 15, { duration: 0.7 });
      }
      return;
    }

    if (userLocation && !hasCenteredInitialRef.current) {
      hasCenteredInitialRef.current = true;
      map.invalidateSize({ animate: false, pan: false });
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
    map
  ]);

  return null;
}

// Controller component to auto-fit map bounds ONLY when destination/route target changes
function MapFitBounds({
  bounds,
  routeKey
}: {
  bounds: L.LatLngBoundsExpression | null;
  routeKey: string;
}) {
  const map = useMap();
  const lastFittedKeyRef = useRef<string>('');

  useEffect(() => {
    if (bounds && routeKey && routeKey !== lastFittedKeyRef.current) {
      lastFittedKeyRef.current = routeKey;
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 15 });
    }
    if (!routeKey) {
      lastFittedKeyRef.current = '';
    }
  }, [bounds, routeKey, map]);

  return null;
}

export const MapView: React.FC<MapViewProps> = ({
  userLocation,
  userSpeed = 0,
  batteryLevel = 100,
  destination,
  hasActiveTrip = false,
  isKeyboardOpen = false,
  groupMembers = [],
  places = [],
  stops = [],
  meetingPointSuggestion,
  onSelectPlaceToNavigate,
  onUpdateUserLocation,
  onAddStop,
  onAcceptMeetingPoint
}) => {
  const [travelMode, setTravelMode] = useState<'driving' | 'two_wheeler' | 'walking'>('driving');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [mapLayer, setMapLayer] = useState<'standard' | 'satellite'>('standard');
  const [isNavigating, setIsNavigating] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [showAlongRouteDrawer, setShowAlongRouteDrawer] = useState(false);

  // Real Geocoding Search States
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchedLocation, setSearchedLocation] = useState<{ lat: number; lng: number; name: string } | null>(null);

  // Current Location Geolocation State
  const [isLocating, setIsLocating] = useState(false);
  const [recenterTarget, setRecenterTarget] = useState<{ lat: number; lng: number; seq: number } | null>(null);

  // Direction Button Modal Overlay State (Google Maps Style)
  const [showDirectionModal, setShowDirectionModal] = useState(false);

  // User Searched History state (stored in localStorage, only actual user searches)
  const [searchHistory, setSearchHistory] = useState<{ name: string; address: string; lat: number; lng: number }[]>(() => {
    try {
      const saved = localStorage.getItem('tripsync_search_history');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  const addToSearchHistory = (place: { name: string; address?: string; lat: number; lng: number }) => {
    setSearchHistory(prev => {
      const cleanName = place.name.split(',')[0].trim();
      const filtered = prev.filter(item => item.name.toLowerCase() !== cleanName.toLowerCase());
      const updated = [
        {
          name: cleanName,
          address: place.address || place.name,
          lat: place.lat,
          lng: place.lng
        },
        ...filtered
      ].slice(0, 10);
      try {
        localStorage.setItem('tripsync_search_history', JSON.stringify(updated));
      } catch (e) { }
      return updated;
    });
  };

  // Separate Searched Location (top search bar pin) from Active Route Destination
  const [routeDestination, setRouteDestination] = useState<{ lat: number; lng: number; name: string } | null>(null);

  const activeDestination = destination || routeDestination;
  const activeDestinationName = activeDestination?.name;

  // Real OSRM Road Network Routing Algorithm State
  const [routePoints, setRoutePoints] = useState<[number, number][]>([]);
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeDurationMins, setRouteDurationMins] = useState<number | null>(null);
  const [routeInstructions, setRouteInstructions] = useState<string[]>([]);
  const [isLoadingRoute, setIsLoadingRoute] = useState<boolean>(false);
  const [routeBounds, setRouteBounds] = useState<L.LatLngBoundsExpression | null>(null);

  useEffect(() => {
    if (activeDestination && !userLocation) {
      getAccurateCurrentLocation()
        .then((fix) => onUpdateUserLocation?.({ lat: fix.lat, lng: fix.lng }))
        .catch(() => {});
    }
  }, [activeDestination?.lat, activeDestination?.lng, userLocation]);

  // Fetch real-world mode-specific road graph route using OSRM Contraction Hierarchies (A*/Dijkstra)
  useEffect(() => {
    if (!activeDestination || !userLocation) {
      setRoutePoints([]);
      setRouteDistanceKm(null);
      setRouteDurationMins(null);
      setRouteInstructions([]);
      setRouteBounds(null);
      setIsLoadingRoute(false);
      return;
    }

    let isMounted = true;
    setIsLoadingRoute(true);

    // Mode-specific routing profile:
    // Driving (Car) -> OSRM driving
    // 2-Wheeler (Bike) -> OSRM bike (secondary roads, small lanes, 2-wheeler shortcuts)
    // Walking (Walk) -> OSRM foot (pedestrian walkways, sidewalks, shortcuts)
    let osrmProfile = 'driving';
    if (travelMode === 'walking') osrmProfile = 'foot';
    else if (travelMode === 'two_wheeler') osrmProfile = 'bike';

    const startLat = userLocation.lat;
    const startLng = userLocation.lng;

    // Waypoints array: userLocation / start -> intermediate stops -> activeDestination
    const pointsList = [
      `${startLng},${startLat}`,
      ...stops.map(s => `${s.lng},${s.lat}`),
      `${activeDestination.lng},${activeDestination.lat}`
    ];
    const coordsPath = pointsList.join(';');

    const fetchOSRMRoute = async () => {
      // Public OSRM servers commonly expose only the driving profile.
      // Try the selected profile first, then retry with driving so we keep
      // a real road geometry instead of drawing an artificial straight line.
      const profilesToTry = Array.from(new Set([osrmProfile, 'driving']));

      try {
        for (const profile of profilesToTry) {
          const response = await fetch(
            `https://router.project-osrm.org/route/v1/${profile}/${coordsPath}?overview=full&geometries=geojson&steps=true`
          );
          const data = await response.json();

          if (isMounted && data && data.code === 'Ok' && data.routes && data.routes.length > 0) {
            const primary = data.routes[0];
            // OSRM coordinates format: [lng, lat] -> convert to Leaflet [lat, lng]
            const coords: [number, number][] = primary.geometry.coordinates.map(
              (pt: [number, number]) => [pt[1], pt[0]] as [number, number]
            );

            const distKm = parseFloat((primary.distance / 1000).toFixed(1));
            let durationMin = Math.round(primary.duration / 60);

            if (travelMode === 'two_wheeler') {
              durationMin = Math.round(durationMin * 0.95);
            }

            const steps: string[] = [];
            if (primary.legs) {
              primary.legs.forEach((leg: any) => {
                if (leg.steps) {
                  leg.steps.forEach((st: any) => {
                    if (st.name && st.name.trim().length > 0) {
                      steps.push(`Head on ${st.name}`);
                    }
                  });
                }
              });
            }

            setRoutePoints(coords);
            setRouteDistanceKm(distKm);
            setRouteDurationMins(durationMin);
            setRouteInstructions(steps.length > 0 ? steps : [`Navigate to ${activeDestination.name}`]);
            setRouteBounds(L.latLngBounds(coords));
            setIsLoadingRoute(false);
            return;
          }
        }
      } catch (err) {
        console.error('OSRM fetch error:', err);
      }

      // Never draw a fake straight/curved route when real routing fails.
      if (isMounted) {
        setRoutePoints([]);
        setRouteDistanceKm(null);
        setRouteDurationMins(null);
        setRouteInstructions([]);
        setRouteBounds(null);
        setIsLoadingRoute(false);
      }
    };

    fetchOSRMRoute();

    return () => {
      isMounted = false;
    };
  }, [userLocation?.lat, userLocation?.lng, activeDestination?.lat, activeDestination?.lng, travelMode, stops]);

  const getDynamicETA = (modeId: string) => {
    if (!routeDistanceKm) return '---';
    let speed = 45;
    if (modeId === 'driving') speed = 45;
    if (modeId === 'two_wheeler') speed = 50;
    if (modeId === 'walking') speed = 4.5;

    const mins = Math.round((routeDistanceKm / speed) * 60);
    if (mins < 60) return `${mins} min`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}h ${remMins}m`;
  };

  const travelModes = [
    { id: 'driving', label: 'Driving', icon: Car, eta: getDynamicETA('driving') },
    { id: 'two_wheeler', label: '2-Wheeler', icon: Bike, eta: getDynamicETA('two_wheeler') },
    { id: 'walking', label: 'Walking', icon: Footprints, eta: getDynamicETA('walking') }
  ];

  // Voice announcement helper
  const speakPrompt = (text: string) => {
    if (voiceEnabled && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  };

  // High speed navigation toggle handler (< 0.5 seconds instant response)
  const handleToggleNavigation = () => {
    if (!activeDestination) {
      alert('Please search a location or select a place first to start turn-by-turn navigation.');
      return;
    }

    const nextNavState = !isNavigating;
    setIsNavigating(nextNavState);

    if (nextNavState) {
      speakPrompt(`Starting high-speed turn by turn navigation to ${activeDestination.name.split(',')[0]}. Head straight for 200 meters.`);
    } else {
      speakPrompt('Navigation ended.');
    }
  };

  // Native Capacitor / Browser GPS Location (No IP city fallback, no fake pin)
  const handleFindMyLocation = async () => {
    setIsLocating(true);
    try {
      const fix = await getAccurateCurrentLocation();
      const loc = { lat: fix.lat, lng: fix.lng };
      onUpdateUserLocation?.(loc);
      setRecenterTarget({ lat: fix.lat, lng: fix.lng, seq: Date.now() });
    } catch (err: any) {
      alert(err?.message || 'Unable to retrieve GPS location. Please turn on Location/GPS and allow permission.');
    } finally {
      setIsLocating(false);
    }
  };

  // Smart Typo Correction & Multi-tier Fuzzy Geocode Location Search
  const handleLocationSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchedLocation(null);
      setRouteDestination(null);
      setSearchResults([]);
      setIsNavigating(false);
      return;
    }

    setIsSearching(true);
    setSearchResults([]);

    // Clean common typos automatically
    let cleanedQuery = searchQuery.trim()
      .replace(/\bstaion\b/gi, 'station')
      .replace(/\brailwy\b/gi, 'railway')
      .replace(/\barport\b/gi, 'airport')
      .replace(/\bhotl\b/gi, 'hotel')
      .replace(/\bresturant\b/gi, 'restaurant');

    const tryFetchGeocode = async (q: string) => {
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

    try {
      // Tier 1: Try cleaned query search
      let data = await tryFetchGeocode(cleanedQuery);

      // Tier 2: If no results, try first two words
      if (data.length === 0 && cleanedQuery.split(' ').length > 1) {
        const primaryWords = cleanedQuery.split(' ').slice(0, 2).join(' ');
        data = await tryFetchGeocode(primaryWords);
      }

      // Tier 3: Search in local places array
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

      if (data && data.length > 0) {
        setSearchResults(data);
        const top = data[0];
        const newLoc = {
          lat: parseFloat(top.lat),
          lng: parseFloat(top.lon),
          name: top.display_name
        };
        setSearchedLocation(newLoc);
        setRouteDestination(null);
        addToSearchHistory({ name: top.display_name, address: top.display_name, lat: newLoc.lat, lng: newLoc.lng });
        onSelectPlaceToNavigate?.(newLoc);
      }
    } catch (err) {
      console.error('Search error:', err);
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectSearchResult = (item: any) => {
    const loc = {
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      name: item.display_name
    };
    setSearchedLocation(loc);
    setRouteDestination(null);
    setSearchQuery(item.display_name);
    addToSearchHistory({ name: item.display_name, address: item.display_name, lat: loc.lat, lng: loc.lng });
    onSelectPlaceToNavigate?.(loc);
    setSearchResults([]);
  };

  const filteredPlaces = places.filter(p => {
    if (!selectedCategory) return false;
    if (selectedCategory && p.category !== selectedCategory) return false;
    return true;
  });

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-slate-950"
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}
    >
      {/* Turn-by-Turn Live Navigation HUD Banner (Shown when isNavigating is TRUE) */}
      {isNavigating && activeDestination && (
        <div className="absolute top-3 left-3 right-3 z-30 bg-indigo-950/95 backdrop-blur-md border border-indigo-500/80 rounded-2xl p-3 shadow-2xl text-white max-w-lg mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 border border-indigo-400 flex items-center justify-center text-white shrink-0 shadow-lg">
              <ArrowUp className="w-5 h-5 animate-bounce" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-extrabold uppercase text-indigo-300 tracking-wider block truncate">
                {routeInstructions[0] ? `IN 200m • ${routeInstructions[0].toUpperCase()}` : 'IN 200m • HEAD STRAIGHT'}
              </span>
              <h4 className="text-xs sm:text-sm font-black text-white truncate">{activeDestination.name}</h4>
              <p className="text-[10px] text-slate-300 truncate">Fastest Road Route • OSRM</p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <span className="text-sm font-black text-emerald-400 block">{routeDurationMins ? `${routeDurationMins} min` : '---'}</span>
            <span className="text-[11px] font-mono text-indigo-200">{routeDistanceKm ? `${routeDistanceKm} km` : '---'}</span>
          </div>
        </div>
      )}

      {/* Floating Location Search & Category Panel */}
      {!isNavigating && (
        <div className="absolute top-3 left-3 right-3 md:left-auto md:right-4 md:w-[420px] z-20 flex flex-col gap-2">
          {/* Search Bar Input */}
          <form onSubmit={handleLocationSearch} className="flex items-center gap-1.5 bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-2xl p-1.5 shadow-2xl">
            <Search className="w-4 h-4 text-indigo-400 ml-2 shrink-0" />
            <input
              type="text"
              enterKeyHint="search"
              placeholder="Search place (e.g. Madurai, ECR)..."
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (!val.trim()) {
                  setSearchedLocation(null);
                  setSearchResults([]);
                  setIsNavigating(false);
                }
              }}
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
              onClick={() => setMapLayer(mapLayer === 'standard' ? 'satellite' : 'standard')}
              className={`p-2 rounded-xl border text-xs font-semibold flex items-center transition-all shrink-0 ${mapLayer === 'satellite' ? 'bg-indigo-600 border-indigo-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              title="Toggle Satellite View"
            >
              <Layers className="w-4 h-4" />
            </button>
          </form>

          {/* Geocoding Search Dropdown Results */}
          {searchResults.length > 0 && (
            <div className="bg-slate-900/95 border border-slate-700 rounded-2xl p-2 shadow-2xl space-y-1 max-h-56 overflow-y-auto">
              <span className="text-[10px] font-bold text-slate-400 px-2 uppercase">Search Results ({searchResults.length})</span>
              {searchResults.map((res, idx) => (
                <button
                  key={idx}
                  onClick={() => handleSelectSearchResult(res)}
                  className="w-full text-left p-2 hover:bg-indigo-950/80 rounded-xl text-xs text-slate-200 border border-transparent hover:border-indigo-500/40 flex items-start gap-2 transition-all"
                >
                  <MapPin className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                  <span className="line-clamp-2">{res.display_name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Floating Travel Mode Selector (Positioned cleanly below search bar / HUD) */}
      {!isKeyboardOpen && (
        <div className={`absolute ${isNavigating ? 'top-24' : 'top-[64px] md:top-3'} left-3 z-20 bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-2xl p-1 shadow-2xl flex flex-col gap-1 transition-all`}>
          {travelModes.map(mode => {
            const Icon = mode.icon;
            const isSel = travelMode === mode.id;
            return (
              <button
                key={mode.id}
                onClick={() => setTravelMode(mode.id as any)}
                className={`p-2 rounded-xl flex items-center gap-2 text-xs font-semibold transition-all ${isSel ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/40' : 'text-slate-400 hover:bg-slate-800'
                  }`}
                title={`${mode.label} (${mode.eta})`}
              >
                <Icon className="w-4 h-4" />
                <span className="hidden md:inline">{mode.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating Google Maps Style Right Controls (Directions & Current Location Buttons) */}
      {!isKeyboardOpen && (
        <div className="absolute bottom-24 right-3 z-20 flex flex-col gap-2.5 items-center">
          {/* Find My Location Button */}
          <button
            onClick={handleFindMyLocation}
            disabled={isLocating}
            className="w-11 h-11 bg-slate-900/95 hover:bg-slate-800 text-indigo-400 hover:text-white border border-slate-700/80 rounded-full shadow-2xl flex items-center justify-center transition-all duration-200 active:scale-90 group"
            title="Find My Current Location"
          >
            {isLocating ? (
              <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
            ) : (
              <LocateFixed className="w-5 h-5 group-hover:scale-110 transition-transform" />
            )}
          </button>

          {/* Directions Button */}
          <button
            onClick={() => {
              if (searchedLocation) {
                setRouteDestination(searchedLocation);
              } else {
                setShowDirectionModal(true);
              }
            }}
            className="w-11 h-11 bg-[#00838f] hover:bg-[#0097a7] text-white rounded-full shadow-2xl flex items-center justify-center transition-all duration-200 active:scale-90 group border border-cyan-400/30"
            title="Get Directions"
          >
            <CornerUpRight className="w-5 h-5 group-hover:scale-110 transition-transform" />
          </button>
        </div>
      )}

      {/* Smart Optional Meeting Point Suggestion Card Overlay */}
      {hasActiveTrip && meetingPointSuggestion && (
        <div className="absolute bottom-24 left-3 right-16 sm:right-4 z-20 max-w-lg mx-auto bg-slate-900/95 backdrop-blur-md border-2 border-emerald-500/60 rounded-2xl p-3.5 shadow-2xl text-slate-100">
          <div className="flex items-start justify-between">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[11px] font-bold border border-emerald-500/40">
              Optional Meeting Point (+{meetingPointSuggestion.avgDetourMins}m avg detour)
            </span>
          </div>

          <h3 className="text-sm sm:text-base font-bold text-white mt-1.5 flex items-center gap-1.5">
            📍 {meetingPointSuggestion.name}
          </h3>
          <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">
            {meetingPointSuggestion.rationale.join(' • ')}
          </p>

          <div className="flex items-center gap-2 mt-2.5">
            <button
              onClick={() => onAcceptMeetingPoint?.(meetingPointSuggestion)}
              className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-xl text-xs shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-1"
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

      {/* Turn-by-Turn Navigation Control Card at Bottom */}
      {!isKeyboardOpen && (
        <div className="absolute bottom-3 left-3 right-3 z-20 max-w-xl mx-auto bg-slate-900/95 backdrop-blur-md border border-slate-800 rounded-2xl p-2.5 shadow-2xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            onClick={handleToggleNavigation}
            disabled={!activeDestinationName}
            className={`px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-lg shrink-0 ${isNavigating
              ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/30'
              : activeDestinationName
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/30'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
          >
            <Navigation className={`w-4 h-4 ${isNavigating ? 'animate-spin' : ''}`} />
            <span>{isNavigating ? 'Exit' : 'Start Nav'}</span>
          </button>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-white truncate flex items-center gap-1">
              {activeDestinationName || 'Search a place'}
              {isLoadingRoute && <Loader2 className="w-3 h-3 animate-spin text-indigo-400 inline shrink-0" />}
            </p>
            {routeDurationMins !== null && routeDistanceKm !== null ? (
              <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-blue-600/30 text-blue-300 text-[10px] font-bold border border-blue-400/40">
                {routeDurationMins < 60 ? `${routeDurationMins} min` : `${Math.floor(routeDurationMins / 60)}h ${routeDurationMins % 60}m`} • {routeDistanceKm} km
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 block truncate">Tap directions icon to plan route</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {hasActiveTrip && (
            <button
              onClick={() => setShowAlongRouteDrawer(!showAlongRouteDrawer)}
              className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-indigo-300 flex items-center gap-1"
            >
              <span className="hidden sm:inline">Places</span>
              <MapPin className="w-3.5 h-3.5 sm:hidden" />
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setVoiceEnabled(!voiceEnabled)}
            className={`p-2.5 rounded-xl border text-xs ${voiceEnabled ? 'bg-slate-800 text-emerald-400 border-slate-700' : 'bg-slate-800 text-slate-500 border-slate-800'
              }`}
            title="Voice Navigation Prompts"
          >
            {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
        </div>
      )}

      {/* Main Full-Height Interactive Leaflet Map Component */}
      <div className="absolute inset-0 z-0" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 0 }}>
        <MapContainer
          center={[searchedLocation ? searchedLocation.lat : (userLocation ? userLocation.lat : 20.5937), searchedLocation ? searchedLocation.lng : (userLocation ? userLocation.lng : 78.9629)]}
          zoom={searchedLocation ? 15 : userLocation ? 16 : 5}
          zoomControl={false}
          attributionControl={false}
          className="w-full h-full"
          style={{ height: '100%', width: '100%' }}
        >
          <MapRecenter
            userLocation={userLocation}
            searchedLocation={searchedLocation}
            recenterTarget={recenterTarget}
          />
          {routeBounds && (
            <MapFitBounds
              bounds={routeBounds}
              routeKey={activeDestination ? `${activeDestination.lat},${activeDestination.lng},${travelMode},${stops.length}` : ''}
            />
          )}

          {/* Base Map Tile Layer */}
          {mapLayer === 'standard' ? (
            <TileLayer
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            />
          ) : (
            <TileLayer
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              attribution="Tiles &copy; Esri"
            />
          )}

          {/* Dual-Layer Real Road Polyline (Google Maps Style) */}
          {routePoints.length > 1 && (
            <>
              {/* Outer Casing Line */}
              <Polyline
                positions={routePoints}
                color="#1d4ed8"
                weight={9}
                opacity={0.85}
                lineCap="round"
                lineJoin="round"
              />
              {/* Inner Core Vibrant Blue Polyline */}
              <Polyline
                positions={routePoints}
                color="#3b82f6"
                weight={6}
                opacity={0.95}
                lineCap="round"
                lineJoin="round"
              />
            </>
          )}

          {/* Searched Location Pin */}
          {searchedLocation && (
            <Marker
              position={[searchedLocation.lat, searchedLocation.lng]}
              icon={createSearchPinIcon()}
            >
              <Popup>
                <div className="p-1 text-slate-900 max-w-xs font-sans">
                  <strong className="text-sm text-rose-600 block">🎯 Searched Location</strong>
                  <p className="text-xs font-semibold text-slate-800 mt-1">{searchedLocation.name}</p>
                  <button
                    onClick={handleToggleNavigation}
                    className="mt-2 w-full bg-indigo-600 text-white font-bold py-1 px-2 rounded text-xs shadow"
                  >
                    {isNavigating ? 'Exit Navigation' : 'Start Turn-by-Turn Navigation'}
                  </button>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Current User Location Marker (ONLY rendered when user Location permission is granted) */}
          {userLocation && (
            <Marker
              position={[userLocation.lat, userLocation.lng]}
              icon={createUserIcon('You')}
            >
              <Popup>
                <div className="p-1 text-slate-900 font-sans space-y-0.5">
                  <strong className="text-sm">📍 Your Live Location</strong>
                  <p className="text-[11px] font-mono text-slate-700">
                    Lat: {userLocation.lat.toFixed(5)}, Lng: {userLocation.lng.toFixed(5)}
                  </p>
                  <p className="text-xs text-slate-600">
                    Speed: {userSpeed} km/h • Battery: {batteryLevel}%
                  </p>
                </div>
              </Popup>
            </Marker>
          )}

          {/* Live Group Members Markers (ONLY when active trip exists & member has GPS) */}
          {hasActiveTrip &&
            groupMembers
              .filter((m) => m.lat != null && m.lng != null)
              .map((m) => (
                <Marker key={m.id} position={[m.lat!, m.lng!]} icon={createUserIcon(m.name, m.avatar)}>
                  <Popup>
                    <div className="p-1 text-slate-900 font-sans space-y-0.5">
                      <strong className="text-sm flex items-center gap-1">
                        👤 {m.name}{' '}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 font-bold">
                          {m.role}
                        </span>
                      </strong>
                      <p className="text-[11px] font-mono text-slate-700">
                        Lat: {m.lat!.toFixed(5)}, Lng: {m.lng!.toFixed(5)}
                      </p>
                      <p className="text-xs text-slate-600">
                        Speed: {m.speed ?? 0} km/h • Battery: {m.battery_level ?? 95}% •{' '}
                        {m.is_online ? '🟢 Online' : '🔴 Offline'}
                      </p>
                    </div>
                  </Popup>
                </Marker>
              ))}

          {/* Recommended Meeting Point Marker (ONLY when active trip exists) */}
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

          {/* Places Markers */}
          {filteredPlaces.map(p => (
            <Marker
              key={p.id}
              position={[p.lat, p.lng]}
              icon={createPlaceIcon(p.category)}
            >
              <Popup>
                <div className="p-2 text-slate-900 max-w-xs font-sans">
                  <h4 className="font-bold text-sm text-slate-900">{p.name}</h4>
                  <p className="text-xs text-slate-600 mb-2">{p.address}</p>
                  <button
                    onClick={() => {
                      setSearchedLocation({ lat: p.lat, lng: p.lng, name: p.name });
                      setRouteDestination({ lat: p.lat, lng: p.lng, name: p.name });
                      handleToggleNavigation();
                    }}
                    className="w-full bg-indigo-600 text-white font-bold py-1 px-2 rounded text-xs"
                  >
                    Start Navigation Here
                  </button>
                  {hasActiveTrip && onAddStop && (
                    <button
                      onClick={() => onAddStop(p)}
                      className="mt-1.5 w-full bg-emerald-600 text-white font-bold py-1 px-2 rounded text-xs"
                    >
                      + Add to Trip Stops
                    </button>
                  )}
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>

      {/* Places Along Route Slide-Over Drawer */}
      {hasActiveTrip && showAlongRouteDrawer && (
        <div className="absolute top-20 bottom-24 right-4 z-30 w-80 max-w-[90vw] bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-4 shadow-2xl flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h3 className="text-sm font-bold text-white">Places Along Route ({places.length})</h3>
            <button
              onClick={() => setShowAlongRouteDrawer(false)}
              className="p-1 text-slate-400 hover:text-white rounded-lg"
            >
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

      {/* Direction Search Modal Component */}
      <DirectionModal
        isOpen={showDirectionModal}
        onClose={() => setShowDirectionModal(false)}
        travelMode={travelMode}
        onTravelModeChange={setTravelMode}
        searchHistory={searchHistory}
        places={places}
        initialDestination={searchQuery || (searchedLocation ? searchedLocation.name : '')}
        onSelectPlace={async (place) => {
          let lat = place.lat;
          let lng = place.lng;
          let name = place.name;

          if (lat === 0 && lng === 0) {
            try {
              const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(name)}&limit=5`);
              const data = await res.json();
              if (Array.isArray(data) && data.length > 0) {
                lat = parseFloat(data[0].lat);
                lng = parseFloat(data[0].lon);
                name = data[0].display_name || name;
              }
            } catch (err) { }
          }

          const loc = { lat, lng, name };
          setSearchedLocation(loc);
          setRouteDestination(loc);
          setSearchQuery(name);
          addToSearchHistory({ name: name, address: place.address || name, lat: loc.lat, lng: loc.lng });
          onSelectPlaceToNavigate?.(loc);
        }}
      />
    </div>
  );
};

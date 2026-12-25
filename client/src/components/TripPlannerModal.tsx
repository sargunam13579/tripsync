import React, { useMemo, useRef, useState } from 'react';
import {
  Backpack,
  CalendarDays,
  Check,
  Clock,
  Loader2,
  MapPin,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { TripItineraryItem, TripMember, TripPackingItem } from '../types';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import { useBackHandler } from '../utils/backNavigation';

interface TripPlannerModalProps {
  isOpen: boolean;
  tripTitle: string;
  members: TripMember[];
  itinerary: TripItineraryItem[];
  packing: TripPackingItem[];
  userLocation?: { lat: number; lng: number } | null;
  onAddItinerary: (data: {
    dayNumber: number;
    timeSlot: string;
    title: string;
    notes: string;
    locationName: string;
    lat: number | null;
    lng: number | null;
  }) => Promise<void>;
  onToggleItinerary: (itemId: string) => Promise<void>;
  onDeleteItinerary: (itemId: string) => Promise<void>;
  onAddPacking: (data: { itemName: string; category: string; assignedTo: string }) => Promise<void>;
  onTogglePacking: (itemId: string) => Promise<void>;
  onDeletePacking: (itemId: string) => Promise<void>;
  onLocatePoint?: (lat: number, lng: number, label?: string) => void;
  onClose: () => void;
}

const STARTER_PACK_ITEMS = [
  { name: 'Tent', cat: 'Gear' },
  { name: 'Powerbank', cat: 'Electronics' },
  { name: 'Medicines', cat: 'Essentials' },
  { name: 'Raincoat', cat: 'Clothes' },
  { name: 'Torch', cat: 'Gear' },
  { name: 'ID & Cash', cat: 'Essentials' },
  { name: 'Chargers', cat: 'Electronics' },
  { name: 'Water Bottles', cat: 'Essentials' }
];

export const TripPlannerModal: React.FC<TripPlannerModalProps> = ({
  isOpen,
  tripTitle,
  members,
  itinerary,
  packing,
  userLocation,
  onAddItinerary,
  onToggleItinerary,
  onDeleteItinerary,
  onAddPacking,
  onTogglePacking,
  onDeletePacking,
  onLocatePoint,
  onClose
}) => {
  const [tab, setTab] = useState<'itinerary' | 'packing'>('itinerary');
  const [activeDay, setActiveDay] = useState(1);
  const [extraDays, setExtraDays] = useState(1);

  const [itinForm, setItinForm] = useState({
    timeSlot: '09:00 AM',
    title: '',
    notes: '',
    locationName: '',
    lat: null as number | null,
    lng: null as number | null
  });
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<GeocodeCandidate[]>([]);
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [packForm, setPackForm] = useState({
    itemName: '',
    category: 'Essentials',
    assignedTo: ''
  });
  const [busy, setBusy] = useState(false);

  useBackHandler(isOpen, onClose, 89);

  const maxDayFromItems = useMemo(() => {
    let m = 1;
    itinerary.forEach((it) => {
      if (it.day_number > m) m = it.day_number;
    });
    return Math.max(m, extraDays, 2);
  }, [itinerary, extraDays]);

  const dayList = useMemo(() => {
    const arr: number[] = [];
    for (let d = 1; d <= maxDayFromItems; d++) arr.push(d);
    return arr;
  }, [maxDayFromItems]);

  const dayItems = useMemo(
    () => itinerary.filter((it) => (it.day_number || 1) === activeDay),
    [itinerary, activeDay]
  );

  const packedCount = useMemo(() => packing.filter((p) => Boolean(p.is_checked)).length, [packing]);

  if (!isOpen) return null;

  const handlePlaceSearch = (val: string) => {
    setPlaceQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!val.trim()) {
      setPlaceResults([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setIsSearchingPlace(true);
      try {
        const hits = await geocodeSearch(val, userLocation);
        setPlaceResults(hits.slice(0, 5));
      } finally {
        setIsSearchingPlace(false);
      }
    }, 320);
  };

  const handleSubmitItinerary = async () => {
    if (!itinForm.title.trim() || busy) return;
    setBusy(true);
    try {
      await onAddItinerary({
        dayNumber: activeDay,
        timeSlot: itinForm.timeSlot.trim(),
        title: itinForm.title.trim(),
        notes: itinForm.notes.trim(),
        locationName: itinForm.locationName.trim(),
        lat: itinForm.lat,
        lng: itinForm.lng
      });
      setItinForm({ timeSlot: '11:00 AM', title: '', notes: '', locationName: '', lat: null, lng: null });
      setPlaceQuery('');
      setPlaceResults([]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitPacking = async (itemName?: string, category?: string) => {
    const nameToSave = (itemName ?? packForm.itemName).trim();
    if (!nameToSave || busy) return;
    setBusy(true);
    try {
      await onAddPacking({
        itemName: nameToSave,
        category: category ?? packForm.category,
        assignedTo: packForm.assignedTo
      });
      if (!itemName) {
        setPackForm({ ...packForm, itemName: '' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 flex items-center justify-center shrink-0">
              {tab === 'itinerary' ? <CalendarDays className="w-4 h-4" /> : <Backpack className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">{tripTitle}</h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Multi-Day Itinerary &amp; Shared Packing Checklist
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close Trip Planner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-4 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 bg-slate-800/80 p-1 rounded-2xl border border-slate-700/70">
            <button
              type="button"
              onClick={() => setTab('itinerary')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'itinerary' ? 'bg-indigo-600 text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Itinerary ({itinerary.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('packing')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'packing' ? 'bg-emerald-600 text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Backpack className="w-3.5 h-3.5" />
              <span>Packing ({packedCount}/{packing.length})</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          {tab === 'itinerary' ? (
            <>
              {/* Day Selector Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {dayList.map((d) => {
                  const count = itinerary.filter((it) => (it.day_number || 1) === d).length;
                  const active = activeDay === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setActiveDay(d)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border whitespace-nowrap transition-all shrink-0 ${
                        active
                          ? 'bg-indigo-600 border-indigo-400 text-white shadow'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Day {d} {count > 0 ? `(${count})` : ''}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    const nextD = maxDayFromItems + 1;
                    setExtraDays(nextD);
                    setActiveDay(nextD);
                  }}
                  className="px-3 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-dashed border-slate-600 text-cyan-300 text-xs font-bold whitespace-nowrap flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Day</span>
                </button>
              </div>

              {/* Add Day Activity Form */}
              <div className="bg-slate-800/70 border border-slate-700/80 rounded-2xl p-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="09:00 AM"
                    value={itinForm.timeSlot}
                    onChange={(e) => setItinForm({ ...itinForm, timeSlot: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white"
                  />
                  <input
                    type="text"
                    placeholder={`Day ${activeDay} activity (e.g. Doddabetta Peak)`}
                    value={itinForm.title}
                    onChange={(e) => setItinForm({ ...itinForm, title: e.target.value })}
                    className="col-span-2 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white"
                  />
                </div>

                <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5">
                  <Search className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <input
                    type="text"
                    value={placeQuery}
                    onChange={(e) => handlePlaceSearch(e.target.value)}
                    placeholder="Search place"
                    className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
                  />
                  {isSearchingPlace && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />}
                </div>

                {placeResults.length > 0 && (
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {placeResults.map((r, i) => {
                      const short = r.display_name.split(',')[0].trim() || r.display_name;
                      return (
                        <button
                          key={`${r.lat}-${r.lon}-${i}`}
                          type="button"
                          onClick={() => {
                            setItinForm((f) => ({
                              ...f,
                              title: f.title || short,
                              locationName: short,
                              lat: parseFloat(r.lat),
                              lng: parseFloat(r.lon)
                            }));
                            setPlaceQuery(short);
                            setPlaceResults([]);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/70 text-[11px] flex items-center gap-1.5 text-slate-200"
                        >
                          <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                          <span className="truncate">{r.display_name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Notes (optional)"
                    value={itinForm.notes}
                    onChange={(e) => setItinForm({ ...itinForm, notes: e.target.value })}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={!itinForm.title.trim() || busy}
                    onClick={handleSubmitItinerary}
                    className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center gap-1 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Day {activeDay}
                  </button>
                </div>
              </div>

              {/* Day Items List */}
              {dayItems.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6 bg-slate-800/40 rounded-2xl">
                  No plans for Day {activeDay} yet. Add sunrise points, meals, hotel check-in, or sightseeing!
                </p>
              ) : (
                <div className="space-y-2">
                  {dayItems.map((item) => {
                    const done = Boolean(item.is_done);
                    return (
                      <div
                        key={item.id}
                        className={`p-3 rounded-2xl border flex items-start justify-between gap-2.5 transition-all ${
                          done
                            ? 'bg-emerald-950/30 border-emerald-500/35 opacity-75'
                            : 'bg-slate-800/80 border-slate-700/80'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onToggleItinerary(item.id)}
                          className={`mt-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                            done
                              ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                              : 'border-slate-500 hover:border-indigo-400'
                          }`}
                          aria-label="Toggle itinerary item"
                        >
                          {done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            {item.time_slot && (
                              <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px] font-bold flex items-center gap-1">
                                <Clock className="w-2.5 h-2.5" />
                                {item.time_slot}
                              </span>
                            )}
                            <h5 className={`text-xs font-extrabold ${done ? 'line-through text-slate-400' : 'text-white'}`}>
                              {item.title}
                            </h5>
                          </div>
                          {item.location_name && (
                            <p className="text-[11px] text-cyan-300 mt-0.5 truncate">{item.location_name}</p>
                          )}
                          {item.notes && <p className="text-[11px] text-slate-400 mt-0.5">{item.notes}</p>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.lat != null && item.lng != null && onLocatePoint && (
                            <button
                              type="button"
                              onClick={() => {
                                onLocatePoint(item.lat!, item.lng!, item.location_name || item.title);
                                onClose();
                              }}
                              className="w-7 h-7 rounded-full bg-cyan-500/15 text-cyan-300 flex items-center justify-center"
                              title="Show on Map"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteItinerary(item.id)}
                            className="w-7 h-7 rounded-full text-slate-400 hover:text-rose-400 flex items-center justify-center"
                            aria-label="Delete item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              {/* Shared Packing Progress */}
              {packing.length > 0 && (
                <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-200">Group Packing Progress</span>
                    <span className="text-emerald-400">
                      {packedCount} / {packing.length} Packed
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300"
                      style={{ width: `${Math.round((packedCount / Math.max(1, packing.length)) * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Quick 1-Tap Packing Presets */}
              <div className="space-y-1.5">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Add Trip Essentials
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {STARTER_PACK_ITEMS.map((st) => {
                    const exists = packing.some(
                      (p) => p.item_name.toLowerCase() === st.name.toLowerCase()
                    );
                    return (
                      <button
                        key={st.name}
                        type="button"
                        disabled={exists || busy}
                        onClick={() => handleSubmitPacking(st.name, st.cat)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all ${
                          exists
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 opacity-60'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                        }`}
                      >
                        {exists ? '✓ ' : '+ '}
                        {st.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Packing Item Form */}
              <div className="bg-slate-800/70 border border-slate-700/80 rounded-2xl p-3 space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Add item (e.g. Camping Stove)"
                    value={packForm.itemName}
                    onChange={(e) => setPackForm({ ...packForm, itemName: e.target.value })}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={!packForm.itemName.trim() || busy}
                    onClick={() => handleSubmitPacking()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={packForm.category}
                    onChange={(e) => setPackForm({ ...packForm, category: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="Essentials">Essentials</option>
                    <option value="Gear">Gear / Camp</option>
                    <option value="Electronics">Electronics</option>
                    <option value="Clothes">Clothes</option>
                    <option value="Documents">Docs &amp; Cash</option>
                  </select>
                  <select
                    value={packForm.assignedTo}
                    onChange={(e) => setPackForm({ ...packForm, assignedTo: e.target.value })}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="">Assign: Anyone</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.name}>
                        Bring: {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Checklist Items */}
              {packing.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6 bg-slate-800/40 rounded-2xl">
                  Shared packing list is empty. Tap presets above or add items for your group!
                </p>
              ) : (
                <div className="space-y-1.5">
                  {packing.map((p) => {
                    const checked = Boolean(p.is_checked);
                    return (
                      <div
                        key={p.id}
                        className={`px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                          checked
                            ? 'bg-emerald-950/30 border-emerald-500/35 opacity-75'
                            : 'bg-slate-800/80 border-slate-700/80'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onTogglePacking(p.id)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                : 'border-slate-500'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </span>
                          <div className="min-w-0">
                            <span className={`text-xs font-bold block truncate ${checked ? 'line-through text-slate-400' : 'text-white'}`}>
                              {p.item_name}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {p.category || 'Essentials'}
                              {p.assigned_to ? ` · Assigned: ${p.assigned_to}` : ''}
                            </span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePacking(p.id)}
                          className="w-7 h-7 rounded-full text-slate-400 hover:text-rose-400 flex items-center justify-center shrink-0"
                          aria-label="Remove packing item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

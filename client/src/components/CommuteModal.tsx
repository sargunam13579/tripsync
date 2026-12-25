import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  GraduationCap,
  Home,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { CommutePlace, CommuteSlotKey } from '../types';
import { CommuteMap } from '../utils/commuteStore';
import { geocodeSearch, GeocodeCandidate } from '../utils/geocode';
import { useBackHandler } from '../utils/backNavigation';

interface CommuteModalProps {
  isOpen: boolean;
  commutePlaces: CommuteMap;
  userLocation?: { lat: number; lng: number } | null;
  onSaveSlot: (place: CommutePlace) => void;
  onClearSlot: (slot: CommuteSlotKey) => void;
  onNavigateSlot: (place: CommutePlace) => void;
  onClose: () => void;
}

const SLOTS: {
  key: CommuteSlotKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}[] = [
  { key: 'home', label: 'Home', icon: Home, accent: 'bg-sky-500/20 text-sky-300 border-sky-400/40' },
  { key: 'work', label: 'Work', icon: Briefcase, accent: 'bg-indigo-500/20 text-indigo-300 border-indigo-400/40' },
  { key: 'college', label: 'College', icon: GraduationCap, accent: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' }
];

export const CommuteModal: React.FC<CommuteModalProps> = ({
  isOpen,
  commutePlaces,
  userLocation,
  onSaveSlot,
  onClearSlot,
  onNavigateSlot,
  onClose
}) => {
  const [editingSlot, setEditingSlot] = useState<CommuteSlotKey | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useBackHandler(Boolean(editingSlot), () => setEditingSlot(null), 90);
  useBackHandler(isOpen && !editingSlot, onClose, 88);

  useEffect(() => {
    if (!editingSlot) {
      setQuery('');
      setResults([]);
    }
  }, [editingSlot]);

  if (!isOpen) return null;

  const handleQueryChange = (val: string) => {
    setQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!val.trim()) {
      setResults([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      setIsSearching(true);
      try {
        const hits = await geocodeSearch(val, userLocation);
        setResults(hits.slice(0, 6));
      } finally {
        setIsSearching(false);
      }
    }, 320);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-sky-500/20 text-sky-300 border border-sky-400/40 flex items-center justify-center shrink-0">
              <Home className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">Daily Commute Shortcuts</h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                1-tap shortest ETA &amp; live traffic to Home / Work / College
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close Daily Commute"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3">
          {SLOTS.map((slotMeta) => {
            const Icon = slotMeta.icon;
            const saved = commutePlaces[slotMeta.key];
            const isEditing = editingSlot === slotMeta.key;

            return (
              <div
                key={slotMeta.key}
                className="bg-slate-800/75 border border-slate-700/80 rounded-2xl p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${slotMeta.accent}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold text-white">{slotMeta.label}</h4>
                      <p className="text-[11px] text-slate-400 truncate">
                        {saved ? saved.name : 'Not set yet'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {saved && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onNavigateSlot(saved);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-extrabold"
                        >
                          Go
                        </button>
                        <button
                          type="button"
                          onClick={() => onClearSlot(slotMeta.key)}
                          className="w-8 h-8 rounded-full bg-rose-500/15 text-rose-300 flex items-center justify-center"
                          title={`Clear ${slotMeta.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingSlot(isEditing ? null : slotMeta.key)}
                      className="px-3 py-1.5 rounded-full bg-slate-900 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[11px] font-bold"
                    >
                      {isEditing ? 'Close' : saved ? 'Change' : 'Set'}
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="pt-1 space-y-2 border-t border-slate-700/70">
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2">
                      <Search className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <input
                        type="text"
                        value={query}
                        onChange={(e) => handleQueryChange(e.target.value)}
                        placeholder="Search place"
                        className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
                      />
                      {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0" />}
                    </div>

                    {userLocation && (
                      <button
                        type="button"
                        onClick={() => {
                          onSaveSlot({
                            slot: slotMeta.key,
                            label: slotMeta.label,
                            name: `${slotMeta.label} (${userLocation.lat.toFixed(4)}, ${userLocation.lng.toFixed(4)})`,
                            lat: userLocation.lat,
                            lng: userLocation.lng
                          });
                          setEditingSlot(null);
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-200 text-xs font-bold flex items-center justify-center gap-1.5"
                      >
                        <LocateFixed className="w-3.5 h-3.5" />
                        <span>Use Current GPS Location as {slotMeta.label}</span>
                      </button>
                    )}

                    {results.length > 0 && (
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {results.map((r, idx) => {
                          const short = r.display_name.split(',')[0].trim() || r.display_name;
                          return (
                            <button
                              key={`${r.lat}-${r.lon}-${idx}`}
                              type="button"
                              onClick={() => {
                                onSaveSlot({
                                  slot: slotMeta.key,
                                  label: slotMeta.label,
                                  name: short,
                                  lat: parseFloat(r.lat),
                                  lng: parseFloat(r.lon)
                                });
                                setEditingSlot(null);
                              }}
                              className="w-full text-left p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/70 flex items-start gap-2 text-xs"
                            >
                              <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="font-bold text-white block truncate">{short}</span>
                                <span className="text-[10px] text-slate-400 block truncate">{r.display_name}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Award,
  Car,
  Clock,
  Compass,
  Gauge,
  Globe2,
  Leaf,
  MapPin,
  Route,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { RideLogRecord, TripHistoryItem } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import { formatDuration } from '../utils/geo';
import { computeTravelPassportSummary } from '../utils/rideAnalyticsStore';

interface TravelPassportModalProps {
  isOpen: boolean;
  userName: string;
  rideLogs: RideLogRecord[];
  tripHistory: TripHistoryItem[];
  onDeleteRideLog?: (logId: string) => void;
  onClose: () => void;
}

function getExplorerTier(totalKm: number): { label: string; colorClass: string } {
  if (totalKm >= 1000) return { label: 'Master Nomad', colorClass: 'bg-amber-500/20 text-amber-300 border-amber-400/40' };
  if (totalKm >= 300) return { label: 'Highway Voyager', colorClass: 'bg-purple-500/20 text-purple-300 border-purple-400/40' };
  if (totalKm >= 50) return { label: 'City Explorer', colorClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40' };
  return { label: 'Road Starter', colorClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
}

export const TravelPassportModal: React.FC<TravelPassportModalProps> = ({
  isOpen,
  userName,
  rideLogs,
  tripHistory,
  onDeleteRideLog,
  onClose
}) => {
  const [timeframe, setTimeframe] = useState<'month' | 'all'>('month');

  useBackHandler(isOpen, onClose, 88);

  const summary = useMemo(
    () => computeTravelPassportSummary(rideLogs, tripHistory, timeframe),
    [rideLogs, tripHistory, timeframe]
  );

  const allTimeSummary = useMemo(
    () => computeTravelPassportSummary(rideLogs, tripHistory, 'all'),
    [rideLogs, tripHistory]
  );

  if (!isOpen) return null;

  const tier = getExplorerTier(allTimeSummary.totalKm);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/92 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-xl bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 flex items-center justify-center shrink-0">
              <Globe2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-white truncate">{userName}&apos;s Travel Passport</h3>
                <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border ${tier.colorClass}`}>
                  {tier.label}
                </span>
              </div>
              <p className="text-[10.5px] text-slate-400 truncate">
                Solo Navigation + Group Trips + Daily Commute Analytics
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close Travel Passport"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="px-4 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 bg-slate-800/80 p-1 rounded-2xl border border-slate-700/70">
            <button
              type="button"
              onClick={() => setTimeframe('month')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold transition-all ${
                timeframe === 'month' ? 'bg-indigo-600 text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => setTimeframe('all')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold transition-all ${
                timeframe === 'all' ? 'bg-indigo-600 text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              All Time
            </button>
          </div>
        </div>

        {/* Scrollable Dashboard */}
        <div className="p-4 overflow-y-auto space-y-4">
          {/* 4 Main KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-slate-800/75 border border-slate-700/80 rounded-2xl p-3">
              <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <Route className="w-3 h-3 text-indigo-400" /> Total KM
              </span>
              <span className="text-lg font-black text-white mt-1 block">{summary.totalKm} km</span>
              <span className="text-[10px] text-slate-400">{summary.totalTripsAndRides} rides</span>
            </div>

            <div className="bg-slate-800/75 border border-slate-700/80 rounded-2xl p-3">
              <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <Gauge className="w-3 h-3 text-cyan-400" /> Avg Speed
              </span>
              <span className="text-lg font-black text-cyan-300 mt-1 block">{summary.avgSpeedKmh} km/h</span>
              <span className="text-[10px] text-slate-400">
                {summary.maxSpeedKmh > 0 ? `Max ${summary.maxSpeedKmh} km/h` : formatDuration(summary.totalDurationMins)}
              </span>
            </div>

            <div className="bg-slate-800/75 border border-slate-700/80 rounded-2xl p-3">
              <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                <Award className="w-3 h-3 text-amber-400" /> Cities/Spots
              </span>
              <span className="text-lg font-black text-amber-300 mt-1 block">{summary.uniqueCitiesCount}</span>
              <span className="text-[10px] text-slate-400">Passport stamps</span>
            </div>

            <div className="bg-emerald-950/35 border border-emerald-500/35 rounded-2xl p-3">
              <span className="text-[10px] font-bold text-emerald-300 uppercase flex items-center gap-1">
                <Leaf className="w-3 h-3 text-emerald-400" /> CO₂ Saved
              </span>
              <span className="text-lg font-black text-emerald-400 mt-1 block">{summary.carbonSavedKg} kg</span>
              <span className="text-[10px] text-emerald-200/70">Eco &amp; carpool est.</span>
            </div>
          </div>

          {/* Mode Breakdown Pills */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-slate-800/60 border border-slate-700/70 rounded-xl p-2.5 flex items-center gap-2">
              <Compass className="w-4 h-4 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 block">Solo Nav</span>
                <span className="text-xs font-black text-white">{summary.soloKm} km</span>
              </div>
            </div>
            <div className="bg-slate-800/60 border border-slate-700/70 rounded-xl p-2.5 flex items-center gap-2">
              <Users className="w-4 h-4 text-purple-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 block">Group Trips</span>
                <span className="text-xs font-black text-white">{summary.groupKm} km</span>
              </div>
            </div>
            <div className="bg-slate-800/60 border border-slate-700/70 rounded-xl p-2.5 flex items-center gap-2">
              <Car className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <span className="text-[10px] text-slate-400 block">Commute</span>
                <span className="text-xs font-black text-white">{summary.commuteKm} km</span>
              </div>
            </div>
          </div>

          {/* Passport Stamps: Top Places Visited */}
          <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-3.5 space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-amber-400" />
              <span>Top Places Visited</span>
            </h4>
            {summary.topPlaces.length === 0 ? (
              <p className="text-xs text-slate-400">
                Complete a Solo Navigation, Commute, or Group Trip to collect city stamps in your Passport!
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {summary.topPlaces.map((p) => (
                  <span
                    key={p.city}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 border border-indigo-500/35 text-xs font-bold text-slate-100"
                  >
                    <span className="text-cyan-300">{p.city}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                      {p.visits}x · {p.km} km
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Recent Rides & Trips History */}
          <div className="space-y-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-300 flex items-center justify-between">
              <span>Ride &amp; Trip Logbook</span>
              <span className="text-[11px] font-normal text-slate-400">{summary.entries.length} entries</span>
            </h4>
            {summary.entries.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-5 bg-slate-800/40 rounded-2xl">
                No journeys recorded yet in this period.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {summary.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="bg-slate-800/75 border border-slate-700/75 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase ${
                            entry.kind === 'group'
                              ? 'bg-purple-500/20 text-purple-300'
                              : entry.kind === 'commute'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {entry.kind}
                        </span>
                        <h5 className="font-bold text-white truncate">{entry.title}</h5>
                      </div>
                      <div className="text-[10.5px] text-slate-400 flex items-center gap-2 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(entry.timestamp).toLocaleDateString()}
                        </span>
                        <span>· {formatDuration(entry.durationMins)}</span>
                        {entry.avgSpeedKmh > 0 && <span>· {entry.avgSpeedKmh} km/h avg</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-black text-cyan-300">{entry.distanceKm} km</span>
                      {entry.source === 'ride' && onDeleteRideLog && (
                        <button
                          type="button"
                          onClick={() => onDeleteRideLog(entry.id)}
                          className="text-slate-400 hover:text-rose-400 p-1"
                          aria-label="Delete ride log"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

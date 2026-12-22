import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Loader2, X } from 'lucide-react';
import { Trip } from '../types';
import { api } from '../services/api';
import { formatDuration } from '../utils/geo';

interface TripAnalyticsModalProps {
  activeTrip: Trip | null;
  onClose: () => void;
}

export const TripAnalyticsModal: React.FC<TripAnalyticsModalProps> = ({ activeTrip, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [analytics, setAnalytics] = useState<any>(null);

  useEffect(() => {
    if (!activeTrip?.id) return;
    setLoading(true);
    api
      .get(`/analytics/${activeTrip.id}`)
      .then((res) => {
        if (res.data?.analytics) setAnalytics(res.data.analytics);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [activeTrip?.id]);

  const data = analytics || {
    tripName: activeTrip?.name || 'Active Trip',
    destination: activeTrip?.destination || 'Destination',
    totalDistanceKm: 0,
    totalTimeMins: 0,
    stopsCount: 0,
    membersCount: 1,
    estimatedFuelLiters: 0,
    estimatedFuelCost: 0,
    totalExpenses: 0,
    perMemberExpense: 0,
    stopsVisited: []
  };

  return (
    <div className="min-h-full w-full bg-slate-950 p-4 pb-24 max-w-2xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300 shrink-0 shadow-md shadow-indigo-950/40">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold text-white truncate">Trip Analytics</h2>
            <p className="text-[11px] text-slate-400 truncate">Live summary &amp; cost breakdown</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-slate-800/90 hover:bg-rose-600/25 text-slate-200 hover:text-rose-300 border border-slate-700 hover:border-rose-500/50 flex items-center justify-center shadow-lg transition-all active:scale-95 shrink-0"
          title="Close Analytics"
          aria-label="Close Analytics"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="bg-slate-900/90 border border-slate-800 p-4 rounded-2xl flex items-center justify-between gap-3 shadow-xl">
        <div className="min-w-0">
          <h4 className="text-base font-bold text-white truncate">{data.tripName}</h4>
          <p className="text-xs text-slate-400 mt-0.5 truncate">
            Destination: <strong className="text-emerald-400">{data.destination}</strong> • {data.membersCount} Members
          </p>
        </div>
        {loading && <Loader2 className="w-5 h-5 animate-spin text-indigo-400 shrink-0" />}
      </div>

      {/* 4 Analytics KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-slate-900/90 border border-slate-800 p-3.5 rounded-2xl shadow-lg">
          <span className="text-[10px] text-slate-400 block font-bold tracking-wider">TOTAL DISTANCE</span>
          <span className="text-lg font-black text-indigo-400 mt-1 block">{data.totalDistanceKm} km</span>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 p-3.5 rounded-2xl shadow-lg">
          <span className="text-[10px] text-slate-400 block font-bold tracking-wider">TRAVEL TIME</span>
          <span className="text-lg font-black text-emerald-400 mt-1 block">
            {formatDuration(data.totalTimeMins || 0)}
          </span>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 p-3.5 rounded-2xl shadow-lg">
          <span className="text-[10px] text-slate-400 block font-bold tracking-wider">FUEL ESTIMATE</span>
          <span className="text-lg font-black text-amber-400 mt-1 block">
            {data.estimatedFuelLiters} L (₹{data.estimatedFuelCost})
          </span>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 p-3.5 rounded-2xl shadow-lg">
          <span className="text-[10px] text-slate-400 block font-bold tracking-wider">TOTAL EXPENSES</span>
          <span className="text-lg font-black text-rose-400 mt-1 block">₹{data.totalExpenses}</span>
        </div>
      </div>

      {/* Visited Places Summary */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Planned Stops &amp; Waypoints ({(data.stopsVisited || []).length})
        </h4>
        {(data.stopsVisited || []).length === 0 ? (
          <p className="text-xs text-slate-500 py-2">No intermediate stops added yet.</p>
        ) : (
          <div className="space-y-2">
            {data.stopsVisited.map((spot: any, idx: number) => (
              <div
                key={spot.id || idx}
                className="bg-slate-800/80 border border-slate-700/80 p-3 rounded-xl flex items-center justify-between text-xs gap-2"
              >
                <span className="font-bold text-white flex items-center gap-2 min-w-0 truncate">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">{spot.name}</span>
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300 font-semibold uppercase shrink-0">
                  {spot.category}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full text-xs font-bold shadow-lg transition-all active:scale-95"
        >
          Done
        </button>
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { BarChart3, CheckCircle2, Loader2 } from 'lucide-react';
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
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-2xl space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-indigo-400" />
            <span>Trip Analytics Summary</span>
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xs">
            ✕ Close
          </button>
        </div>

        <div className="bg-slate-800/60 border border-slate-700/60 p-4 rounded-xl flex items-center justify-between">
          <div>
            <h4 className="text-base font-bold text-white">{data.tripName}</h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Destination: <strong className="text-emerald-400">{data.destination}</strong> • {data.membersCount} Members
            </p>
          </div>
          {loading && <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />}
        </div>

        {/* 4 Analytics KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-slate-800/80 border border-slate-700/70 p-3 rounded-xl">
            <span className="text-[10px] text-slate-400 block font-medium">TOTAL DISTANCE</span>
            <span className="text-lg font-black text-indigo-400">{data.totalDistanceKm} km</span>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/70 p-3 rounded-xl">
            <span className="text-[10px] text-slate-400 block font-medium">TRAVEL TIME</span>
            <span className="text-lg font-black text-emerald-400">{formatDuration(data.totalTimeMins || 0)}</span>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/70 p-3 rounded-xl">
            <span className="text-[10px] text-slate-400 block font-medium">FUEL ESTIMATE</span>
            <span className="text-lg font-black text-amber-400">
              {data.estimatedFuelLiters} L (₹{data.estimatedFuelCost})
            </span>
          </div>

          <div className="bg-slate-800/80 border border-slate-700/70 p-3 rounded-xl">
            <span className="text-[10px] text-slate-400 block font-medium">TOTAL EXPENSES</span>
            <span className="text-lg font-black text-rose-400">₹{data.totalExpenses}</span>
          </div>
        </div>

        {/* Visited Places Summary */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-slate-300">
            Planned Stops & Waypoints ({(data.stopsVisited || []).length})
          </h4>
          {(data.stopsVisited || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No intermediate stops added yet.</p>
          ) : (
            <div className="space-y-2">
              {data.stopsVisited.map((spot: any, idx: number) => (
                <div
                  key={spot.id || idx}
                  className="bg-slate-800/80 border border-slate-700/80 p-3 rounded-xl flex items-center justify-between text-xs"
                >
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" /> {spot.name}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-slate-700 text-slate-300 font-medium uppercase">
                    {spot.category}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

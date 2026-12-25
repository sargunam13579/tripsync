import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CarFront,
  CheckCircle2,
  CloudRain,
  Loader2,
  ShieldAlert,
  ThumbsUp,
  TrafficCone,
  Ban,
  X
} from 'lucide-react';
import { RoadAlert, RoadAlertType } from '../types';
import { useBackHandler } from '../utils/backNavigation';

export const ROAD_ALERT_META: Record<
  RoadAlertType,
  { label: string; shortLabel: string; emoji: string; colorHex: string; badgeClass: string; voiceWord: string }
> = {
  accident: {
    label: 'Accident',
    shortLabel: 'Accident',
    emoji: '💥',
    colorHex: '#ef4444',
    badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
    voiceWord: 'Accident'
  },
  police: {
    label: 'Police Check',
    shortLabel: 'Police',
    emoji: '👮',
    colorHex: '#3b82f6',
    badgeClass: 'bg-blue-500/20 text-blue-300 border-blue-500/50',
    voiceWord: 'Police check'
  },
  traffic: {
    label: 'Heavy Traffic',
    shortLabel: 'Traffic',
    emoji: '🚦',
    colorHex: '#f97316',
    badgeClass: 'bg-orange-500/20 text-orange-300 border-orange-500/50',
    voiceWord: 'Heavy traffic'
  },
  waterlogging: {
    label: 'Pothole / Waterlogging',
    shortLabel: 'Waterlogging',
    emoji: '🌊',
    colorHex: '#06b6d4',
    badgeClass: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50',
    voiceWord: 'Waterlogging or pothole'
  },
  closed: {
    label: 'Road Closed',
    shortLabel: 'Closed',
    emoji: '⛔',
    colorHex: '#dc2626',
    badgeClass: 'bg-red-600/20 text-red-300 border-red-500/50',
    voiceWord: 'Road closed'
  }
};

interface RoadAlertModalProps {
  isOpen: boolean;
  selectedAlert: RoadAlert | null;
  hasLocation: boolean;
  isSubmitting: boolean;
  onReportAlert: (type: RoadAlertType, note: string) => Promise<void>;
  onVoteAlert: (alertId: string, action: 'confirm' | 'clear') => Promise<void>;
  onClose: () => void;
}

const ALERT_TYPES: { type: RoadAlertType; icon: React.ComponentType<{ className?: string }> }[] = [
  { type: 'accident', icon: CarFront },
  { type: 'police', icon: ShieldAlert },
  { type: 'traffic', icon: TrafficCone },
  { type: 'waterlogging', icon: CloudRain },
  { type: 'closed', icon: Ban }
];

function formatReportedAgo(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Just now';
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
}

export const RoadAlertModal: React.FC<RoadAlertModalProps> = ({
  isOpen,
  selectedAlert,
  hasLocation,
  isSubmitting,
  onReportAlert,
  onVoteAlert,
  onClose
}) => {
  const [chosenType, setChosenType] = useState<RoadAlertType>('traffic');
  const [note, setNote] = useState('');

  useBackHandler(isOpen, onClose, 89);

  useEffect(() => {
    if (isOpen && !selectedAlert) {
      setNote('');
    }
  }, [isOpen, selectedAlert]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">
                {selectedAlert ? 'Live Road Alert' : 'Report Road Hazard (Waze Style)'}
              </h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                {selectedAlert
                  ? 'Confirm or clear so riders behind stay updated'
                  : 'Warns all TripSync riders approaching this spot'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close road alert modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {selectedAlert ? (
            (() => {
              const meta = ROAD_ALERT_META[selectedAlert.type] || ROAD_ALERT_META.traffic;
              return (
                <div className="space-y-3.5">
                  <div className={`border rounded-2xl p-4 space-y-2 ${meta.badgeClass}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-black flex items-center gap-2">
                        <span className="text-2xl">{meta.emoji}</span>
                        <span>{meta.label}</span>
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-950/60 text-[10.5px] font-bold">
                        {formatReportedAgo(selectedAlert.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200">
                      Reported by <span className="font-bold text-white">{selectedAlert.reporterName}</span> ·{' '}
                      <span className="font-bold text-amber-200">{selectedAlert.upvotes} confirmed</span>
                    </p>
                    {selectedAlert.note && (
                      <p className="text-xs bg-slate-950/50 rounded-xl p-2.5 text-slate-100 border border-white/10">
                        &ldquo;{selectedAlert.note}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => onVoteAlert(selectedAlert.id, 'confirm')}
                      className="py-3 px-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all disabled:opacity-60"
                    >
                      {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ThumbsUp className="w-4 h-4" />}
                      <span>Still There</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => onVoteAlert(selectedAlert.id, 'clear')}
                      className="py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all disabled:opacity-60"
                    >
                      {isSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>Cleared Now</span>
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2">
                {ALERT_TYPES.map(({ type, icon: Icon }) => {
                  const meta = ROAD_ALERT_META[type];
                  const active = chosenType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setChosenType(type)}
                      className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition-all ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-white shadow-lg'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0 shadow"
                        style={{ backgroundColor: meta.colorHex }}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-xs font-extrabold leading-tight">{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Quick Note (Optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={100}
                  placeholder="e.g., Left lane flooded / Traffic bottleneck"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-amber-400"
                />
              </div>

              <button
                type="button"
                disabled={!hasLocation || isSubmitting}
                onClick={() => onReportAlert(chosenType, note.trim())}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs sm:text-sm font-black shadow-xl active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertTriangle className="w-4 h-4" />}
                <span>{hasLocation ? 'Drop Live Alert Pin Here' : 'Waiting for GPS Location...'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

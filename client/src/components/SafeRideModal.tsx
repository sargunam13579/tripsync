import React, { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Navigation,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Users,
  X
} from 'lucide-react';
import { EmergencyContact, SafeCheckInSession } from '../types';
import { useBackHandler } from '../utils/backNavigation';

interface SafeRideModalProps {
  isOpen: boolean;
  activeSession: SafeCheckInSession | null;
  friendsCount: number;
  contactsCount: number;
  emergencyContacts?: EmergencyContact[];
  navEtaMins?: number | null;
  destinationName?: string;
  isSubmitting: boolean;
  onStartTimer: (durationMinutes: number, mode: 'timer' | 'arrival') => Promise<void>;
  onCheckInSafe: (extendMinutes?: number) => Promise<void>;
  onTriggerEmergencyNow: () => Promise<void>;
  onClose: () => void;
}

const PRESET_DURATIONS = [
  { mins: 15, label: '15 Min', hint: 'Quick late-night auto / cab' },
  { mins: 30, label: '30 Min', hint: 'City bike ride / bus' },
  { mins: 45, label: '45 Min', hint: 'Long solo commute' },
  { mins: 60, label: '1 Hour', hint: 'Night highway travel' }
];

export function formatCountdownMmSs(remainingMs: number): string {
  const safeSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const hrs = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SafeRideModal: React.FC<SafeRideModalProps> = ({
  isOpen,
  activeSession,
  friendsCount,
  contactsCount,
  navEtaMins,
  destinationName,
  isSubmitting,
  onStartTimer,
  onCheckInSafe,
  onTriggerEmergencyNow,
  onClose
}) => {
  const [selectedMins, setSelectedMins] = useState(15);
  const [selectedMode, setSelectedMode] = useState<'timer' | 'arrival'>('timer');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useBackHandler(isOpen, onClose, 89);

  useEffect(() => {
    if (!isOpen || !activeSession) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isOpen, activeSession]);

  if (!isOpen) return null;

  const remainingMs = activeSession ? Math.max(0, activeSession.checkInAt - nowMs) : 0;
  const arrivalSuggestedMins =
    navEtaMins && Number.isFinite(navEtaMins) && navEtaMins >= 2 ? Math.round(navEtaMins) + 5 : null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">Safe-Ride Check-In Timer</h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Auto-alerts friends &amp; SOS contacts if you miss check-in
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close Safe-Ride Timer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {activeSession ? (
            <div className="space-y-4">
              <div className="bg-gradient-to-br from-emerald-950/60 via-slate-800/80 to-slate-900 border border-emerald-500/40 rounded-2xl p-5 text-center space-y-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[10px] font-black uppercase tracking-wider">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  SAFE-RIDE GUARD ACTIVE
                </span>
                <div className="text-4xl font-black text-white tracking-tight font-mono pt-1">
                  {formatCountdownMmSs(remainingMs)}
                </div>
                <p className="text-xs text-slate-300">
                  Check-in prompt at{' '}
                  <strong className="text-cyan-300">
                    {new Date(activeSession.checkInAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </strong>
                  {activeSession.destinationName ? ` · To ${activeSession.destinationName}` : ''}
                </p>
                <p className="text-[11px] text-slate-400">
                  If you don&apos;t confirm within {activeSession.graceSeconds}s of timer ending, live GPS alerts{' '}
                  {friendsCount} TripSync friend(s) &amp; {contactsCount} SOS contact(s).
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={async () => {
                    await onCheckInSafe();
                    onClose();
                  }}
                  className="py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>I&apos;m Safe · Stop</span>
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => onCheckInSafe(activeSession.durationMinutes)}
                  className="py-3 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all"
                >
                  <Clock className="w-4 h-4" />
                  <span>Safe · +{activeSession.durationMinutes}m</span>
                </button>
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={async () => {
                  await onTriggerEmergencyNow();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-2xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-300 text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Need Help Now? Send Emergency Alert Immediately</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-slate-800/70 border border-slate-700/80 rounded-2xl p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-200 font-bold">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-cyan-400" />
                    <span>TripSync Friends Alert</span>
                  </span>
                  <span className="text-cyan-300">{friendsCount} linked</span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-200 font-bold">
                  <span className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-rose-400" />
                    <span>SOS Contacts SMS Ready</span>
                  </span>
                  <span className="text-rose-300">{contactsCount} saved</span>
                </div>
                {friendsCount === 0 && contactsCount === 0 && (
                  <p className="text-[10.5px] text-amber-300 pt-1">
                    Tip: Add an Emergency Contact in SOS tab or accept Friends in Radar so they get notified automatically.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Choose Check-In Timer
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {PRESET_DURATIONS.map((opt) => {
                    const active = selectedMode === 'timer' && selectedMins === opt.mins;
                    return (
                      <button
                        key={opt.mins}
                        type="button"
                        onClick={() => {
                          setSelectedMode('timer');
                          setSelectedMins(opt.mins);
                        }}
                        className={`p-3 rounded-2xl border text-left transition-all ${
                          active
                            ? 'bg-emerald-600/20 border-emerald-400 text-white'
                            : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <span className="block text-sm font-black">{opt.label}</span>
                        <span className="block text-[10px] text-slate-400 mt-0.5">{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>

                {arrivalSuggestedMins && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMode('arrival');
                      setSelectedMins(arrivalSuggestedMins);
                    }}
                    className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between transition-all ${
                      selectedMode === 'arrival'
                        ? 'bg-indigo-600/25 border-indigo-400 text-white'
                        : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-extrabold flex items-center gap-1.5">
                        <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Arrival Check-In ({arrivalSuggestedMins} min)</span>
                      </span>
                      <span className="block text-[10px] text-slate-400 truncate mt-0.5">
                        Auto-calculated from live ETA{destinationName ? ` to ${destinationName}` : ''} + 5 min buffer
                      </span>
                    </div>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={async () => {
                  await onStartTimer(selectedMins, selectedMode);
                  onClose();
                }}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-black shadow-xl active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
                <span>Start {selectedMins}m Safe-Ride Timer</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { Bell, BellOff, BellRing, Check, MapPin, Trash2, Volume2, X } from 'lucide-react';
import { LocationAlarm } from '../types';
import { formatRadiusLabel } from '../utils/alarmStore';
import { getDistanceKm } from '../utils/geo';
import { useBackHandler } from '../utils/backNavigation';

interface LocationAlarmModalProps {
  isOpen: boolean;
  targetPlace?: { name: string; lat: number; lng: number } | null;
  alarms: LocationAlarm[];
  userLocation?: { lat: number; lng: number } | null;
  onAddAlarm: (alarm: { name: string; lat: number; lng: number; radiusM: number }) => void;
  onToggleAlarm: (id: string) => void;
  onDeleteAlarm: (id: string) => void;
  onClose: () => void;
}

const RADIUS_OPTIONS = [500, 1000, 2000, 5000, 10000];

export const LocationAlarmModal: React.FC<LocationAlarmModalProps> = ({
  isOpen,
  targetPlace = null,
  alarms,
  userLocation,
  onAddAlarm,
  onToggleAlarm,
  onDeleteAlarm,
  onClose
}) => {
  const [selectedRadiusM, setSelectedRadiusM] = useState<number>(2000);
  useBackHandler(isOpen, onClose, 88);

  if (!isOpen) return null;

  const existingForTarget = targetPlace
    ? alarms.find(
        (a) =>
          Math.abs(a.lat - targetPlace.lat) < 0.002 &&
          Math.abs(a.lng - targetPlace.lng) < 0.002 &&
          a.enabled &&
          !a.triggered
      )
    : null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">Wake-Me Location Alarm</h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Works offline on satellite GPS for bus, train &amp; drives
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 shrink-0"
            aria-label="Close location alarm modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Set New Alarm Section when opened for a target location */}
          {targetPlace && (
            <div className="bg-slate-950/75 border border-amber-500/35 rounded-2xl p-3.5 space-y-3">
              <div className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">
                    Alarm Target
                  </span>
                  <p className="text-sm font-bold text-white leading-snug line-clamp-2">{targetPlace.name}</p>
                  {userLocation && (
                    <span className="text-[11px] text-cyan-300 font-semibold block mt-0.5">
                      Currently {getDistanceKm(userLocation.lat, userLocation.lng, targetPlace.lat, targetPlace.lng).toFixed(1)} km away
                    </span>
                  )}
                </div>
              </div>

              <div>
                <span className="text-[11px] font-semibold text-slate-300 block mb-2">
                  Alert me when within:
                </span>
                <div className="flex items-center flex-wrap gap-1.5">
                  {RADIUS_OPTIONS.map((rad) => {
                    const active = selectedRadiusM === rad;
                    return (
                      <button
                        key={rad}
                        type="button"
                        onClick={() => setSelectedRadiusM(rad)}
                        className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                          active
                            ? 'bg-amber-500 text-slate-950 border-amber-300 shadow'
                            : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                        }`}
                      >
                        {formatRadiusLabel(rad)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {existingForTarget ? (
                <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-xs font-bold text-emerald-300 flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Alarm already armed ({formatRadiusLabel(existingForTarget.radiusM)})</span>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  onAddAlarm({
                    name: targetPlace.name,
                    lat: targetPlace.lat,
                    lng: targetPlace.lng,
                    radiusM: selectedRadiusM
                  });
                }}
                className="w-full py-2.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
              >
                <Volume2 className="w-4 h-4" />
                <span>Set {formatRadiusLabel(selectedRadiusM)} Alarm</span>
              </button>
            </div>
          )}

          {/* Active & Saved Alarms List */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
              Saved Travel Alarms ({alarms.length})
            </h4>

            {alarms.length === 0 ? (
              <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 text-center space-y-1">
                <p className="text-xs font-bold text-slate-300">No travel alarms set yet</p>
                <p className="text-[11px] text-slate-500">
                  Tap any place on the map or tap the Alarm icon during navigation to wake up before reaching!
                </p>
              </div>
            ) : (
              alarms.map((alarm) => {
                const distKm = userLocation
                  ? getDistanceKm(userLocation.lat, userLocation.lng, alarm.lat, alarm.lng)
                  : null;
                return (
                  <div
                    key={alarm.id}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-2.5 transition-colors ${
                      alarm.enabled && !alarm.triggered
                        ? 'bg-slate-800/80 border-amber-500/40'
                        : 'bg-slate-950/60 border-slate-800 opacity-75'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white truncate">{alarm.name}</p>
                      <div className="flex items-center flex-wrap gap-1.5 mt-1 text-[10.5px]">
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 font-bold">
                          Ring @ {formatRadiusLabel(alarm.radiusM)}
                        </span>
                        {distKm != null && (
                          <span className="text-cyan-300 font-semibold">
                            {distKm < 1 ? `${Math.round(distKm * 1000)} m away` : `${distKm.toFixed(1)} km away`}
                          </span>
                        )}
                        {alarm.triggered && (
                          <span className="text-emerald-400 font-bold">• Triggered</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleAlarm(alarm.id)}
                        className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                          alarm.enabled && !alarm.triggered
                            ? 'bg-emerald-600 text-white border-emerald-400'
                            : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                        }`}
                        title={alarm.triggered ? 'Re-arm alarm' : alarm.enabled ? 'Disable alarm' : 'Enable alarm'}
                      >
                        {alarm.enabled && !alarm.triggered ? (
                          <Bell className="w-3.5 h-3.5" />
                        ) : (
                          <BellOff className="w-3.5 h-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteAlarm(alarm.id)}
                        className="w-8 h-8 rounded-full bg-slate-800 hover:bg-rose-600 text-slate-400 hover:text-white border border-slate-700 flex items-center justify-center transition-colors"
                        title="Delete alarm"
                        aria-label={`Delete alarm ${alarm.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

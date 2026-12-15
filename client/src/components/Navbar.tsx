import React from 'react';
import { Compass, Battery, Wifi, WifiOff, Users, BarChart3, User as UserIcon } from 'lucide-react';
import { User, Trip } from '../types';

interface NavbarProps {
  user: User | null;
  activeTrip: Trip | null;
  isOnline: boolean;
  batteryLevel: number;
  onOpenPreferences: () => void;
  onOpenAnalytics: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  activeTrip,
  isOnline,
  batteryLevel,
  onOpenPreferences,
  onOpenAnalytics
}) => {
  return (
    <header className="shrink-0 z-40 h-14 bg-slate-900/95 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-4 flex items-center justify-between gap-2 select-none">
      {/* Brand logo & active trip badge */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center shadow-md shadow-indigo-500/25 shrink-0">
          <Compass className="w-5 h-5 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white truncate">
            TripSync
          </h1>
          {activeTrip ? (
            <div className="flex items-center gap-1 text-[11px] text-slate-400 truncate">
              <Users className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="font-semibold text-emerald-400 truncate max-w-[110px] sm:max-w-[180px]">
                {activeTrip.name}
              </span>
              <span className="text-slate-600">•</span>
              <span className="font-mono text-indigo-300 font-bold shrink-0">{activeTrip.trip_code}</span>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 hidden sm:block truncate">
              Group Trip Navigation & Smart Travel
            </p>
          )}
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        {/* Connection & Battery (Desktop) */}
        <div className="hidden md:flex items-center space-x-2 bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700/60 text-xs">
          <div className="flex items-center gap-1">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-rose-400" />
            )}
            <span className={isOnline ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
              {isOnline ? 'Online' : 'Offline'}
            </span>
          </div>
          <span className="text-slate-600">|</span>
          <div className="flex items-center gap-1 text-slate-300">
            <Battery className="w-3.5 h-3.5 text-indigo-400" />
            <span className="font-mono">{batteryLevel}%</span>
          </div>
        </div>

        {/* Trip Analytics */}
        {activeTrip && (
          <button
            onClick={onOpenAnalytics}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700/80 transition-colors active:scale-95 shrink-0"
            title="Trip Analytics"
          >
            <BarChart3 className="w-4 h-4" />
          </button>
        )}

        {/* Profile Icon (opens Profile & Settings Page) */}
        <button
          onClick={onOpenPreferences}
          className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700/80 flex items-center justify-center text-indigo-300 overflow-hidden transition-colors active:scale-95 shrink-0"
          title={user?.name || 'Profile & Settings'}
        >
          {user?.avatar ? (
            <img src={user.avatar} alt={user.name} className="w-full h-full object-cover" />
          ) : (
            <UserIcon className="w-4 h-4" />
          )}
        </button>
      </div>
    </header>
  );
};

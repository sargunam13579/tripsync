import React, { useState } from 'react';
import { Compass, Battery, Wifi, WifiOff, Users, User as UserIcon, Bell, CheckCheck, UserPlus } from 'lucide-react';
import { User, Trip, GroupNotification } from '../types';
import { useBackHandler } from '../utils/backNavigation';

interface NavbarProps {
  user: User | null;
  activeTrip: Trip | null;
  isOnline: boolean;
  batteryLevel: number;
  notifications?: GroupNotification[];
  onClearNotifications?: () => void;
  onMarkNotificationsRead?: () => void;
  onOpenPreferences: () => void;
  onOpenFriends?: () => void;
  friendRequestCount?: number;
  onlineFriendCount?: number;
  isFriendsActive?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  activeTrip,
  isOnline,
  batteryLevel,
  notifications = [],
  onClearNotifications,
  onMarkNotificationsRead,
  onOpenPreferences,
  onOpenFriends,
  friendRequestCount = 0,
  onlineFriendCount = 0,
  isFriendsActive = false
}) => {
  const [showNotifPanel, setShowNotifPanel] = useState(false);
  useBackHandler(showNotifPanel, () => setShowNotifPanel(false), 92);
  const unreadCount = notifications.filter((n) => !n.read).length;

  const badgeColors: Record<GroupNotification['type'], string> = {
    joined: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    left: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    online: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    offline: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    missed_call: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
    arrived: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50',
    pitstop: 'bg-amber-500/25 text-amber-200 border-amber-400/50',
    convoy: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
    friend: 'bg-cyan-500/20 text-cyan-300 border-cyan-400/40'
  };
  return (
    <header className="shrink-0 z-40 h-14 bg-slate-900/95 backdrop-blur-md border-b border-slate-800/90 px-3 sm:px-4 flex items-center justify-between gap-2 select-none">
      {/* Brand logo & active trip badge */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center shadow-md shadow-indigo-500/25 shrink-0">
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

        {/* Friends Live Radar Button */}
        {onOpenFriends && (
          <button
            type="button"
            onClick={onOpenFriends}
            className={`relative w-9 h-9 rounded-full border flex items-center justify-center transition-colors active:scale-95 shrink-0 ${
              isFriendsActive
                ? 'bg-indigo-600 text-white border-indigo-400 shadow-md shadow-indigo-600/30'
                : 'bg-slate-800 hover:bg-slate-700 text-cyan-300 border-slate-700/80'
            }`}
            title="Live Friends"
            aria-label="Open Live Friends"
          >
            <UserPlus className="w-4 h-4" />
            {friendRequestCount > 0 ? (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center">
                {friendRequestCount > 9 ? '9+' : friendRequestCount}
              </span>
            ) : onlineFriendCount > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-slate-900" />
            ) : null}
          </button>
        )}

        {/* Group Notifications Bell */}
        <div className="relative">
          <button
            onClick={() => {
              const next = !showNotifPanel;
              setShowNotifPanel(next);
              if (next && unreadCount > 0) {
                onMarkNotificationsRead?.();
              }
            }}
            className="relative w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700/80 flex items-center justify-center transition-colors active:scale-95 shrink-0"
            title="Group Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {showNotifPanel && (
            <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-11 w-[calc(100vw-24px)] sm:w-80 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-50 overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold text-white">Group Notifications</span>
                {notifications.length > 0 && (
                  <button
                    onClick={() => {
                      onClearNotifications?.();
                      setShowNotifPanel(false);
                    }}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-semibold"
                  >
                    <CheckCheck className="w-3.5 h-3.5" /> Clear
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/80">
                {notifications.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-400">
                    No activity yet. Joined &amp; Left updates appear here.
                  </p>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="p-3 flex items-start justify-between gap-2 text-xs">
                      <div className="space-y-1 min-w-0">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${badgeColors[n.type]}`}
                        >
                          {n.type}
                        </span>
                        <p className="text-slate-200 leading-snug">{n.message}</p>
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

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

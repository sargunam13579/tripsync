import React from 'react';
import { Map, Users, Bot, Wallet, MessageSquare } from 'lucide-react';

export type TabType = 'map' | 'group' | 'ai' | 'expenses' | 'chat' | 'sos' | 'profile' | 'friends';

interface NavigationTabsProps {
  activeTab: TabType;
  onChangeTab: (tab: TabType) => void;
  unreadMessagesCount?: number;
  variant?: 'top' | 'bottom';
}

export const NavigationTabs: React.FC<NavigationTabsProps> = ({
  activeTab,
  onChangeTab,
  unreadMessagesCount = 0,
  variant = 'top'
}) => {
  const tabs = [
    { id: 'map' as TabType, label: 'Map & Nav', mobileLabel: 'Map', icon: Map },
    { id: 'group' as TabType, label: 'Group Live', mobileLabel: 'Group', icon: Users },
    { id: 'ai' as TabType, label: 'Nexus AI', mobileLabel: 'Nexus AI', icon: Bot, highlight: true },
    { id: 'expenses' as TabType, label: 'Expenses', mobileLabel: 'Split', icon: Wallet },
    { id: 'chat' as TabType, label: 'Chat & Polls', mobileLabel: 'Chat', icon: MessageSquare, badge: unreadMessagesCount }
  ];

  if (variant === 'bottom') {
    return (
      <nav className="md:hidden shrink-0 z-40 h-16 bg-slate-900/95 backdrop-blur-xl border-t border-slate-800 grid grid-cols-5 items-center px-1 select-none shadow-[0_-8px_24px_rgba(0,0,0,0.45)]">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onChangeTab(tab.id)}
              className="relative flex flex-col items-center justify-center h-full gap-1 touch-manipulation active:scale-95 transition-transform"
            >
              {isActive && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-indigo-400" />
              )}
              <div
                className={`relative p-1.5 rounded-full transition-colors ${
                  isActive
                    ? tab.highlight
                      ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                      : 'bg-indigo-600/25 text-indigo-400'
                    : tab.highlight
                      ? 'text-purple-400'
                      : 'text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                {tab.badge && tab.badge > 0 ? (
                  <span className="absolute -top-1 -right-1.5 min-w-[16px] h-4 px-1 bg-rose-500 text-white text-[9px] rounded-full font-bold flex items-center justify-center">
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </span>
                ) : null}
              </div>
              <span
                className={`text-[10px] font-semibold leading-none ${
                  isActive ? 'text-white' : 'text-slate-400'
                }`}
              >
                {tab.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <nav className="hidden md:flex shrink-0 bg-slate-900 border-b border-slate-800 px-3 py-1.5 items-center justify-center space-x-2 select-none">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <button
            key={tab.id}
            onClick={() => onChangeTab(tab.id)}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-200 relative ${
              isActive
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30'
                : tab.highlight
                  ? 'bg-gradient-to-r from-purple-900/60 to-indigo-900/60 text-purple-300 border border-purple-500/30 hover:border-purple-400'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/80'
            }`}
          >
            <Icon className={`w-4 h-4 ${isActive ? 'text-white' : tab.highlight ? 'text-purple-400' : 'text-slate-400'}`} />
            <span>{tab.label}</span>
            {tab.badge && tab.badge > 0 ? (
              <span className="ml-1 bg-rose-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                {tab.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
};

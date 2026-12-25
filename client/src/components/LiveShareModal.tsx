import React, { useState } from 'react';
import { Check, Clock, Copy, ExternalLink, Loader2, Radio, Share2, StopCircle, X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { useBackHandler } from '../utils/backNavigation';

export interface ActiveLiveShareSession {
  token: string;
  url: string;
  expiresAt: string;
  autoExpireOnTripEnd: boolean;
}

interface LiveShareModalProps {
  isOpen: boolean;
  activeShare: ActiveLiveShareSession | null;
  riderName: string;
  destinationName?: string;
  isGenerating: boolean;
  onStartShare: (durationMinutes: number, autoExpireOnTripEnd: boolean) => Promise<void>;
  onStopShare: () => Promise<void>;
  onClose: () => void;
}

const DURATION_OPTIONS: { label: string; mins: number; autoEnd: boolean; hint: string }[] = [
  { label: 'Until Trip Ends', mins: 240, autoEnd: true, hint: 'Auto-expires when navigation or trip finishes' },
  { label: '1 Hour', mins: 60, autoEnd: false, hint: 'Quick cab / auto / local ride' },
  { label: '4 Hours', mins: 240, autoEnd: false, hint: 'Half-day travel link' },
  { label: '8 Hours', mins: 480, autoEnd: false, hint: 'Overnight train or highway drive' }
];

export const LiveShareModal: React.FC<LiveShareModalProps> = ({
  isOpen,
  activeShare,
  riderName,
  destinationName,
  isGenerating,
  onStartShare,
  onStopShare,
  onClose
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  useBackHandler(isOpen, onClose, 89);

  if (!isOpen) return null;

  const chosen = DURATION_OPTIONS[selectedIdx] || DURATION_OPTIONS[0];

  const handleCopyLink = async () => {
    if (!activeShare?.url) return;
    try {
      await navigator.clipboard.writeText(activeShare.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleShareNative = async () => {
    if (!activeShare?.url) return;
    const msg = `${riderName} is sharing their live location with you via TripSync${
      destinationName ? ` (Heading to ${destinationName})` : ''
    }.\n\nWatch live in Chrome / browser (No app needed):\n${activeShare.url}`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: `${riderName} Live Location`,
          text: msg,
          url: activeShare.url,
          dialogTitle: 'Share Live Location Link'
        });
        return;
      } catch {}
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: `${riderName} Live Location`, text: msg, url: activeShare.url });
        return;
      } catch {}
    }
    await handleCopyLink();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">Live Browser Tracking Link</h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Works in Chrome/Safari — no TripSync app needed
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 shrink-0"
            aria-label="Close live share modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {activeShare ? (
            <div className="bg-slate-950/80 border border-emerald-500/40 rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[11px] font-extrabold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  LIVE LINK ACTIVE
                </span>
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" />
                  Expires {new Date(activeShare.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>

              {activeShare.autoExpireOnTripEnd && (
                <p className="text-[11px] text-cyan-300 font-semibold">
                  ✓ Auto-expires as soon as your navigation or group trip ends.
                </p>
              )}

              <div className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-indigo-300 truncate">{activeShare.url}</span>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
                  title="Copy Link"
                  aria-label="Copy Live Link"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleShareNative}
                  className="flex-1 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg transition-all active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share Link</span>
                </button>

                <a
                  href={activeShare.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-10 h-10 rounded-full bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 flex items-center justify-center shrink-0"
                  title="Preview in Browser"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </div>

              <button
                type="button"
                onClick={onStopShare}
                className="w-full py-2.5 rounded-full bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
              >
                <StopCircle className="w-4 h-4" />
                <span>Stop Live Sharing &amp; Expire Link</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                <span className="text-xs font-bold text-slate-300 block">Choose Link Duration</span>
                <div className="grid grid-cols-2 gap-2">
                  {DURATION_OPTIONS.map((opt, idx) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        selectedIdx === idx
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <span className="text-xs font-extrabold block">{opt.label}</span>
                      <span className="text-[10px] text-slate-400 block mt-0.5 leading-snug">{opt.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => onStartShare(chosen.mins, chosen.autoEnd)}
                className="w-full py-3 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
              >
                {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />}
                <span>{isGenerating ? 'Creating Live Link...' : 'Create & Share Live Link'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

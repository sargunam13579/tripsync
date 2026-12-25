import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  MapPin,
  Navigation,
  Phone,
  QrCode,
  ScanLine,
  Send,
  Share2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  X
} from 'lucide-react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import { Capacitor } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { Share } from '@capacitor/share';
import { FriendRequestItem, LiveFriend, User } from '../types';
import { getDistanceKm } from '../utils/geo';
import { useBackHandler } from '../utils/backNavigation';

interface FriendsPageProps {
  currentUser: User;
  friends: LiveFriend[];
  incomingRequests: FriendRequestItem[];
  outgoingRequests: FriendRequestItem[];
  userLocation?: { lat: number; lng: number } | null;
  pendingCodePrefill?: string | null;
  onConsumeCodePrefill?: () => void;
  onSendRequest: (targetCode: string) => Promise<{ ok: boolean; message: string }>;
  onRespondRequest: (requestId: string, action: 'accept' | 'decline') => Promise<void>;
  onToggleShare: (friendId: string, share: boolean) => Promise<void>;
  onRemoveFriend: (friendId: string) => Promise<void>;
  onLocateFriend: (friend: LiveFriend) => void;
  onCallFriend: (friend: LiveFriend, callType: 'voice' | 'video') => void;
  onBackToMap: () => void;
}

function formatLastSeen(iso?: string | null): string {
  if (!iso) return 'Offline';
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Offline';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Last seen just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Last seen ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Last seen ${hrs}h ago`;
  return `Last seen ${Math.floor(hrs / 24)}d ago`;
}

function extractFriendCodeFromScan(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    const param = u.searchParams.get('friend') || u.searchParams.get('friendCode');
    if (param) return param.trim().toUpperCase();
  } catch {}
  return trimmed.toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export const FriendsPage: React.FC<FriendsPageProps> = ({
  currentUser,
  friends,
  incomingRequests,
  outgoingRequests,
  userLocation,
  pendingCodePrefill,
  onConsumeCodePrefill,
  onSendRequest,
  onRespondRequest,
  onToggleShare,
  onRemoveFriend,
  onLocateFriend,
  onCallFriend,
  onBackToMap
}) => {
  const myCode = currentUser.friend_code || '';
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [statusFeedback, setStatusFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showMyQr, setShowMyQr] = useState(false);
  const [myQrUrl, setMyQrUrl] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [scanError, setScanError] = useState('');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerHostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scannerRegionId = 'tripsync-friend-qr-reader';
  const fileScannerRegionId = 'tripsync-friend-qr-file-reader';

  const stopCameraScanner = async () => {
    const active = scannerRef.current;
    scannerRef.current = null;
    if (active) {
      try {
        if (active.isScanning) {
          await active.stop();
        }
      } catch {}
      try {
        active.clear();
      } catch {}
    }
    if (scannerHostRef.current) {
      try {
        scannerHostRef.current.innerHTML = '';
      } catch {}
    }
  };

  const handleOpenScanner = async () => {
    if (showScanner) {
      await stopCameraScanner();
      setShowScanner(false);
      return;
    }
    setScanError('');
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await Camera.requestPermissions({ permissions: ['camera'] });
        if (perm.camera === 'denied') {
          setScanError('Camera permission denied. Allow camera in Settings or upload a QR image.');
        }
      } catch {}
    }
    setShowScanner(true);
  };

  const handleCloseScanner = () => {
    stopCameraScanner().finally(() => {
      setScanError('');
      setShowScanner(false);
    });
  };

  useBackHandler(showScanner, handleCloseScanner, 91);
  useBackHandler(showMyQr, () => setShowMyQr(false), 90);
  useBackHandler(!showScanner && !showMyQr, onBackToMap, 45);

  useEffect(() => {
    if (pendingCodePrefill) {
      setFriendCodeInput(pendingCodePrefill.toUpperCase());
      onConsumeCodePrefill?.();
    }
  }, [pendingCodePrefill, onConsumeCodePrefill]);

  const friendShareUrl = `https://tripsync-5z4z.onrender.com/?friend=${encodeURIComponent(myCode)}`;
  const friendDeepLink = `tripsync://join?friend=${encodeURIComponent(myCode)}`;

  useEffect(() => {
    if (showMyQr && myCode) {
      QRCode.toDataURL(friendDeepLink, { width: 260, margin: 2 })
        .then(setMyQrUrl)
        .catch(() => setMyQrUrl(''));
    }
  }, [showMyQr, myCode, friendDeepLink]);

  useEffect(() => {
    if (!showScanner) {
      stopCameraScanner();
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || !scannerHostRef.current) return;
      try {
        await stopCameraScanner();
        if (cancelled || !scannerHostRef.current) return;

        // Mount Html5Qrcode inside an imperative child node so React never diffs its video/canvas children on close
        const mountEl = document.createElement('div');
        mountEl.id = scannerRegionId;
        scannerHostRef.current.appendChild(mountEl);

        const scanner = new Html5Qrcode(scannerRegionId, false);
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 210, height: 210 } },
          (decodedText) => {
            if (cancelled) return;
            const extracted = extractFriendCodeFromScan(decodedText);
            handleCloseScanner();
            if (extracted) {
              setFriendCodeInput(extracted);
            }
          },
          () => {}
        );
      } catch (err: any) {
        if (!cancelled) {
          setScanError(err?.message || 'Unable to start camera. You can upload a QR image instead.');
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopCameraScanner();
    };
  }, [showScanner]);

  const handleScanQrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setScanError('');
    try {
      const fileScanner = new Html5Qrcode(fileScannerRegionId, false);
      const decoded = await fileScanner.scanFile(file, false);
      try {
        fileScanner.clear();
      } catch {}
      const extracted = extractFriendCodeFromScan(decoded);
      handleCloseScanner();
      if (extracted) setFriendCodeInput(extracted);
    } catch {
      setScanError('Could not detect a valid Friend QR code in that image.');
    }
  };

  const handleCopyCode = async () => {
    if (!myCode) return;
    try {
      await navigator.clipboard.writeText(myCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {}
  };

  const handleShareCode = async () => {
    const text = `Add me on TripSync Live Friends! Once accepted, we can see each other's live location & travel status whenever TripSync is active.\n\nFriend Code: ${myCode}\nOpen App: ${friendDeepLink}\nLink: ${friendShareUrl}`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: `Add ${currentUser.name} on TripSync`,
          text,
          dialogTitle: 'Share Friend Invite'
        });
        return;
      } catch {}
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: 'TripSync Friend Code', text });
        return;
      } catch {}
    }
    await handleCopyCode();
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = friendCodeInput.trim().toUpperCase();
    if (!cleaned) return;
    setIsSending(true);
    setStatusFeedback(null);
    const res = await onSendRequest(cleaned);
    setStatusFeedback({ ok: res.ok, text: res.message });
    if (res.ok) {
      setFriendCodeInput('');
    }
    setIsSending(false);
  };

  const sortedFriends = [...friends].sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto space-y-5">
      <div id={fileScannerRegionId} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleScanQrImage}
        className="hidden"
      />

      {/* Page Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-cyan-400" />
            <span>Friends Live Radar</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Accepted friends see each other live whenever TripSync is active.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenScanner}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 flex items-center justify-center transition-colors active:scale-95"
            title="Scan Friend QR"
            aria-label="Scan Friend QR"
          >
            <ScanLine className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowMyQr((v) => !v)}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 flex items-center justify-center transition-colors active:scale-95"
            title="Show My Friend QR"
            aria-label="Show My Friend QR"
          >
            <QrCode className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scanner Panel */}
      {showScanner && (
        <div className="bg-slate-900/95 border border-emerald-500/40 rounded-2xl p-4 space-y-3 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-300">Scan Friend&apos;s QR Code</span>
            <button
              type="button"
              onClick={handleCloseScanner}
              className="w-7 h-7 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              title="Close Scanner"
              aria-label="Close Scanner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div ref={scannerHostRef} className="rounded-xl overflow-hidden bg-slate-950 min-h-[210px]" />
          {scanError && <p className="text-xs text-rose-400">{scanError}</p>}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-indigo-300 flex items-center justify-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>Upload QR Image</span>
          </button>
        </div>
      )}

      {/* My Friend Code + Share */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/60 border border-indigo-500/30 rounded-2xl p-4 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[10px] font-bold uppercase tracking-widest text-indigo-300 block">
              Your Friend Code
            </span>
            <span className="text-xl font-mono font-black text-white tracking-wider">
              {myCode || 'TS-...'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCode}
              className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center active:scale-95 transition-colors"
              title="Copy Friend Code"
              aria-label="Copy Friend Code"
            >
              {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleShareCode}
              className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-400/40 flex items-center justify-center active:scale-95 transition-colors shadow-md"
              title="Share Friend Code"
              aria-label="Share Friend Code"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showMyQr && myQrUrl && (
          <div className="pt-2 border-t border-slate-800 flex flex-col items-center gap-2">
            <img
              src={myQrUrl}
              alt="My Friend QR"
              className="w-44 h-44 rounded-2xl border-4 border-white shadow-lg bg-white"
            />
            <span className="text-[11px] text-slate-400">
              Friends can scan this QR to send you a live location request.
            </span>
          </div>
        )}
      </div>

      {/* Add Friend by Code */}
      <form
        onSubmit={handleSubmitRequest}
        className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-3 shadow-xl"
      >
        <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
          <UserPlus className="w-4 h-4 text-cyan-400" />
          <span>Send Friend Request</span>
        </label>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={friendCodeInput}
            onChange={(e) => setFriendCodeInput(e.target.value.toUpperCase())}
            placeholder="Enter Friend Code (e.g. TS-7K3M9Q)"
            className="flex-1 min-w-0 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={isSending || !friendCodeInput.trim()}
            className="px-4 py-2.5 rounded-full bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 transition-all active:scale-95"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSending ? 'Sending...' : 'Request'}</span>
          </button>
        </div>
        {statusFeedback && (
          <p className={`text-xs font-semibold ${statusFeedback.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
            {statusFeedback.text}
          </p>
        )}
      </form>

      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <div className="bg-slate-900/95 border border-emerald-500/40 rounded-2xl p-4 space-y-3 shadow-xl">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-400">
            Incoming Requests ({incomingRequests.length})
          </h3>
          <div className="space-y-2.5">
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={req.avatar}
                      alt={req.name}
                      className="w-10 h-10 rounded-full object-cover border-2 border-emerald-400 bg-slate-900 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{req.name}</p>
                      <p className="text-[11px] font-mono text-slate-400">{req.friendCode}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRespondRequest(req.requestId, 'accept')}
                      className="px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRespondRequest(req.requestId, 'decline')}
                      className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 flex items-center justify-center"
                      title="Decline"
                      aria-label="Decline request"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-[10.5px] text-slate-400 leading-snug">
                  Accepting lets {req.name} see your live location, speed, and TripSync travel destination whenever TripSync is active until you pause or remove.
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sent / Outgoing Requests */}
      {outgoingRequests.length > 0 && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Sent Requests ({outgoingRequests.length})
          </h3>
          {outgoingRequests.map((req) => (
            <div
              key={req.requestId}
              className="flex items-center justify-between gap-2 py-2 border-b last:border-b-0 border-slate-800/80"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={req.avatar}
                  alt={req.name}
                  className="w-8 h-8 rounded-full object-cover border border-slate-700 bg-slate-900 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">{req.name}</p>
                  <p className="text-[10px] font-mono text-slate-500">{req.friendCode}</p>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
                Pending
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Accepted Friends Live List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
            Accepted Friends ({sortedFriends.length})
          </h3>
        </div>

        {sortedFriends.length === 0 ? (
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-6 text-center space-y-1.5">
            <p className="text-sm font-bold text-slate-300">No accepted friends yet</p>
            <p className="text-xs text-slate-500">
              Share your Friend Code or send a request above to track trusted friends live whenever TripSync is active.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {sortedFriends.map((friend) => {
              const distText =
                friend.theyShareWithMe && userLocation && friend.lat != null && friend.lng != null
                  ? (() => {
                      const m = getDistanceKm(userLocation.lat, userLocation.lng, friend.lat, friend.lng) * 1000;
                      return m < 1000 ? `${Math.round(m)} m away` : `${(m / 1000).toFixed(1)} km away`;
                    })()
                  : null;

              const activityLabel = !friend.theyShareWithMe
                ? 'Sharing paused by friend'
                : friend.activityMode === 'group_trip'
                  ? `Group Trip${friend.tripName ? `: ${friend.tripName}` : ''}${friend.destinationName ? ` -> ${friend.destinationName}` : ''}`
                  : friend.activityMode === 'travel' && friend.destinationName
                    ? `Traveling to ${friend.destinationName}`
                    : friend.isOnline
                      ? 'Online • Live in TripSync'
                      : formatLastSeen(friend.lastUpdated);

              const hasLocation = friend.theyShareWithMe && friend.lat != null && friend.lng != null;

              return (
                <div
                  key={friend.friendId}
                  className="bg-slate-900/95 border border-slate-800 rounded-2xl p-3.5 shadow-lg space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        <img
                          src={friend.avatar}
                          alt={friend.name}
                          className={`w-11 h-11 rounded-full object-cover bg-slate-950 border-2 ${
                            friend.theyShareWithMe && friend.isOnline
                              ? 'border-emerald-400'
                              : 'border-slate-600'
                          }`}
                        />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-slate-900 ${
                            friend.theyShareWithMe && friend.isOnline ? 'bg-emerald-500' : 'bg-slate-500'
                          }`}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-white truncate">{friend.name}</span>
                          {friend.friendCode && (
                            <span className="text-[10px] font-mono text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded shrink-0">
                              {friend.friendCode}
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-xs mt-0.5 truncate flex items-center gap-1 ${
                            friend.activityMode === 'travel' || friend.activityMode === 'group_trip'
                              ? 'text-cyan-300 font-semibold'
                              : friend.theyShareWithMe && friend.isOnline
                                ? 'text-emerald-400 font-semibold'
                                : 'text-slate-400'
                          }`}
                        >
                          {(friend.activityMode === 'travel' || friend.activityMode === 'group_trip') && (
                            <Navigation className="w-3 h-3 shrink-0" />
                          )}
                          <span className="truncate">{activityLabel}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {hasLocation && (
                        <button
                          type="button"
                          onClick={() => onLocateFriend(friend)}
                          className="w-8 h-8 rounded-full bg-cyan-600 hover:bg-cyan-500 text-white flex items-center justify-center shadow transition-all active:scale-90"
                          title="Locate on Map"
                          aria-label={`Locate ${friend.name} on map`}
                        >
                          <MapPin className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onCallFriend(friend, 'voice')}
                        className="w-8 h-8 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow transition-all active:scale-90"
                        title="Voice Call"
                        aria-label={`Voice call ${friend.name}`}
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onCallFriend(friend, 'video')}
                        className="w-8 h-8 rounded-full bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center shadow transition-all active:scale-90"
                        title="Video Call"
                        aria-label={`Video call ${friend.name}`}
                      >
                        <Video className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
                    <div className="flex items-center gap-2 min-w-0">
                      {hasLocation && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 font-bold text-amber-300">
                          {Math.round(friend.speed)} km/h
                        </span>
                      )}
                      {distText && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 font-semibold text-cyan-300 truncate">
                          {distText}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleShare(friend.friendId, !friend.iShareWithThem)}
                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold flex items-center gap-1 border transition-colors ${
                          friend.iShareWithThem
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
                        }`}
                        title={friend.iShareWithThem ? 'Pause sharing my location' : 'Resume sharing my location'}
                      >
                        {friend.iShareWithThem ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        <span>{friend.iShareWithThem ? 'Sharing' : 'Paused'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Remove ${friend.name} from Friends?`)) {
                            onRemoveFriend(friend.friendId);
                          }
                        }}
                        className="w-7 h-7 rounded-full bg-slate-800 hover:bg-rose-600/80 text-slate-400 hover:text-white border border-slate-700 flex items-center justify-center transition-colors"
                        title="Remove Friend"
                        aria-label={`Remove ${friend.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  QrCode,
  ScanLine,
  Upload,
  Share2,
  MapPin,
  BarChart3,
  X,
  Trash2,
  RefreshCw,
  LogOut,
  Phone,
  Video,
  CheckCircle2,
  History,
  ChevronDown,
  ChevronUp,
  Clock,
  Route,
  Receipt,
  MoreVertical,
  RotateCcw,
  Map as MapIcon,
  ShieldAlert,
  ArrowLeft,
  Download,
  Radio,
  CalendarDays,
  Globe2
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { Share } from '@capacitor/share';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import { Trip, TripMember, MeetingPoint, TripHistoryItem, PitStopAlert, PitStopType } from '../types';
import { getDistanceKm } from '../utils/geo';
import { LocationPickerModal } from './LocationPickerModal';
import { LocationSearchField } from './LocationSearchField';
import { useBackHandler } from '../utils/backNavigation';
import { sortTripMembers } from '../utils/memberOrder';
import { saveQrImageToDevice } from '../utils/gps';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const test = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else if (!current) {
      let clipped = words[i];
      while (clipped.length > 1 && ctx.measureText(`${clipped}...`).width > maxWidth) {
        clipped = clipped.slice(0, -1);
      }
      lines.push(`${clipped}...`);
      if (lines.length >= maxLines) return lines;
      current = '';
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        let last = lines[lines.length - 1];
        while (last.length > 1 && ctx.measureText(`${last}...`).width > maxWidth) {
          last = last.slice(0, -1);
        }
        lines[lines.length - 1] = `${last}...`;
        return lines;
      }
      current = words[i];
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

/** Composes a crisp downloadable PNG card containing Trip Name + Short Detail above the scannable QR code. */
async function buildTripQrPosterDataUrl(
  trip: Trip,
  memberCount: number,
  qrSrc: string
): Promise<string> {
  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = qrSrc;
  });

  const width = 900;
  const padX = 56;
  const innerW = width - padX * 2;
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return qrSrc;

  mCtx.font = '800 42px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const titleLines = wrapCanvasText(mCtx, trip.name || 'Group Trip', innerW - 210, 2);

  const cleanStart = (trip.start_location || '').trim();
  const cleanDest = (trip.destination || '').trim();
  const routeSummary =
    cleanStart &&
    cleanDest &&
    cleanStart.toLowerCase() !== cleanDest.toLowerCase() &&
    cleanStart.toLowerCase() !== 'current location'
      ? `${cleanStart}  ->  ${cleanDest}`
      : cleanDest || cleanStart || 'Group Route';

  mCtx.font = '600 25px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const routeLines = wrapCanvasText(mCtx, routeSummary, innerW - 36, 2);

  const cleanDesc = (trip.description || '').trim();
  mCtx.font = '500 21px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const descLines = cleanDesc ? wrapCanvasText(mCtx, cleanDesc, innerW - 36, 1) : [];

  const titleH = Math.max(1, titleLines.length) * 50;
  const routeH = Math.max(1, routeLines.length) * 34;
  const descH = descLines.length > 0 ? descLines.length * 30 + 6 : 0;
  const qrBoxSize = 540;
  const height = 56 + 52 + 22 + titleH + 16 + routeH + 34 + descH + 30 + qrBoxSize + 106;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return qrSrc;

  // Background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#0f172a');
  bgGrad.addColorStop(0.55, '#1e1b4b');
  bgGrad.addColorStop(1, '#0f172a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Outer subtle border card
  drawRoundedRect(ctx, 20, 20, width - 40, height - 40, 38);
  ctx.strokeStyle = 'rgba(129, 140, 248, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();

  let y = 58;

  // Top brand pill + CODE badge
  ctx.fillStyle = 'rgba(99, 102, 241, 0.22)';
  drawRoundedRect(ctx, padX, y, 250, 42, 21);
  ctx.fill();
  ctx.font = '800 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#a5b4fc';
  ctx.textBaseline = 'middle';
  ctx.fillText('TRIPSYNC  •  GROUP INVITE', padX + 18, y + 22);

  // Code box on right
  const codeBoxW = 176;
  const codeBoxH = 74;
  const codeBoxX = width - padX - codeBoxW;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
  drawRoundedRect(ctx, codeBoxX, y - 2, codeBoxW, codeBoxH, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.font = '800 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('TRIP CODE', codeBoxX + codeBoxW / 2, y + 20);
  ctx.font = '900 28px monospace';
  ctx.fillStyle = '#a5b4fc';
  ctx.fillText((trip.trip_code || '').toUpperCase(), codeBoxX + codeBoxW / 2, y + 48);
  ctx.textAlign = 'left';

  y += 66;

  // Trip Name
  ctx.font = '800 42px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'top';
  for (const line of titleLines) {
    ctx.fillText(line, padX, y);
    y += 50;
  }

  y += 14;

  // Trip Short Detail box (Destination / Route + Members + optional note)
  const detailBoxH = 22 + routeH + 34 + descH;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  drawRoundedRect(ctx, padX, y, innerW, detailBoxH, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let dy = y + 14;
  ctx.font = '600 25px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#e0e7ff';
  for (const line of routeLines) {
    ctx.fillText(line, padX + 18, dy);
    dy += 34;
  }

  dy += 4;
  ctx.font = '700 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#34d399';
  const countLabel = `${Math.max(1, memberCount)} ${memberCount === 1 ? 'Member' : 'Members'}`;
  ctx.fillText(`${countLabel}   •   Max ${trip.max_members || 15}   •   Tap Scan & Join in TripSync`, padX + 18, dy);
  dy += 30;

  if (descLines.length > 0) {
    ctx.font = '500 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    for (const line of descLines) {
      ctx.fillText(line, padX + 18, dy);
      dy += 28;
    }
  }

  y += detailBoxH + 30;

  // Centered white high-contrast QR container with generous quiet zone
  const qrBoxX = (width - qrBoxSize) / 2;
  ctx.fillStyle = '#ffffff';
  drawRoundedRect(ctx, qrBoxX, y, qrBoxSize, qrBoxSize, 30);
  ctx.fill();

  const qrDrawPad = 24;
  const qrDrawSize = qrBoxSize - qrDrawPad * 2;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrImg, qrBoxX + qrDrawPad, y + qrDrawPad, qrDrawSize, qrDrawSize);

  y += qrBoxSize + 24;

  // Bottom instruction line
  ctx.textAlign = 'center';
  ctx.font = '600 21px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('Scan with TripSync or upload this image to join automatically', width / 2, y);

  return canvas.toDataURL('image/png');
}

interface GroupDashboardProps {
  activeTrip: Trip | null;
  userTrips?: (Trip & { role?: string; member_count?: number })[];
  tripHistory?: TripHistoryItem[];
  members: TripMember[];
  currentUserId?: string;
  meetingPoints: MeetingPoint[];
  userLocation?: { lat: number; lng: number } | null;
  convoyLimitKm?: number;
  onChangeConvoyLimit?: (km: number) => void;
  activePitStop?: PitStopAlert | null;
  onSendPitStop?: (type: PitStopType) => void;
  onClearPitStop?: () => void;
  onLocateMember?: (lat: number, lng: number, name?: string) => void;
  onViewTripRoute?: (trip: Trip) => void;
  onCreateTrip: (data: any) => void;
  onJoinTrip: (code: string) => void;
  onScannedInvite?: (rawText: string) => void;
  onSelectTrip?: (tripId: string) => void;
  onDeleteTrip?: (tripId: string) => void;
  onLeaveTrip?: (tripId: string) => void;
  onFinishTrip?: (tripId: string) => void;
  onDeleteHistory?: (historyId: string) => void;
  onStartTripAgain?: (item: TripHistoryItem) => void;
  onRefreshTrip?: () => void;
  onCallMember?: (member: TripMember, callType: 'voice' | 'video') => void;
  onAcceptMeetingPoint: (mp: MeetingPoint) => void;
  onFindMeetingPoints?: () => void;
  onOpenAnalytics?: () => void;
  hasActiveLiveShare?: boolean;
  onOpenLiveShare?: () => void;
  itineraryCount?: number;
  packingDoneCount?: number;
  packingTotalCount?: number;
  onOpenPlanner?: () => void;
  onOpenPassport?: () => void;
  onOpenSOS?: () => void;
  onPinPickerOpenChange?: (open: boolean) => void;
}

export const GroupDashboard: React.FC<GroupDashboardProps> = ({
  activeTrip,
  userTrips = [],
  tripHistory = [],
  members,
  currentUserId,
  meetingPoints,
  userLocation,
  convoyLimitKm = 1,
  onChangeConvoyLimit,
  activePitStop,
  onSendPitStop,
  onClearPitStop,
  onLocateMember,
  onViewTripRoute,
  onCreateTrip,
  onJoinTrip,
  onScannedInvite,
  onSelectTrip,
  onDeleteTrip,
  onLeaveTrip,
  onFinishTrip,
  onDeleteHistory,
  onStartTripAgain,
  onRefreshTrip,
  onCallMember,
  onOpenAnalytics,
  hasActiveLiveShare = false,
  onOpenLiveShare,
  itineraryCount = 0,
  packingDoneCount = 0,
  packingTotalCount = 0,
  onOpenPlanner,
  onOpenPassport,
  onPinPickerOpenChange
}) => {
  const [subPage, setSubPage] = useState<'main' | 'create' | 'join' | 'qr'>('main');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrSavedNote, setQrSavedNote] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scannerHandledRef = useRef(false);
  const scannerRegionId = 'tripsync-qr-reader';
  const fileScannerRegionId = 'tripsync-qr-file-reader';

  const [tripForm, setTripForm] = useState<{
    name: string;
    destination: string;
    destLat?: number;
    destLng?: number;
    description: string;
    maxMembers: number;
  }>({
    name: '',
    destination: '',
    description: '',
    maxMembers: 10
  });
  const [showDestPicker, setShowDestPicker] = useState(false);

  useEffect(() => {
    const open = subPage === 'create' && showDestPicker;
    onPinPickerOpenChange?.(open);
    return () => {
      onPinPickerOpenChange?.(false);
    };
  }, [subPage, showDestPicker, onPinPickerOpenChange]);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [openHistoryMenuId, setOpenHistoryMenuId] = useState<string | null>(null);
  const [expandStartLoc, setExpandStartLoc] = useState(false);
  const [expandDestLoc, setExpandDestLoc] = useState(false);
  const [showTripMenu, setShowTripMenu] = useState(false);
  const [showConvoyDropdown, setShowConvoyDropdown] = useState(false);
  const [showMembersDropdown, setShowMembersDropdown] = useState(true);

  useEffect(() => {
    setExpandStartLoc(false);
    setExpandDestLoc(false);
    setShowTripMenu(false);
  }, [activeTrip?.id]);

  useEffect(() => {
    if (!showTripMenu) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-trip-menu-root]')) {
        setShowTripMenu(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [showTripMenu]);

  const getShortLocation = (full?: string | null, fallback = 'Not set') => {
    if (!full || !full.trim()) return fallback;
    const first = full.split(',')[0].trim();
    return first || full.trim();
  };

  const hasLongerAddress = (full?: string | null) => {
    if (!full || !full.trim()) return false;
    return full.trim().length > getShortLocation(full).length + 2;
  };

  useEffect(() => {
    if (!openHistoryMenuId) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-history-menu-root]')) {
        setOpenHistoryMenuId(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [openHistoryMenuId]);

  const [joinCodeInput, setJoinCodeInput] = useState('');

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
  };

  // Android back button stack
  useBackHandler(showTripMenu, () => setShowTripMenu(false), 91);
  useBackHandler(Boolean(openHistoryMenuId), () => setOpenHistoryMenuId(null), 90);
  useBackHandler(
    subPage === 'join' && isScanning,
    () => {
      stopCameraScanner().finally(() => {
        setIsScanning(false);
        setScanError('');
        setSubPage('main');
      });
    },
    86
  );
  useBackHandler(showDestPicker, () => setShowDestPicker(false), 85);
  useBackHandler(subPage !== 'main', () => setSubPage('main'), 60);
  useBackHandler(Boolean(expandedHistoryId), () => setExpandedHistoryId(null), 58);

  const handleDecodedQr = async (decodedText: string) => {
    if (scannerHandledRef.current) return;
    scannerHandledRef.current = true;
    await stopCameraScanner();
    setIsScanning(false);
    setScanError('');
    setSubPage('main');

    if (onScannedInvite) {
      onScannedInvite(decodedText);
    } else {
      onJoinTrip(decodedText);
    }
  };

  const handleOpenScanner = async () => {
    setScanError('');
    scannerHandledRef.current = false;
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await Camera.requestPermissions({ permissions: ['camera'] });
        if (perm.camera === 'denied') {
          setScanError('Camera permission denied. Allow camera in Settings or upload a QR image.');
          return;
        }
      } catch {}
    }
    setIsScanning(true);
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      await handleDecodedQr(decoded);
    } catch {
      setScanError('Could not read a TripSync QR code from that image.');
    }
  };

  useEffect(() => {
    if (subPage !== 'join' || !isScanning) {
      stopCameraScanner();
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      try {
        const scanner = new Html5Qrcode(scannerRegionId, false);
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 210, height: 210 } },
          (decodedText) => {
            handleDecodedQr(decodedText);
          },
          () => {}
        );
      } catch (err: any) {
        if (!cancelled) {
          setScanError(
            err?.message || 'Unable to start camera scanner. Try uploading a QR screenshot below.'
          );
          setIsScanning(false);
        }
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopCameraScanner();
    };
  }, [subPage, isScanning]);

  const getTripDeepLink = (trip: Trip) => {
    const params = new URLSearchParams({
      code: trip.trip_code,
      name: trip.name,
      start: trip.start_location || '',
      dest: trip.destination || '',
      dlat: String(trip.dest_lat || 11.9416),
      dlng: String(trip.dest_lng || 79.8083)
    });
    return `tripsync://join?${params.toString()}`;
  };

  const getTripWebUrl = (trip: Trip) => {
    const base =
      typeof window !== 'undefined' &&
      window.location.origin.startsWith('http') &&
      !window.location.origin.includes('localhost')
        ? window.location.origin
        : 'https://tripsync-5z4z.onrender.com';
    const params = new URLSearchParams({
      join: trip.trip_code,
      name: trip.name,
      start: trip.start_location || '',
      dest: trip.destination || '',
      dlat: String(trip.dest_lat || 11.9416),
      dlng: String(trip.dest_lng || 79.8083)
    });
    return `${base}/?${params.toString()}`;
  };

  useEffect(() => {
    if (subPage === 'qr' && activeTrip?.trip_code) {
      const deepLink = getTripDeepLink(activeTrip);
      QRCode.toDataURL(deepLink, { width: 260, margin: 2 })
        .then(setQrDataUrl)
        .catch(() => setQrDataUrl(''));
    }
  }, [subPage, activeTrip?.trip_code, activeTrip?.name]);

  const handleShareTrip = async () => {
    if (!activeTrip) return;
    const deepLink = getTripDeepLink(activeTrip);
    const webUrl = getTripWebUrl(activeTrip);
    const shareMessage = `Join my TripSync group trip "${activeTrip.name}" (${activeTrip.start_location} -> ${activeTrip.destination})!\n\nOpen in TripSync App: ${deepLink}\nWeb Link: ${webUrl}\nTrip Code: ${activeTrip.trip_code}`;

    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({
          title: `Join ${activeTrip.name} on TripSync`,
          text: shareMessage,
          dialogTitle: 'Share Trip Invite'
        });
      } catch (err: any) {
        if (err?.message && !String(err.message).toLowerCase().includes('cancel')) {
          try {
            await navigator.clipboard.writeText(shareMessage);
            alert('Trip invite copied!');
          } catch {}
        }
      }
      return;
    }

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join ${activeTrip.name} on TripSync`,
          text: shareMessage,
          url: webUrl
        });
        return;
      } catch {}
    }

    try {
      await navigator.clipboard.writeText(shareMessage);
      alert('Trip invite link copied! Paste in WhatsApp, Instagram, or Messages to share.');
    } catch {}
  };

  const currentMember = members.find((m) => m.id === currentUserId);
  const isAdmin = currentMember
    ? currentMember.role === 'admin'
    : activeTrip
      ? activeTrip.owner_id === currentUserId
      : false;

  const getMemberDistanceInfo = (member: TripMember) => {
    if (member.lat == null || member.lng == null) {
      return {
        distLabel: 'GPS waiting',
        etaLabel: member.id === currentUserId ? 'Turn on GPS' : 'Location pending'
      };
    }
    if (member.id === currentUserId) {
      return {
        distLabel: 'You (Active)',
        etaLabel: `${member.lat.toFixed(4)}, ${member.lng.toFixed(4)}`
      };
    }
    if (!userLocation) {
      return {
        distLabel: 'Live GPS',
        etaLabel: `${member.lat.toFixed(4)}, ${member.lng.toFixed(4)}`
      };
    }
    const dist = Math.round(getDistanceKm(userLocation.lat, userLocation.lng, member.lat, member.lng) * 10) / 10;
    const eta = Math.max(1, Math.round((dist / 45) * 60));
    return { distLabel: `${dist} km away`, etaLabel: `ETA: ${eta} mins` };
  };

  const openCreatePage = () => {
    setIsScanning(false);
    setScanError('');
    setSubPage('create');
  };

  const openJoinPage = () => {
    setScanError('');
    setSubPage('join');
    void handleOpenScanner();
  };

  if (subPage === 'create' && showDestPicker) {
    return (
      <LocationPickerModal
        isOpen={true}
        title="Pin Destination Location"
        initialLocation={
          tripForm.destLat != null && tripForm.destLng != null
            ? { lat: tripForm.destLat, lng: tripForm.destLng }
            : userLocation || null
        }
        onClose={() => setShowDestPicker(false)}
        onConfirm={(picked) => {
          setTripForm((prev) => ({
            ...prev,
            destination: picked.name,
            destLat: picked.lat,
            destLng: picked.lng
          }));
          setShowDestPicker(false);
        }}
      />
    );
  }

  if (subPage === 'create') {
    return (
      <div className="p-4 pb-24 max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-white">Create Group Trip</h2>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1.5">Trip Name</label>
            <input
              type="text"
              placeholder="e.g. Pondicherry Weekend Coastal Run"
              value={tripForm.name}
              onChange={(e) => setTripForm({ ...tripForm, name: e.target.value })}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="relative z-10">
            <LocationSearchField
              label="Destination"
              placeholder="Search place"
              value={tripForm.destination}
              hasPinnedCoords={tripForm.destLat != null && tripForm.destLng != null}
              userLocation={userLocation}
              onChangeText={(text) =>
                setTripForm((prev) => ({
                  ...prev,
                  destination: text,
                  destLat: undefined,
                  destLng: undefined
                }))
              }
              onSelectLocation={(loc) =>
                setTripForm((prev) => ({
                  ...prev,
                  destination: loc.name,
                  destLat: loc.lat,
                  destLng: loc.lng
                }))
              }
              onOpenMapPicker={() => setShowDestPicker(true)}
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setSubPage('main')}
              className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (!tripForm.name.trim() || !tripForm.destination.trim()) {
                  alert('Please enter Trip Name and Destination.');
                  return;
                }
                onCreateTrip({
                  ...tripForm,
                  dateTime: new Date().toISOString(),
                  tripType: 'road_trip'
                });
                setSubPage('main');
                setTripForm({
                  name: '',
                  destination: '',
                  description: '',
                  maxMembers: 10
                });
              }}
              className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-bold shadow-lg"
            >
              Create Group Trip
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (subPage === 'qr' && activeTrip) {
    const handleDownloadQr = async () => {
      if (!qrDataUrl) return;
      const fileName = `TripSync-${activeTrip.trip_code}-QR.png`;
      try {
        const highResQr = await QRCode.toDataURL(getTripDeepLink(activeTrip), {
          width: 520,
          margin: 2
        }).catch(() => qrDataUrl);
        const posterDataUrl = await buildTripQrPosterDataUrl(activeTrip, members.length, highResQr).catch(
          () => highResQr
        );

        if (Capacitor.isNativePlatform()) {
          const saved = await saveQrImageToDevice(posterDataUrl, fileName);
          if (saved?.saved) {
            setQrSavedNote('Saved to Gallery (Pictures/TripSync)');
            setTimeout(() => setQrSavedNote(''), 3000);
            return;
          }
        }

        const res = await fetch(posterDataUrl);
        const blob = await res.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
        setQrSavedNote('QR Code downloaded');
        setTimeout(() => setQrSavedNote(''), 3000);
      } catch {
        try {
          const a = document.createElement('a');
          a.href = qrDataUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } catch {
          alert('Unable to save QR Code image.');
        }
      }
    };

    return (
      <div className="p-3.5 max-w-md mx-auto flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-white truncate">Scan QR to Join Trip</h2>
          <button
            type="button"
            onClick={handleDownloadQr}
            disabled={!qrDataUrl}
            className="w-9 h-9 rounded-full bg-slate-800/90 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-slate-700 flex items-center justify-center transition-all active:scale-95 shrink-0 disabled:opacity-40"
            title="Download QR Code"
            aria-label="Download QR Code"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-4 shadow-2xl">
          <div className="flex items-center justify-between gap-3 text-left">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white truncate">{activeTrip.name}</p>
              {(activeTrip.destination || activeTrip.start_location) && (
                <p className="text-[11px] font-medium text-indigo-300 truncate mt-0.5">
                  {activeTrip.destination || activeTrip.start_location} • {members.length}{' '}
                  {members.length === 1 ? 'Member' : 'Members'}
                </p>
              )}
              <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                Scan to open TripSync &amp; join automatically.
              </p>
            </div>
            <div className="bg-slate-950/80 border border-indigo-500/35 rounded-xl px-3 py-1.5 text-center shrink-0">
              <span className="text-[9px] text-slate-400 block font-bold tracking-widest leading-none">CODE</span>
              <span className="text-sm font-mono font-black text-indigo-300 tracking-wider leading-tight block mt-0.5">
                {activeTrip.trip_code}
              </span>
            </div>
          </div>

          {qrDataUrl && (
            <div className="my-5 flex justify-center">
              <img
                src={qrDataUrl}
                alt="Trip Join QR Code"
                className="w-48 h-48 sm:w-52 sm:h-52 rounded-2xl border-4 border-white shadow-xl object-contain"
              />
            </div>
          )}

          {qrSavedNote && (
            <p className="mb-3 text-center text-[11px] font-bold text-emerald-400">
              ✓ {qrSavedNote}
            </p>
          )}

          <button
            type="button"
            onClick={handleShareTrip}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-full text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-95"
          >
            <Share2 className="w-4 h-4" />
            <span>Share</span>
          </button>
        </div>
      </div>
    );
  }

  if (subPage === 'join') {
    return (
      <div className="p-4 pb-24 max-w-xl mx-auto space-y-5">
        <div id={fileScannerRegionId} className="hidden" />
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleScanImageFile}
          className="hidden"
        />

        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-white">Join Group Trip</h2>
          <button
            type="button"
            onClick={() => {
              if (isScanning) {
                setIsScanning(false);
              } else {
                handleOpenScanner();
              }
            }}
            className={`px-3.5 py-2 rounded-full text-xs font-bold border flex items-center gap-1.5 transition-colors ${
              isScanning
                ? 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                : 'bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border-emerald-500/40'
            }`}
          >
            {!isScanning && <ScanLine className="w-3.5 h-3.5" />}
            <span>{isScanning ? 'Type Code' : 'Scan'}</span>
          </button>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl">
          {isScanning ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-300">
                Point your camera at a friend&apos;s TripSync QR code to open and accept the group trip.
              </p>
              <div
                id={scannerRegionId}
                className="w-full min-h-[260px] rounded-xl overflow-hidden bg-black border border-slate-700"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3.5 px-5 bg-gradient-to-r from-indigo-600 via-indigo-500 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white rounded-full text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/30 border border-indigo-400/40 transition-all active:scale-95"
              >
                <Upload className="w-4 h-4" />
                <span>Upload Image</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-slate-400">
                Enter the 6-character trip code shared by the trip admin, or tap{' '}
                <strong className="text-emerald-400">Scan</strong> at the top right.
              </p>
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1.5">Trip Code</label>
                <input
                  type="text"
                  placeholder="- - - - - -"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3.5 text-center text-2xl font-mono font-black text-indigo-400 tracking-widest focus:outline-none focus:border-indigo-500"
                />
              </div>

              {scanError && (
                <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-3 text-xs text-rose-300 space-y-2">
                  <p>{scanError}</p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-4 h-4" /> Pick QR Image Instead
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 border border-slate-700"
                >
                  <Upload className="w-4 h-4" /> Upload QR Image
                </button>
                <div className="flex gap-2.5 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsScanning(false);
                      setScanError('');
                      setSubPage('main');
                    }}
                    className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!joinCodeInput.trim()) {
                        alert('Please enter a Trip Code or scan QR.');
                        return;
                      }
                      onJoinTrip(joinCodeInput);
                      setJoinCodeInput('');
                      setSubPage('main');
                    }}
                    className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-bold shadow-lg"
                  >
                    Join Group Trip
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 max-w-5xl mx-auto space-y-6">
      {/* Legacy multiple-trip switcher (only shown if >1 active trip exists; creation/joining disabled while active) */}
      {userTrips.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          {userTrips.map((t) => {
            const isCurrent = activeTrip?.id === t.id;
            return (
              <button
                key={t.id}
                onClick={() => onSelectTrip?.(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all shrink-0 ${
                  isCurrent
                    ? 'bg-indigo-600 text-white border-indigo-400 shadow'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                {t.name} <span className="font-mono opacity-75">({t.trip_code})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Active Trip Info & Sharing Controls */}
      {activeTrip ? (() => {
        const startFull = activeTrip.start_location || 'Current Location';
        const destFull = activeTrip.destination || 'Destination';
        const startShort = getShortLocation(startFull, 'Current Location');
        const destShort = getShortLocation(destFull, 'Destination');
        const startCanExpand = hasLongerAddress(startFull);
        const destCanExpand = hasLongerAddress(destFull);
        const startLat = activeTrip.start_lat ?? userLocation?.lat;
        const startLng = activeTrip.start_lng ?? userLocation?.lng;

        return (
          <div className="rounded-3xl bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-indigo-500/25 shadow-2xl shadow-indigo-950/40 overflow-hidden">
            {/* Gradient Header Band */}
            <div className="bg-gradient-to-r from-indigo-600/20 via-purple-600/15 to-emerald-500/15 border-b border-slate-800/80 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-xl sm:text-2xl font-black text-white leading-tight break-words">
                    {activeTrip.name}
                  </h3>
                </div>

                {/* Trip Code Pill + View Map Button + 3-Dot Dropdown */}
                <div className="flex items-start gap-2 shrink-0">
                  <div className="flex flex-col items-stretch gap-1.5">
                    <div className="bg-slate-950/80 border border-indigo-500/35 px-3 py-1.5 rounded-2xl text-center shadow-inner">
                      <span className="text-[9px] text-slate-400 block font-bold tracking-widest">CODE</span>
                      <span className="font-mono text-sm sm:text-base font-black text-indigo-300 tracking-wider">
                        {activeTrip.trip_code}
                      </span>
                    </div>
                    {onViewTripRoute && activeTrip.dest_lat != null && activeTrip.dest_lng != null && (
                      <button
                        type="button"
                        onClick={() => onViewTripRoute(activeTrip)}
                        className="px-2.5 py-1.5 rounded-full bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center gap-1 shadow-md shadow-indigo-950/60 transition-all active:scale-95 whitespace-nowrap"
                      >
                        <MapIcon className="w-3 h-3 shrink-0" />
                        <span>View Map</span>
                      </button>
                    )}
                  </div>

                  <div className="relative" data-trip-menu-root>
                    <button
                      type="button"
                      onClick={() => setShowTripMenu((v) => !v)}
                      className="w-9 h-9 rounded-full bg-slate-900/80 hover:bg-slate-800 text-slate-200 border border-slate-700/80 flex items-center justify-center transition-colors"
                      title="Trip Options"
                      aria-label="Trip Options"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {showTripMenu && (
                      <div
                        className="absolute right-0 mt-1.5 w-48 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl z-30 py-1.5 overflow-hidden"
                        style={{ backgroundColor: '#0f172a' }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setShowTripMenu(false);
                            setSubPage('qr');
                          }}
                          className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center gap-2.5"
                        >
                          <QrCode className="w-4 h-4 text-emerald-400" />
                          <span>Show QR Code</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowTripMenu(false);
                            handleShareTrip();
                          }}
                          className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center gap-2.5"
                        >
                          <Share2 className="w-4 h-4 text-indigo-400" />
                          <span>Share Trip Link</span>
                        </button>
                        {onOpenLiveShare && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTripMenu(false);
                              onOpenLiveShare();
                            }}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/15 flex items-center gap-2.5"
                          >
                            <Radio className={`w-4 h-4 text-emerald-400 ${hasActiveLiveShare ? 'animate-pulse' : ''}`} />
                            <span>{hasActiveLiveShare ? 'Live Browser Link (Active)' : 'Live Browser Link'}</span>
                          </button>
                        )}
                        {onOpenAnalytics && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTripMenu(false);
                              onOpenAnalytics();
                            }}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center gap-2.5"
                          >
                            <BarChart3 className="w-4 h-4 text-cyan-400" />
                            <span>Trip Analytics</span>
                          </button>
                        )}
                        {onRefreshTrip && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTripMenu(false);
                              onRefreshTrip();
                            }}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 flex items-center gap-2.5"
                          >
                            <RefreshCw className="w-4 h-4 text-sky-400" />
                            <span>Sync Group</span>
                          </button>
                        )}
                        {onFinishTrip && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTripMenu(false);
                              if (
                                window.confirm(
                                  `Finish "${activeTrip.name}"? Full trip details will be saved to your Trip History and you will leave this group trip so you can create or join a new one.`
                                )
                              ) {
                                onFinishTrip(activeTrip.id);
                              }
                            }}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/15 flex items-center gap-2.5"
                          >
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            <span>Finish Trip</span>
                          </button>
                        )}
                        {(onLeaveTrip || (onDeleteTrip && isAdmin)) && (
                          <div className="my-1 border-t border-slate-800" />
                        )}
                        {onLeaveTrip && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTripMenu(false);
                              if (window.confirm(`Leave "${activeTrip.name}" group trip?`)) {
                                onLeaveTrip(activeTrip.id);
                              }
                            }}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-amber-300 hover:bg-amber-600/15 flex items-center gap-2.5"
                          >
                            <LogOut className="w-4 h-4" />
                            <span>Leave Trip</span>
                          </button>
                        )}
                        {onDeleteTrip && isAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowTripMenu(false);
                              if (window.confirm(`Delete "${activeTrip.name}" for all group members?`)) {
                                onDeleteTrip(activeTrip.id);
                              }
                            }}
                            className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-rose-400 hover:bg-rose-600/15 flex items-center gap-2.5"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Delete Trip</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Card Body */}
            <div className="p-4 sm:p-5 space-y-3.5">
              {/* Side-by-Side Start & Destination Row with Individual Map Icons */}
              <div className="grid grid-cols-2 gap-2.5">
                {/* Start Location Card */}
                <div className="min-w-0 bg-slate-950/70 border border-slate-800/90 rounded-2xl p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => setExpandStartLoc((v) => !v)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left group"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-400 ring-2 ring-sky-500/25 shrink-0" />
                      <span className="text-[10px] font-bold tracking-wider uppercase text-sky-400 truncate">
                        Start
                      </span>
                      {startCanExpand && (
                        <span className="text-slate-500 shrink-0">
                          {expandStartLoc ? (
                            <ChevronUp className="w-3 h-3 text-sky-300" />
                          ) : (
                            <ChevronDown className="w-3 h-3 text-slate-400 group-hover:text-sky-300" />
                          )}
                        </span>
                      )}
                    </button>
                    {onLocateMember && startLat != null && startLng != null && (
                      <button
                        type="button"
                        onClick={() => onLocateMember(startLat, startLng, startShort)}
                        className="w-7 h-7 rounded-full bg-sky-500/15 hover:bg-sky-500 text-sky-300 hover:text-white border border-sky-500/35 flex items-center justify-center shrink-0 transition-all active:scale-95"
                        title="Show Start on Map"
                        aria-label="Show Start on Map"
                      >
                        <MapIcon className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandStartLoc((v) => !v)}
                    className="text-left min-w-0 w-full"
                  >
                    <p
                      className={`text-xs sm:text-sm font-bold text-slate-100 leading-snug ${
                        expandStartLoc ? 'whitespace-normal break-words' : 'truncate'
                      }`}
                    >
                      {expandStartLoc ? startFull : startShort}
                    </p>
                  </button>
                </div>

                {/* Destination Location Card */}
                <div className="min-w-0 bg-slate-950/70 border border-slate-800/90 rounded-2xl p-3 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => setExpandDestLoc((v) => !v)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left group"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-emerald-500/25 shrink-0" />
                      <span className="text-[10px] font-bold tracking-wider uppercase text-emerald-400 truncate">
                        Destination
                      </span>
                      {destCanExpand && (
                        <span className="text-slate-500 shrink-0">
                          {expandDestLoc ? (
                            <ChevronUp className="w-3 h-3 text-emerald-300" />
                          ) : (
                            <ChevronDown className="w-3 h-3 text-slate-400 group-hover:text-emerald-300" />
                          )}
                        </span>
                      )}
                    </button>
                    {onLocateMember && activeTrip.dest_lat != null && activeTrip.dest_lng != null && (
                      <button
                        type="button"
                        onClick={() => onLocateMember(activeTrip.dest_lat, activeTrip.dest_lng, destShort)}
                        className="w-7 h-7 rounded-full bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-white border border-emerald-500/35 flex items-center justify-center shrink-0 transition-all active:scale-95"
                        title="Show Destination on Map"
                        aria-label="Show Destination on Map"
                      >
                        <MapIcon className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandDestLoc((v) => !v)}
                    className="text-left min-w-0 w-full"
                  >
                    <p
                      className={`text-xs sm:text-sm font-bold text-white leading-snug ${
                        expandDestLoc ? 'whitespace-normal break-words' : 'truncate'
                      }`}
                    >
                      {expandDestLoc ? destFull : destShort}
                    </p>
                  </button>
                </div>
              </div>

              {/* Dropdown Accordion 1: Convoy Separation Guard & One-Tap Pit-Stop */}
              {(onChangeConvoyLimit || onSendPitStop) && (
                <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowConvoyDropdown((v) => !v)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-2 hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-full bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400 shrink-0">
                        <ShieldAlert className="w-4 h-4" />
                      </span>
                      <span className="text-xs font-bold text-slate-100 truncate">Convoy & Pit-Stop</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {convoyLimitKm > 0 ? `${convoyLimitKm} km` : 'Off'}
                      </span>
                      {showConvoyDropdown ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {showConvoyDropdown && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-800/80 space-y-3">
                      {onChangeConvoyLimit && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-400">Split Alert Limit</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {[
                              { val: 0, label: 'Off' },
                              { val: 0.5, label: '0.5 km' },
                              { val: 1, label: '1 km' },
                              { val: 2, label: '2 km' },
                              { val: 5, label: '5 km' }
                            ].map((opt) => (
                              <button
                                key={opt.val}
                                type="button"
                                onClick={() => onChangeConvoyLimit(opt.val)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                                  convoyLimitKm === opt.val
                                    ? 'bg-amber-600 border-amber-400 text-white'
                                    : 'bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {onSendPitStop && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-400">One-Tap Pit-Stop Alert</span>
                            {activePitStop && onClearPitStop && (
                              <button
                                type="button"
                                onClick={onClearPitStop}
                                className="text-[11px] font-semibold text-rose-400 hover:text-rose-300"
                              >
                                Clear Active
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {[
                              { type: 'fuel' as PitStopType, emoji: '⛽', label: 'Low Fuel' },
                              { type: 'food' as PitStopType, emoji: '🍽️', label: 'Food Break' },
                              { type: 'breakdown' as PitStopType, emoji: '🔧', label: 'Breakdown' },
                              { type: 'restroom' as PitStopType, emoji: '🚻', label: 'Restroom' }
                            ].map((btn) => (
                              <button
                                key={btn.type}
                                type="button"
                                onClick={() => onSendPitStop(btn.type)}
                                className="py-2 px-2.5 rounded-xl bg-slate-950 hover:bg-amber-600/25 border border-slate-700 hover:border-amber-500/60 text-xs font-bold text-slate-100 flex items-center justify-center gap-1.5 transition-colors"
                              >
                                <span>{btn.emoji}</span>
                                <span>{btn.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Dropdown Accordion 2: Group Members List */}
              <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-3.5 py-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMembersDropdown((v) => !v)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                  >
                    <span className="w-7 h-7 rounded-full bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center text-indigo-400 shrink-0">
                      <Users className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-bold text-slate-100 truncate">
                      Group Members ({members.length})
                    </span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onRefreshTrip && (
                      <button
                        type="button"
                        onClick={onRefreshTrip}
                        className="px-2 py-1 bg-slate-950 hover:bg-slate-800 text-indigo-300 border border-slate-700 rounded-lg text-[10px] font-semibold flex items-center gap-1"
                        title="Sync Members"
                      >
                        <RefreshCw className="w-3 h-3" /> Sync
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowMembersDropdown((v) => !v)}
                      className="p-1 text-slate-400 hover:text-white"
                      aria-label="Toggle Group Members"
                    >
                      {showMembersDropdown ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {showMembersDropdown && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-800/80">
                    {members.length === 0 ? (
                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 text-center text-xs text-slate-400">
                        No members joined yet. Share your Trip Code or QR to invite friends!
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {sortTripMembers(members, currentUserId).map((member) => {
                          const { distLabel, etaLabel } = getMemberDistanceInfo(member);
                          const memberIsAdmin = member.role === 'admin';
                          return (
                            <div
                              key={member.id}
                              className={`relative bg-slate-950/75 border-2 p-3 ${
                                memberIsAdmin ? 'pt-6' : ''
                              } rounded-xl flex items-center justify-between gap-2 transition-colors ${
                                member.is_online ? 'border-emerald-500' : 'border-rose-500'
                              }`}
                            >
                              {memberIsAdmin && (
                                <span className="absolute top-1.5 left-2 text-[8px] leading-none px-1.5 py-0.5 rounded bg-indigo-500/25 text-indigo-300 font-bold border border-indigo-500/40 tracking-wider">
                                  ADMIN
                                </span>
                              )}
                              <div className="flex items-center gap-3 min-w-0">
                                <img
                                  src={member.avatar}
                                  alt={member.name}
                                  className="w-10 h-10 rounded-full object-cover bg-slate-700 shrink-0"
                                />
                                <div className="min-w-0">
                                  <h5 className="text-sm font-bold text-white truncate">
                                    {member.name}
                                  </h5>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="text-right">
                                  <span className="text-xs font-bold text-emerald-400 block">{distLabel}</span>
                                  <span className="text-[10px] text-slate-400">{etaLabel}</span>
                                </div>
                                {onCallMember && member.id !== currentUserId && (
                                  <div className="flex items-center gap-1.5 pl-1">
                                    <button
                                      type="button"
                                      onClick={() => onCallMember(member, 'voice')}
                                      className="w-8 h-8 rounded-full bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 flex items-center justify-center transition-colors"
                                      title={`Voice Call ${member.name}`}
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onCallMember(member, 'video')}
                                      className="w-8 h-8 rounded-full bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 flex items-center justify-center transition-colors"
                                      title={`Video Call ${member.name}`}
                                    >
                                      <Video className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Multi-Day Trip Itinerary & Shared Packing Checklist Button Card */}
              {onOpenPlanner && (
                <button
                  type="button"
                  onClick={onOpenPlanner}
                  className="w-full bg-slate-900/80 hover:bg-slate-800/80 border border-slate-800 rounded-2xl px-3.5 py-3 flex items-center justify-between gap-2 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-300 shrink-0">
                      <CalendarDays className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-bold text-slate-100 truncate">
                      Multi-Day Itinerary &amp; Packing List
                    </span>
                  </div>
                  <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
                    {itineraryCount} plans · {packingDoneCount}/{packingTotalCount} packed
                  </span>
                </button>
              )}
            </div>
          </div>
        );
      })() : (
        <div className="bg-slate-900/90 border border-slate-800 p-12 rounded-2xl text-center space-y-4">
          <Users className="w-12 h-12 text-indigo-500 mx-auto animate-bounce" />
          <h3 className="text-xl font-bold text-white">No Active Trip Selected</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Create a new group trip or join an existing trip using a trip code shared by your friend.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={openCreatePage}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm rounded-xl shadow-lg"
            >
              Create Trip
            </button>
            <button
              onClick={openJoinPage}
              className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm rounded-xl border border-slate-700"
            >
              Join Trip
            </button>
            {onOpenPlanner && (
              <button
                type="button"
                onClick={onOpenPlanner}
                className="px-5 py-2.5 bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-200 font-bold text-sm rounded-xl border border-cyan-500/40 flex items-center gap-1.5"
              >
                <CalendarDays className="w-4 h-4" />
                <span>Plan Solo Itinerary &amp; Packing</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Finished Trip History */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-400" />
            <span>Trip History ({tripHistory.length})</span>
          </h4>
          {onOpenPassport && (
            <button
              type="button"
              onClick={onOpenPassport}
              className="px-3 py-1 rounded-full bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-[11px] font-extrabold flex items-center gap-1.5 transition-all active:scale-95"
            >
              <Globe2 className="w-3.5 h-3.5 text-cyan-300" />
              <span>Travel Passport</span>
            </button>
          )}
        </div>

        {tripHistory.length === 0 ? (
          <p className="text-xs text-slate-400 bg-slate-800/50 border border-slate-800 rounded-xl p-3">
            No completed trips yet. Tap <span className="text-emerald-400 font-semibold">Finish Trip</span> when your trip ends to save full trip details here and unlock creating or joining your next group trip.
          </p>
        ) : (
          <div className="space-y-3">
            {tripHistory.map((item) => {
              const isExpanded = expandedHistoryId === item.id;
              const isMenuOpen = openHistoryMenuId === item.id;
              const finishedLabel = item.finished_at
                ? new Date(item.finished_at).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  })
                : 'Completed';
              const createdLabel = item.created_at
                ? new Date(item.created_at).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short'
                  })
                : null;

              return (
                <div
                  key={item.id}
                  className="relative bg-slate-800/70 border border-slate-700/80 rounded-xl"
                >
                  {/* Summary Row: Trip Name, Members Count, Date, More Detail Button, Top-Right Three-Dot Menu */}
                  <div className="p-3.5 flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h5 className="text-sm font-bold text-white truncate">{item.trip_name}</h5>
                      <div className="flex items-center gap-3 text-[11px] text-slate-400 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-indigo-400" />
                          <span>{item.member_count} {item.member_count === 1 ? 'member' : 'members'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{finishedLabel}</span>
                        </span>
                      </div>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setExpandedHistoryId(isExpanded ? null : item.id)}
                          className="px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/40 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                        >
                          <span>{isExpanded ? 'Hide Detail' : 'More Detail'}</span>
                          {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* Top-Right Three-Dot Menu */}
                    <div className="relative shrink-0" data-history-menu-root="true">
                      <button
                        type="button"
                        onClick={() => setOpenHistoryMenuId(isMenuOpen ? null : item.id)}
                        className="w-8 h-8 rounded-full text-slate-400 hover:text-white hover:bg-slate-700/80 flex items-center justify-center transition-colors"
                        title="Trip History Options"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {isMenuOpen && (
                        <div className="absolute right-0 top-8 z-30 w-40 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenHistoryMenuId(null);
                              onStartTripAgain?.(item);
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-emerald-300 hover:bg-emerald-600/20 flex items-center gap-2 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Start Again</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenHistoryMenuId(null);
                              if (window.confirm(`Delete "${item.trip_name}" from Trip History?`)) {
                                onDeleteHistory?.(item.id);
                              }
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-rose-400 hover:bg-rose-600/20 flex items-center gap-2 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Expanded Full Details */}
                  {isExpanded && (
                    <div className="border-t border-slate-700/80 bg-slate-900/60 p-3.5 space-y-3 text-xs rounded-b-xl">
                      <div className="space-y-1.5">
                        <p className="text-xs text-slate-300 flex items-center gap-1 flex-wrap">
                          <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span>{item.start_location}</span> ➔{' '}
                          <span className="text-emerald-400 font-semibold">{item.destination}</span>
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-300">
                        <div>
                          <span className="text-slate-400">Trip Code:</span>{' '}
                          <span className="font-mono font-bold text-indigo-300">{item.trip_code}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Your Role:</span>{' '}
                          <span className="uppercase font-semibold text-emerald-300">{item.user_role}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">Trip Type:</span>{' '}
                          <span className="capitalize">{(item.trip_type || 'road_trip').replace('_', ' ')}</span>
                        </div>
                        {item.distance_km > 0 && (
                          <div className="flex items-center gap-1">
                            <Route className="w-3 h-3 text-indigo-400" />
                            <span className="text-slate-400">Distance:</span> {item.distance_km} km
                          </div>
                        )}
                        {createdLabel && (
                          <div>
                            <span className="text-slate-400">Started:</span> {createdLabel}
                          </div>
                        )}
                        <div>
                          <span className="text-slate-400">Finished:</span> {finishedLabel}
                        </div>
                        {item.start_lat != null && item.start_lng != null && (
                          <div>
                            <span className="text-slate-400">Start Coords:</span>{' '}
                            <span className="font-mono text-[10px]">
                              {Number(item.start_lat).toFixed(4)}, {Number(item.start_lng).toFixed(4)}
                            </span>
                          </div>
                        )}
                        {item.dest_lat != null && item.dest_lng != null && (
                          <div>
                            <span className="text-slate-400">Dest Coords:</span>{' '}
                            <span className="font-mono text-[10px]">
                              {Number(item.dest_lat).toFixed(4)}, {Number(item.dest_lng).toFixed(4)}
                            </span>
                          </div>
                        )}
                      </div>

                      {item.members && item.members.length > 0 && (
                        <div>
                          <span className="text-[11px] font-bold text-slate-300 block mb-1.5">
                            Group Members ({item.members.length})
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {item.members.map((m) => (
                              <div
                                key={m.id}
                                className="inline-flex items-center gap-1.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200"
                              >
                                {m.avatar && (
                                  <img
                                    src={m.avatar}
                                    alt={m.name}
                                    className="w-4 h-4 rounded-full object-cover"
                                  />
                                )}
                                <span>{m.name}</span>
                                {m.role === 'admin' && (
                                  <span className="text-[9px] text-indigo-300 font-bold uppercase">Admin</span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {item.stops && item.stops.length > 0 && (
                        <div>
                          <span className="text-[11px] font-bold text-slate-300 block mb-1">
                            Stops Visited ({item.stops.length})
                          </span>
                          <div className="space-y-1">
                            {item.stops.map((st, idx) => (
                              <div key={st.id || idx} className="text-[11px] text-slate-300 flex items-center gap-1.5">
                                <span className="text-indigo-400 font-bold">{idx + 1}.</span>
                                <span className="font-medium text-white">{st.name}</span>
                                {st.category && <span className="text-slate-400">({st.category})</span>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {item.expenses && item.expenses.length > 0 && (
                        <div>
                          <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1 mb-1">
                            <Receipt className="w-3.5 h-3.5 text-amber-300" />
                            <span>Expenses (Total: ₹{item.total_expense})</span>
                          </span>
                          <div className="space-y-1">
                            {item.expenses.map((exp, idx) => (
                              <div
                                key={exp.id || idx}
                                className="text-[11px] text-slate-300 flex items-center justify-between bg-slate-800/70 rounded-lg px-2 py-1"
                              >
                                <span className="truncate">
                                  {exp.payer_name}: {exp.description || exp.category}
                                </span>
                                <span className="font-mono text-amber-300 font-semibold shrink-0 ml-2">
                                  ₹{exp.amount}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

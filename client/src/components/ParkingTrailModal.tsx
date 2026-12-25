import React, { useEffect, useRef, useState } from 'react';
import {
  Bike,
  Camera,
  Car,
  CheckCircle2,
  Compass,
  Flag,
  Footprints,
  Image as ImageIcon,
  MapPin,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { BreadcrumbTrailState, ParkedVehicleSpot } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import {
  compressParkingPhoto,
  computeBearingDeg,
  computeTrailTotalKm,
  formatCardinalDirection,
  formatDistanceShort
} from '../utils/parkingTrailStore';
import { getDistanceKm } from '../utils/geo';

interface ParkingTrailModalProps {
  isOpen: boolean;
  initialTab?: 'parking' | 'trail';
  parkedSpot: ParkedVehicleSpot | null;
  trail: BreadcrumbTrailState | null;
  userLocation?: { lat: number; lng: number } | null;
  onSaveParkedSpot: (spot: ParkedVehicleSpot) => void;
  onClearParkedSpot: () => void;
  onWalkToParkedSpot: (spot: ParkedVehicleSpot) => void;
  onStartCompassToSpot: (spot: ParkedVehicleSpot) => void;
  onFocusParkedSpot: (spot: ParkedVehicleSpot) => void;
  onStartTrail: (trailName: string) => void;
  onToggleTrailPause: () => void;
  onToggleBacktrack: () => void;
  onClearTrail: () => void;
  onFocusTrail: () => void;
  onClose: () => void;
}

const FLOOR_PRESETS = ['Basement B1', 'Basement B2', 'Ground Floor', 'Pillar', 'East Gate', 'Railway Lot'];

function formatParkedAgo(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Just now';
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const ParkingTrailModal: React.FC<ParkingTrailModalProps> = ({
  isOpen,
  initialTab = 'parking',
  parkedSpot,
  trail,
  userLocation,
  onSaveParkedSpot,
  onClearParkedSpot,
  onWalkToParkedSpot,
  onStartCompassToSpot,
  onFocusParkedSpot,
  onStartTrail,
  onToggleTrailPause,
  onToggleBacktrack,
  onClearTrail,
  onFocusTrail,
  onClose
}) => {
  const [tab, setTab] = useState<'parking' | 'trail'>(initialTab);
  const [vehicleType, setVehicleType] = useState<'bike' | 'car' | 'other'>('bike');
  const [floorNote, setFloorNote] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [showFullPhoto, setShowFullPhoto] = useState(false);
  const [trailNameInput, setTrailNameInput] = useState('');
  const [isCapturingPhoto, setIsCapturingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useBackHandler(showFullPhoto, () => setShowFullPhoto(false), 95);
  useBackHandler(isOpen && !showFullPhoto, onClose, 88);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleCapturePhoto = async () => {
    if (isCapturingPhoto) return;
    setIsCapturingPhoto(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const photo = await CapacitorCamera.getPhoto({
          quality: 75,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt
        });
        if (photo?.dataUrl) {
          const compressed = await compressParkingPhoto(photo.dataUrl);
          setPhotoDataUrl(compressed);
          setIsCapturingPhoto(false);
          return;
        }
      }
      fileInputRef.current?.click();
    } catch {
      fileInputRef.current?.click();
    } finally {
      setIsCapturingPhoto(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const compressed = await compressParkingPhoto(reader.result);
        setPhotoDataUrl(compressed);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveParkHere = () => {
    if (!userLocation) {
      alert('Waiting for your GPS location. Turn on location services and tap again.');
      return;
    }
    const cleanNote = floorNote.trim();
    const vehicleTitle = vehicleType === 'car' ? 'Car' : vehicleType === 'bike' ? 'Bike' : 'Vehicle';
    onSaveParkedSpot({
      id: `park-${Date.now()}`,
      lat: userLocation.lat,
      lng: userLocation.lng,
      vehicleType,
      label: cleanNote ? `${vehicleTitle} · ${cleanNote}` : `Parked ${vehicleTitle}`,
      floorNote: cleanNote,
      photoDataUrl: photoDataUrl || undefined,
      parkedAt: new Date().toISOString()
    });
    setFloorNote('');
    setPhotoDataUrl('');
  };

  const parkedDistanceKm =
    parkedSpot && userLocation
      ? getDistanceKm(userLocation.lat, userLocation.lng, parkedSpot.lat, parkedSpot.lng)
      : null;
  const parkedBearingDeg =
    parkedSpot && userLocation
      ? computeBearingDeg(userLocation.lat, userLocation.lng, parkedSpot.lat, parkedSpot.lng)
      : null;

  const trailTotalKm = trail ? computeTrailTotalKm(trail.points) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-400/40 flex items-center justify-center shrink-0">
              {tab === 'parking' ? <Car className="w-4 h-4" /> : <Footprints className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">
                {tab === 'parking' ? 'Vehicle Parking Finder' : 'Offline Trekking Breadcrumb'}
              </h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Works offline · GPS saved directly on device
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close Parking & Trail modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 bg-slate-800/80 p-1 rounded-2xl border border-slate-700/70">
            <button
              type="button"
              onClick={() => setTab('parking')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'parking'
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Car className="w-3.5 h-3.5" />
              <span>Parked Spot</span>
              {parkedSpot && <span className="w-2 h-2 rounded-full bg-emerald-400" />}
            </button>
            <button
              type="button"
              onClick={() => setTab('trail')}
              className={`py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                tab === 'trail'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Footprints className="w-3.5 h-3.5" />
              <span>Offline Trail</span>
              {trail && trail.points.length > 0 && (
                <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
              )}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          {tab === 'parking' ? (
            parkedSpot ? (
              <div className="space-y-3.5">
                <div className="bg-gradient-to-br from-indigo-950/70 via-slate-800/80 to-slate-900 border border-indigo-500/40 rounded-2xl p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-11 h-11 rounded-full bg-indigo-500 text-white flex items-center justify-center font-black text-base shrink-0 shadow-lg">
                        P
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-black text-white truncate">{parkedSpot.label}</h4>
                        <p className="text-[11px] text-slate-300">
                          Saved {formatParkedAgo(parkedSpot.parkedAt)}
                          {parkedSpot.floorNote ? ` · ${parkedSpot.floorNote}` : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onFocusParkedSpot(parkedSpot);
                        onClose();
                      }}
                      className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-600 flex items-center justify-center shrink-0"
                      title="Show on Map"
                      aria-label="Show parked vehicle on map"
                    >
                      <MapPin className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Live Distance & Compass Direction */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-slate-900/85 border border-slate-700/70 rounded-xl p-2.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Distance</span>
                      <span className="text-sm font-black text-cyan-300">
                        {parkedDistanceKm != null ? formatDistanceShort(parkedDistanceKm) : 'GPS Waiting...'}
                      </span>
                    </div>
                    <div className="bg-slate-900/85 border border-slate-700/70 rounded-xl p-2.5">
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Direction</span>
                      <span className="text-sm font-black text-amber-300">
                        {parkedBearingDeg != null
                          ? `${formatCardinalDirection(parkedBearingDeg)} (${Math.round(parkedBearingDeg)}°)`
                          : '—'}
                      </span>
                    </div>
                  </div>

                  {parkedSpot.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setShowFullPhoto(true)}
                      className="w-full overflow-hidden rounded-xl border border-slate-700 bg-slate-950 relative group block"
                    >
                      <img
                        src={parkedSpot.photoDataUrl}
                        alt="Saved parking spot"
                        className="w-full h-36 object-cover"
                      />
                      <span className="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-slate-950/85 text-[10px] font-bold text-white border border-white/15">
                        Tap to zoom
                      </span>
                    </button>
                  )}
                </div>

                {/* Action Controls */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onWalkToParkedSpot(parkedSpot);
                      onClose();
                    }}
                    className="py-3 px-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all"
                  >
                    <Navigation className="w-4 h-4" />
                    <span>Walk Route</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartCompassToSpot(parkedSpot);
                      onClose();
                    }}
                    className="py-3 px-3 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all"
                  >
                    <Compass className="w-4 h-4" />
                    <span>Offline Compass</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClearParkedSpot}
                  className="w-full py-2.5 px-4 rounded-2xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Found My Vehicle · Clear Pin</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* Vehicle Selector */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Vehicle Type
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'bike' as const, label: 'Bike / Scooter', icon: Bike },
                      { id: 'car' as const, label: 'Car / SUV', icon: Car },
                      { id: 'other' as const, label: 'Other', icon: MapPin }
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = vehicleType === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setVehicleType(opt.id)}
                          className={`py-2.5 px-2 rounded-2xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                            active
                              ? 'bg-indigo-600/25 border-indigo-400 text-white'
                              : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span className="text-[11px]">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Floor / Pillar Note */}
                <div className="space-y-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Floor / Pillar Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={floorNote}
                    onChange={(e) => setFloorNote(e.target.value)}
                    placeholder="e.g., Basement B2 · Pillar C14"
                    className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {FLOOR_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setFloorNote((prev) => (prev ? `${prev} · ${preset}` : preset))
                        }
                        className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10.5px] font-semibold text-slate-300"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Optional Photo */}
                <div className="space-y-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  {photoDataUrl ? (
                    <div className="relative rounded-2xl overflow-hidden border border-slate-700 bg-slate-950">
                      <img src={photoDataUrl} alt="Parking preview" className="w-full h-32 object-cover" />
                      <button
                        type="button"
                        onClick={() => setPhotoDataUrl('')}
                        className="absolute top-2 right-2 w-8 h-8 rounded-full bg-slate-950/85 text-rose-300 border border-slate-700 flex items-center justify-center"
                        aria-label="Remove parking photo"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      className="w-full py-2.5 px-3 rounded-2xl bg-slate-800 hover:bg-slate-750 border border-dashed border-slate-600 text-xs font-bold text-slate-200 flex items-center justify-center gap-2"
                    >
                      <Camera className="w-4 h-4 text-cyan-400" />
                      <ImageIcon className="w-4 h-4 text-indigo-400" />
                      <span>Add Pillar / Parking Photo (Optional)</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSaveParkHere}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs sm:text-sm font-black shadow-xl active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  <MapPin className="w-4 h-4" />
                  <span>1-Tap Park Here (Save GPS Spot)</span>
                </button>
              </div>
            )
          ) : trail && trail.points.length > 0 ? (
            <div className="space-y-3.5">
              <div className="bg-gradient-to-br from-emerald-950/60 via-slate-800/80 to-slate-900 border border-emerald-500/40 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                          trail.isReturning
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                            : trail.isRecording
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              : 'bg-slate-700 text-slate-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            trail.isReturning
                              ? 'bg-amber-400 animate-pulse'
                              : trail.isRecording
                                ? 'bg-emerald-400 animate-pulse'
                                : 'bg-slate-400'
                          }`}
                        />
                        {trail.isReturning
                          ? 'RETURNING TO START'
                          : trail.isRecording
                            ? 'RECORDING OFFLINE GPS'
                            : 'PAUSED'}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-white mt-1.5 truncate">{trail.name}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onFocusTrail();
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-600 flex items-center justify-center shrink-0"
                    title="Focus Trail on Map"
                    aria-label="Focus trail on map"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-slate-900/85 border border-slate-700/70 rounded-xl p-2 text-center">
                    <span className="block text-[9.5px] font-bold uppercase text-slate-400">Breadcrumbs</span>
                    <span className="text-sm font-black text-emerald-300">{trail.points.length}</span>
                  </div>
                  <div className="bg-slate-900/85 border border-slate-700/70 rounded-xl p-2 text-center">
                    <span className="block text-[9.5px] font-bold uppercase text-slate-400">Trail Length</span>
                    <span className="text-sm font-black text-cyan-300">{formatDistanceShort(trailTotalKm)}</span>
                  </div>
                  <div className="bg-slate-900/85 border border-slate-700/70 rounded-xl p-2 text-center">
                    <span className="block text-[9.5px] font-bold uppercase text-slate-400">Started</span>
                    <span className="text-xs font-extrabold text-white">{formatParkedAgo(trail.startedAt)}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onToggleBacktrack();
                    if (!trail.isReturning) onClose();
                  }}
                  className={`py-3 px-3 rounded-2xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-all ${
                    trail.isReturning
                      ? 'bg-slate-800 border border-amber-400/50 text-amber-300'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{trail.isReturning ? 'Stop Backtrack' : 'Return to Start'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleTrailPause}
                  className="py-3 px-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                >
                  {trail.isRecording ? <Pause className="w-4 h-4 text-amber-300" /> : <Play className="w-4 h-4 text-emerald-400" />}
                  <span>{trail.isRecording ? 'Pause Log' : 'Resume Log'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClearTrail}
                className="w-full py-2.5 px-4 rounded-2xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>End &amp; Clear Breadcrumb Trail</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-3 text-[11.5px] text-emerald-100 leading-relaxed">
                Hills, forest trek, or zero-network zone-la poga munnadi start pannunga. Internet illanaalum GPS path save aagum — <strong className="text-amber-300">Return to Start</strong> press panna same path-la back-track vazhi kaattum.
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Trail Name (Optional)
                </label>
                <input
                  type="text"
                  value={trailNameInput}
                  onChange={(e) => setTrailNameInput(e.target.value)}
                  placeholder="e.g., Yercaud Trek / Hill Path"
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-800 border border-slate-700 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  onStartTrail(trailNameInput.trim() || `Trek Trail · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
                  setTrailNameInput('');
                  onClose();
                }}
                className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-black shadow-xl active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                <Footprints className="w-4 h-4" />
                <span>Start Recording Offline Trail</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Parking Photo Zoom Lightbox */}
      {showFullPhoto && parkedSpot?.photoDataUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4"
          onClick={() => setShowFullPhoto(false)}
        >
          <button
            type="button"
            onClick={() => setShowFullPhoto(false)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-slate-800 text-white border border-slate-600 flex items-center justify-center"
            aria-label="Close photo"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={parkedSpot.photoDataUrl}
            alt="Full parked vehicle spot"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};

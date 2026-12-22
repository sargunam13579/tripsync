import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bookmark,
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Navigation,
  Phone,
  Plus,
  Share2,
  Star,
  Tag,
  Upload,
  X
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Share } from '@capacitor/share';
import { Place, User } from '../types';
import { api } from '../services/api';
import { fetchStreetPhotos, StreetPhoto } from '../utils/mapExtras';
import { fetchPointWeather, RouteWeather } from '../utils/weather';
import {
  evaluateOsmOpeningHours,
  resizeImageToPlacePhoto,
  UserPlacePin
} from '../utils/placeHelpers';
import { useBackHandler } from '../utils/backNavigation';

export interface PlaceReview {
  id: string;
  user_id: string;
  user_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface PlaceUpdate {
  id: string;
  user_id: string;
  user_name: string;
  text: string;
  created_at: string;
}

export interface TravelerPhoto {
  id: string;
  user_id: string;
  user_name: string;
  image_data: string;
  caption: string;
  created_at: string;
}

export interface RichPlace extends Omit<Place, 'rating' | 'price_level'> {
  rating?: number | null;
  price_level?: number | null;
  website?: string;
  reviewCount?: number;
  updatesCount?: number;
  photosCount?: number;
  aboutTags?: { key: string; value: string }[];
  isLoading?: boolean;
  isDroppedPin?: boolean;
  isRegion?: boolean;
  placeType?: string;
  subtitle?: string;
  wikiSummary?: string;
  wikiDescription?: string;
  wikiUrl?: string;
  heroPhotoUrl?: string;
  boundaryPolygons?: [number, number][][];
  boundaryBounds?: [[number, number], [number, number]];
  isSaved?: boolean;
  customLabel?: string;
}

interface PlaceDetailSheetProps {
  place: RichPlace | null;
  currentUser?: User | null;
  hasActiveTrip?: boolean;
  userPin?: UserPlacePin | null;
  isActive?: boolean;
  onClose: () => void;
  onNavigate: (place: RichPlace) => void;
  onOpenStreetView: (place: RichPlace) => void;
  onAddStop?: (place: Place) => void;
  onUpdateUserPin?: (pin: UserPlacePin) => void;
}

type SheetTab = 'overview' | 'reviews' | 'photos' | 'updates' | 'about';

export const PlaceDetailSheet: React.FC<PlaceDetailSheetProps> = ({
  place,
  currentUser,
  hasActiveTrip = false,
  userPin,
  isActive = true,
  onClose,
  onNavigate,
  onOpenStreetView,
  onAddStop,
  onUpdateUserPin
}) => {
  const [activeTab, setActiveTab] = useState<SheetTab>('overview');

  // Real SQLite community state
  const [reviews, setReviews] = useState<PlaceReview[]>([]);
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const [updates, setUpdates] = useState<PlaceUpdate[]>([]);
  const [updateInput, setUpdateInput] = useState('');
  const [submittingUpdate, setSubmittingUpdate] = useState(false);

  const [travelerPhotos, setTravelerPhotos] = useState<TravelerPhoto[]>([]);
  const [wikiPhotos, setWikiPhotos] = useState<StreetPhoto[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);
  const [weather, setWeather] = useState<RouteWeather | null>(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Label editor & 2-stage Peek/Expand sheet state
  const [showLabelEditor, setShowLabelEditor] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  // Android back button stack (unconditional hooks before any early return)
  useBackHandler(isActive && Boolean(lightboxImg), () => setLightboxImg(null), 100);
  useBackHandler(isActive && showLabelEditor, () => setShowLabelEditor(false), 90);
  useBackHandler(isActive && Boolean(place) && isExpanded, () => setIsExpanded(false), 82);
  useBackHandler(isActive && Boolean(place), () => onClose(), 70);

  const isSaved = userPin ? userPin.isSaved : Boolean(place?.isSaved);
  const customLabel = userPin ? userPin.customLabel : place?.customLabel || '';

  // Always start in compact Peek mode when a new place is selected so map + boundary stay visible
  useEffect(() => {
    if (place?.id) {
      setIsExpanded(false);
    }
  }, [place?.id]);

  // Reset tab & load real data whenever place ID changes
  useEffect(() => {
    if (!place || place.isLoading) return;
    let cancelled = false;

    setActiveTab('overview');
    setShowLabelEditor(false);
    setSummaryExpanded(false);
    setWeather(null);
    setLabelDraft(userPin?.customLabel || place.customLabel || '');
    setReviews([]);
    setAvgRating(null);
    setUpdates([]);
    setTravelerPhotos([]);
    setWikiPhotos([]);
    setLoadingPhotos(true);

    fetchPointWeather(place.lat, place.lng)
      .then((w) => {
        if (!cancelled) setWeather(w);
      })
      .catch(() => {});

    const encId = encodeURIComponent(place.id);
    api
      .get(`/places/${encId}/reviews`)
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.data?.reviews)) setReviews(res.data.reviews);
        setAvgRating(res.data?.avgRating ?? null);
      })
      .catch(() => {});

    api
      .get(`/places/${encId}/updates`)
      .then((res) => {
        if (!cancelled && Array.isArray(res.data?.updates)) setUpdates(res.data.updates);
      })
      .catch(() => {});

    Promise.all([
      api
        .get(`/places/${encId}/photos`)
        .then((res) => (Array.isArray(res.data?.photos) ? res.data.photos : []))
        .catch(() => []),
      fetchStreetPhotos(place.lat, place.lng, place.isRegion ? 5000 : 1500).catch(() => [])
    ])
      .then(([userPh, wmPh]) => {
        if (cancelled) return;
        setTravelerPhotos(userPh);
        setWikiPhotos(wmPh);
      })
      .finally(() => {
        if (!cancelled) setLoadingPhotos(false);
      });

    return () => {
      cancelled = true;
    };
  }, [place?.id, place?.isLoading]);

  if (!place) return null;

  const hoursEval = evaluateOsmOpeningHours(place.opening_hours);
  const realRating = avgRating !== null ? avgRating : reviews.length > 0 ? avgRating : place.rating ?? null;
  const realReviewCount = reviews.length > 0 ? reviews.length : place.reviewCount || 0;

  const persistUserPin = async (nextSaved: boolean, nextLabel: string) => {
    if (!currentUser?.id) return;
    setSavingPin(true);
    const optimistic: UserPlacePin = {
      userId: currentUser.id,
      placeId: place.id,
      name: place.name,
      address: place.address || '',
      lat: place.lat,
      lng: place.lng,
      category: place.category || 'place',
      isSaved: nextSaved,
      customLabel: nextLabel.trim()
    };
    onUpdateUserPin?.(optimistic);
    try {
      const res = await api.post('/places/user-pins', optimistic);
      if (res.data?.pin) {
        onUpdateUserPin?.(res.data.pin);
      }
    } catch {
      // Keep local update saved offline via parent handler
    } finally {
      setSavingPin(false);
    }
  };

  const handleToggleSave = () => {
    persistUserPin(!isSaved, customLabel);
  };

  const handleSaveLabel = (labelText: string) => {
    persistUserPin(isSaved, labelText);
    setShowLabelEditor(false);
  };

  const handleSharePlace = async () => {
    const mapsLink = `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
    const msg = `${place.name}${place.address ? `\n${place.address}` : ''}\n${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}\n${mapsLink}`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({ title: place.name, text: msg, dialogTitle: 'Share Location' });
        return;
      } catch {}
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: place.name, text: msg, url: mapsLink });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(msg);
      alert('Location details copied!');
    } catch {}
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.id) return;
    setSubmittingReview(true);
    try {
      const res = await api.post(`/places/${encodeURIComponent(place.id)}/reviews`, {
        userId: currentUser.id,
        userName: currentUser.name,
        rating: ratingInput,
        comment: commentInput
      });
      if (Array.isArray(res.data?.reviews)) setReviews(res.data.reviews);
      setAvgRating(res.data?.avgRating ?? null);
      setCommentInput('');
    } catch {
      alert('Unable to post review right now. Check connection.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleSubmitUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.id || !updateInput.trim()) return;
    setSubmittingUpdate(true);
    try {
      const res = await api.post(`/places/${encodeURIComponent(place.id)}/updates`, {
        userId: currentUser.id,
        userName: currentUser.name,
        text: updateInput.trim()
      });
      if (Array.isArray(res.data?.updates)) setUpdates(res.data.updates);
      setUpdateInput('');
    } catch {
      alert('Unable to post update right now. Check connection.');
    } finally {
      setSubmittingUpdate(false);
    }
  };

  const uploadResizedPhoto = async (rawDataUrl: string) => {
    if (!currentUser?.id) return;
    setUploadingPhoto(true);
    try {
      const resized = await resizeImageToPlacePhoto(rawDataUrl);
      const res = await api.post(`/places/${encodeURIComponent(place.id)}/photos`, {
        userId: currentUser.id,
        userName: currentUser.name,
        imageData: resized,
        caption: ''
      });
      if (Array.isArray(res.data?.photos)) setTravelerPhotos(res.data.photos);
    } catch {
      alert('Unable to upload photo right now.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePickPhoto = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapacitorCamera.getPhoto({
          quality: 72,
          width: 720,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt
        });
        if (photo.dataUrl) {
          await uploadResizedPhoto(photo.dataUrl);
          return;
        }
      } catch {}
    }
    fileInputRef.current?.click();
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await uploadResizedPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const hasHeroPhoto = Boolean(place.heroPhotoUrl);
  const totalPhotoCount = (hasHeroPhoto ? 1 : 0) + travelerPhotos.length + wikiPhotos.length;

  const tabs: { id: SheetTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'reviews', label: `Reviews${realReviewCount > 0 ? ` (${realReviewCount})` : ''}` },
    { id: 'photos', label: `Photos${totalPhotoCount > 0 ? ` (${totalPhotoCount})` : ''}` },
    { id: 'updates', label: `Updates${updates.length > 0 ? ` (${updates.length})` : ''}` },
    { id: 'about', label: 'About' }
  ];

  const externalPanoUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${place.lat},${place.lng}`;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startY = touchStartYRef.current;
    touchStartYRef.current = null;
    if (startY === null || place.isLoading) return;
    const endY = e.changedTouches[0]?.clientY ?? startY;
    const deltaY = endY - startY;
    if (deltaY < -35) {
      setIsExpanded(true);
    } else if (deltaY > 45) {
      if (isExpanded) setIsExpanded(false);
      else onClose();
    }
  };

  // Stage 1: Non-Blocking Google-Maps-Style Peek Card (Map & Red-White Boundary Stay 100% Visible)
  if (!isExpanded) {
    return (
      <div className="absolute inset-x-0 bottom-0 z-40 pointer-events-none flex justify-center">
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="pointer-events-auto bg-slate-900/98 border-t sm:border border-slate-700/90 rounded-t-3xl w-full max-w-lg shadow-2xl px-4 pt-2 pb-3.5 space-y-2.5"
        >
          {/* Swipeable / Tappable Drag Handle */}
          <button
            type="button"
            onClick={() => !place.isLoading && setIsExpanded(true)}
            className="w-full flex justify-center py-1 cursor-pointer"
            title="Expand details"
          >
            <div className="w-10 h-1 rounded-full bg-slate-500" />
          </button>

          {place.isLoading ? (
            <div className="flex items-center justify-between gap-3 py-1.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin text-indigo-400 shrink-0" />
                <span className="text-sm font-bold text-white truncate">{place.name}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsExpanded(true)}
                  className="min-w-0 flex-1 text-left space-y-0.5"
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-base font-extrabold text-white truncate max-w-full">
                      {place.name}
                    </h3>
                    <span
                      className={`text-[10px] uppercase font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                        place.isRegion
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                      }`}
                    >
                      {place.isRegion
                        ? place.placeType || 'City'
                        : place.isDroppedPin
                          ? 'Pin'
                          : (place.subcategory || place.category).replace(/_/g, ' ')}
                    </span>
                    {weather && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-200 border border-slate-700 shrink-0">
                        {weather.emoji} {weather.tempC}°C
                      </span>
                    )}
                  </div>

                  {(place.subtitle || place.wikiDescription) ? (
                    <p className="text-xs text-slate-300 truncate">
                      {place.subtitle || place.wikiDescription}
                    </p>
                  ) : realRating !== null && realReviewCount > 0 ? (
                    <p className="text-xs text-amber-400 font-bold flex items-center gap-1">
                      <Star className="w-3 h-3 fill-amber-400" />
                      {realRating}
                      <span className="text-slate-400 font-normal">({realReviewCount})</span>
                      {hoursEval && hoursEval.status !== 'unknown' && (
                        <span className={hoursEval.status === 'open' ? 'text-emerald-400' : 'text-rose-400'}>
                          · {hoursEval.status === 'open' ? 'Open' : 'Closed'}
                        </span>
                      )}
                    </p>
                  ) : place.address ? (
                    <p className="text-xs text-slate-400 truncate">{place.address}</p>
                  ) : null}
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleSave}
                    disabled={savingPin}
                    className={`p-2 rounded-full border transition-colors ${
                      isSaved
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                    }`}
                    title={isSaved ? 'Saved' : 'Save'}
                  >
                    <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-amber-300' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={handleSharePlace}
                    className="p-2 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                    title="Share"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-2 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Compact Google-Maps-Style Action Pills Row */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate(place);
                    onClose();
                  }}
                  className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-full text-xs font-extrabold flex items-center gap-1.5 shrink-0 shadow"
                >
                  <Navigation className="w-3.5 h-3.5" /> Directions
                </button>

                {place.phone && (
                  <a
                    href={`tel:${place.phone}`}
                    className="px-3.5 py-2 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0"
                  >
                    <Phone className="w-3.5 h-3.5" /> Call
                  </a>
                )}

                <button
                  type="button"
                  onClick={handleSharePlace}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" /> Share
                </button>

                <button
                  type="button"
                  onClick={handleToggleSave}
                  disabled={savingPin}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 border shrink-0 transition-colors ${
                    isSaved
                      ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                      : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-amber-300' : ''}`} />
                  {isSaved ? 'Saved' : 'Save'}
                </button>

                <button
                  type="button"
                  onClick={() => setIsExpanded(true)}
                  className="px-3.5 py-2 bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-200 rounded-full text-xs font-bold flex items-center gap-1 shrink-0"
                >
                  Details <ChevronUp className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // Stage 2: Expanded Full Details Sheet (Tap backdrop or chevron to collapse back to Peek)
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsExpanded(false);
      }}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-2xl w-full max-w-lg max-h-[82vh] flex flex-col overflow-hidden shadow-2xl">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileInput}
          className="hidden"
        />

        {/* Drag Handle Pill (Tap or Swipe Down to Collapse Back to Peek) */}
        <button
          type="button"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onClick={() => setIsExpanded(false)}
          className="w-full flex justify-center pt-2.5 pb-1 shrink-0 cursor-pointer"
          title="Collapse to map view"
        >
          <div className="w-10 h-1 rounded-full bg-slate-600" />
        </button>

        {/* Bottom Sheet Header */}
        <div
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="px-4 pb-3 pt-1 border-b border-slate-800 space-y-2.5 shrink-0"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                {customLabel && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 inline-flex items-center gap-1">
                    <Tag className="w-2.5 h-2.5" /> {customLabel}
                  </span>
                )}
                <span
                  className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${
                    place.isRegion
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                  }`}
                >
                  {place.isRegion
                    ? place.placeType || 'City'
                    : place.isDroppedPin
                      ? 'Dropped Pin'
                      : (place.subcategory || place.category).replace(/_/g, ' ')}
                </span>
                {weather && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                      weather.isRainAlert
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                        : 'bg-slate-800 text-slate-200 border-slate-700'
                    }`}
                  >
                    <span>{weather.emoji}</span>
                    <span>
                      {weather.tempC}°C · {weather.label}
                    </span>
                  </span>
                )}
                {place.distanceKm != null && (
                  <span className="text-[11px] text-emerald-400 font-semibold">{place.distanceKm} km away</span>
                )}
              </div>

              <h3 className="text-base sm:text-lg font-extrabold text-white leading-snug">
                {place.name}
              </h3>

              {(place.subtitle || place.wikiDescription) && !place.isLoading && (
                <p className="text-xs text-slate-300 font-medium leading-snug">
                  {place.subtitle || place.wikiDescription}
                </p>
              )}

              {/* Honest Rating & Real OSM Open/Closed Row */}
              {!place.isLoading &&
                (realRating !== null && realReviewCount > 0 || !place.isRegion || (hoursEval && hoursEval.status !== 'unknown')) && (
                  <div className="flex items-center gap-2.5 text-xs flex-wrap">
                    {realRating !== null && realReviewCount > 0 ? (
                      <span className="font-bold text-amber-400 flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        {realRating}
                        <span className="text-slate-400 font-normal">({realReviewCount} TripSync)</span>
                      </span>
                    ) : !place.isRegion ? (
                      <span className="text-[11px] text-slate-400">No TripSync ratings yet</span>
                    ) : null}

                    {hoursEval && hoursEval.status !== 'unknown' && (
                      <span
                        className={`text-[11px] font-bold ${
                          hoursEval.status === 'open' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        • {hoursEval.status === 'open' ? 'Open now' : 'Closed'}
                      </span>
                    )}
                  </div>
                )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300"
                title="Show map"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Horizontal Action Buttons Strip */}
          {!place.isLoading && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => {
                  onNavigate(place);
                  onClose();
                }}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0 shadow"
              >
                <Navigation className="w-3.5 h-3.5" /> Directions
              </button>

              {place.phone && (
                <a
                  href={`tel:${place.phone}`}
                  className="px-3.5 py-2 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  <Phone className="w-3.5 h-3.5" /> Call
                </a>
              )}

              <button
                type="button"
                onClick={handleToggleSave}
                disabled={savingPin}
                className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 border shrink-0 transition-colors ${
                  isSaved
                    ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
              >
                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-amber-300' : ''}`} />
                {isSaved ? 'Saved' : 'Save'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setLabelDraft(customLabel);
                  setShowLabelEditor((v) => !v);
                }}
                className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 border shrink-0 transition-colors ${
                  customLabel
                    ? 'bg-cyan-600/25 border-cyan-400 text-cyan-300'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                {customLabel ? 'Edit Label' : 'Add Label'}
              </button>

              <button
                type="button"
                onClick={handleSharePlace}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>

              {hasActiveTrip && onAddStop && (
                <button
                  type="button"
                  onClick={() => {
                    onAddStop({
                      ...place,
                      rating: place.rating ?? 0,
                      price_level: place.price_level ?? 0
                    });
                    onClose();
                  }}
                  className="px-3.5 py-2 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 rounded-full text-xs font-bold flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Stop
                </button>
              )}
            </div>
          )}

          {/* Inline Custom Label Editor */}
          {showLabelEditor && !place.isLoading && (
            <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {['Home', 'Work', 'College', 'Garage'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLabelDraft(preset)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      labelDraft === preset
                        ? 'bg-cyan-600 border-cyan-400 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  placeholder="Custom label (e.g. Friend House)..."
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
                <button
                  type="button"
                  onClick={() => handleSaveLabel(labelDraft)}
                  className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-lg text-xs font-bold"
                >
                  Save
                </button>
                {customLabel && (
                  <button
                    type="button"
                    onClick={() => handleSaveLabel('')}
                    className="px-2.5 py-1.5 bg-slate-900 text-rose-400 border border-slate-700 rounded-lg text-xs font-bold"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 5 Tabs Strip */}
          {!place.isLoading && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3 py-1.5 text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                    activeTab === t.id
                      ? 'border-indigo-400 text-indigo-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scrollable Tab Body */}
        <div className="p-4 overflow-y-auto flex-1 space-y-4">
          {place.isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              <span>Fetching real OpenStreetMap place details...</span>
            </div>
          ) : (
            <>
              {/* TAB 1: OVERVIEW (Google-Maps-Style Hero Gallery + Summary + Details) */}
              {activeTab === 'overview' && (
                <div className="space-y-3 text-xs">
                  {/* Top Photo Strip */}
                  {(place.heroPhotoUrl || travelerPhotos.length > 0 || wikiPhotos.length > 0) && (
                    <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5">
                      {place.heroPhotoUrl && (
                        <img
                          src={place.heroPhotoUrl}
                          alt={place.name}
                          onClick={() => setLightboxImg(place.heroPhotoUrl!)}
                          className="w-48 h-32 rounded-2xl object-cover border border-slate-700 shrink-0 cursor-pointer bg-slate-950"
                        />
                      )}
                      {travelerPhotos.slice(0, 4).map((p) => (
                        <img
                          key={p.id}
                          src={p.image_data}
                          alt={p.caption || place.name}
                          onClick={() => setLightboxImg(p.image_data)}
                          className="w-32 h-32 rounded-2xl object-cover border border-slate-700 shrink-0 cursor-pointer bg-slate-950"
                        />
                      ))}
                      {wikiPhotos.slice(0, 6).map((p) => (
                        <img
                          key={p.id}
                          src={p.thumbUrl}
                          alt={p.title}
                          onClick={() => setLightboxImg(p.url)}
                          className="w-32 h-32 rounded-2xl object-cover border border-slate-700 shrink-0 cursor-pointer bg-slate-950"
                        />
                      ))}
                    </div>
                  )}

                  {/* Real Wikipedia Summary Card */}
                  {place.wikiSummary && (
                    <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                          <span>{place.isRegion ? `About ${place.name}` : place.wikiDescription || `About ${place.name}`}</span>
                        </span>
                        {place.wikiUrl && (
                          <a
                            href={place.wikiUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] font-bold text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 shrink-0"
                          >
                            Wikipedia <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                      <p className={`text-xs text-slate-200 leading-relaxed ${summaryExpanded ? '' : 'line-clamp-5'}`}>
                        {place.wikiSummary}
                      </p>
                      {place.wikiSummary.length > 220 && (
                        <button
                          type="button"
                          onClick={() => setSummaryExpanded((v) => !v)}
                          className="text-[11px] font-bold text-indigo-300 hover:text-indigo-200"
                        >
                          {summaryExpanded ? 'Show less' : 'Read more'}
                        </button>
                      )}
                    </div>
                  )}

                  {place.address && (
                    <div className="flex items-start gap-2.5 text-slate-200 bg-slate-800/50 border border-slate-800 rounded-xl p-3">
                      <MapPin className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                      <span>{place.address}</span>
                    </div>
                  )}

                  <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-3 space-y-2.5">
                    {(!place.isRegion || Boolean(hoursEval)) && (
                      <div className="flex items-start gap-2.5">
                        <Clock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        {hoursEval ? (
                          <div>
                            <span
                              className={`font-bold ${
                                hoursEval.status === 'open'
                                  ? 'text-emerald-400'
                                  : hoursEval.status === 'closed'
                                    ? 'text-rose-400'
                                    : 'text-slate-200'
                              }`}
                            >
                              {hoursEval.detail}
                            </span>
                            <span className="block text-[10px] text-slate-500 mt-0.5">
                              Source: OpenStreetMap
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">Opening hours not listed on OpenStreetMap</span>
                        )}
                      </div>
                    )}

                    {weather?.isRainAlert && (
                      <div className="flex items-center gap-2 text-sky-200 bg-sky-500/10 border border-sky-500/30 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold">
                        <span>{weather.emoji}</span>
                        <span>
                          {weather.label} nearby · {weather.rainProbPct}% rain chance in next few hours
                        </span>
                      </div>
                    )}

                    {place.phone && (
                      <a href={`tel:${place.phone}`} className="flex items-center gap-2.5 text-indigo-300 hover:underline">
                        <Phone className="w-4 h-4 text-indigo-400 shrink-0" />
                        <span>{place.phone}</span>
                      </a>
                    )}

                    {place.website && (
                      <a
                        href={place.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 text-cyan-300 hover:underline truncate"
                      >
                        <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span className="truncate">{place.website}</span>
                      </a>
                    )}

                    <div className="flex items-center gap-2.5 text-slate-400 font-mono text-[11px]">
                      <Info className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenStreetView(place)}
                      className="flex-1 py-2.5 px-3 bg-cyan-600/20 hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/40 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Camera className="w-3.5 h-3.5" /> Street Photos
                    </button>
                    <a
                      href={externalPanoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> 360° Panorama
                    </a>
                  </div>
                </div>
              )}

              {/* TAB 2: REVIEWS (TripSync Community Only — Zero Fake Reviews) */}
              {activeTab === 'reviews' && (
                <div className="space-y-3">
                  <p className="text-[11px] text-slate-400">
                    Showing real <strong className="text-slate-200">TripSync community</strong> reviews only.
                  </p>

                  {currentUser && (
                    <form onSubmit={handleSubmitReview} className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-300">Your rating:</span>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() => setRatingInput(star)}
                              className="p-0.5"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  star <= ratingInput ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={commentInput}
                          onChange={(e) => setCommentInput(e.target.value)}
                          placeholder="Write your honest review..."
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={submittingReview}
                          className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold"
                        >
                          Post
                        </button>
                      </div>
                    </form>
                  )}

                  {reviews.length === 0 ? (
                    <p className="text-xs text-slate-500 bg-slate-800/40 border border-slate-800 rounded-xl p-4 text-center">
                      No TripSync reviews yet. Be the first traveler to rate this place!
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {reviews.map((rev) => (
                        <div key={rev.id} className="bg-slate-800/50 border border-slate-800 rounded-xl p-3 space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-white">{rev.user_name}</span>
                            <span className="text-amber-400 font-bold">⭐ {rev.rating}</span>
                          </div>
                          {rev.comment && <p className="text-xs text-slate-300">{rev.comment}</p>}
                          <span className="text-[10px] text-slate-500 block">
                            {new Date(rev.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: PHOTOS (Wikimedia Real + TripSync Traveler Uploads) */}
              {activeTab === 'photos' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      Real Wikimedia &amp; TripSync traveler photos
                    </span>
                    <button
                      type="button"
                      onClick={handlePickPhoto}
                      disabled={uploadingPhoto}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      Add Photo
                    </button>
                  </div>

                  {loadingPhotos && !place.heroPhotoUrl ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-400" /> Loading photos...
                    </div>
                  ) : !place.heroPhotoUrl && travelerPhotos.length === 0 && wikiPhotos.length === 0 ? (
                    <p className="text-xs text-slate-500 bg-slate-800/40 border border-slate-800 rounded-xl p-4 text-center">
                      No photos available for this spot yet. Upload the first photo using Add Photo above!
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {place.heroPhotoUrl && (
                        <div
                          onClick={() => setLightboxImg(place.heroPhotoUrl!)}
                          className="rounded-xl overflow-hidden border border-slate-700 bg-slate-950 cursor-pointer"
                        >
                          <img src={place.heroPhotoUrl} alt={place.name} className="w-full h-28 object-cover" />
                          <div className="px-2 py-1 text-[10px] text-emerald-300 truncate">
                            Wikipedia / Wikimedia
                          </div>
                        </div>
                      )}
                      {travelerPhotos.map((p) => (
                        <div
                          key={p.id}
                          onClick={() => setLightboxImg(p.image_data)}
                          className="rounded-xl overflow-hidden border border-slate-700 bg-slate-950 cursor-pointer"
                        >
                          <img src={p.image_data} alt={p.caption || place.name} className="w-full h-28 object-cover" />
                          <div className="px-2 py-1 text-[10px] text-slate-300 truncate">
                            By {p.user_name}
                          </div>
                        </div>
                      ))}
                      {wikiPhotos.map((p) => (
                        <div
                          key={p.id}
                          onClick={() => setLightboxImg(p.url)}
                          className="rounded-xl overflow-hidden border border-slate-700 bg-slate-950 cursor-pointer"
                        >
                          <img src={p.thumbUrl} alt={p.title} className="w-full h-28 object-cover" />
                          <div className="px-2 py-1 text-[10px] text-slate-400 truncate">
                            {p.title} ({p.distanceM}m)
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: UPDATES (TripSync Traveler Updates Only) */}
              {activeTab === 'updates' && (
                <div className="space-y-3">
                  <p className="text-[11px] text-slate-400">
                    Share live tips (crowd, parking, road condition) as a <strong className="text-slate-200">TripSync traveler update</strong>.
                  </p>

                  {currentUser && (
                    <form onSubmit={handleSubmitUpdate} className="flex gap-2">
                      <input
                        type="text"
                        value={updateInput}
                        onChange={(e) => setUpdateInput(e.target.value)}
                        placeholder="Post a live update or tip..."
                        className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={submittingUpdate || !updateInput.trim()}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1"
                      >
                        <MessageSquarePlus className="w-3.5 h-3.5" /> Post
                      </button>
                    </form>
                  )}

                  {updates.length === 0 ? (
                    <p className="text-xs text-slate-500 bg-slate-800/40 border border-slate-800 rounded-xl p-4 text-center">
                      No traveler updates yet for this location.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {updates.map((upd) => (
                        <div key={upd.id} className="bg-slate-800/50 border border-slate-800 rounded-xl p-3 space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-emerald-300">{upd.user_name}</span>
                            <span className="text-[10px] text-slate-500">
                              {new Date(upd.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                            </span>
                          </div>
                          <p className="text-xs text-slate-200">{upd.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: ABOUT (Real OpenStreetMap & Wikipedia Metadata Only) */}
              {activeTab === 'about' && (
                <div className="space-y-3 text-xs">
                  {place.wikiSummary && (
                    <div className="bg-slate-800/50 border border-slate-800 rounded-xl p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-300">Wikipedia Summary</span>
                        {place.wikiUrl && (
                          <a
                            href={place.wikiUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10px] font-bold text-indigo-300 hover:underline inline-flex items-center gap-1"
                          >
                            Source <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed">{place.wikiSummary}</p>
                    </div>
                  )}

                  {place.amenities && place.amenities.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Attributes &amp; Amenities
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {place.amenities.map((a, i) => (
                          <span
                            key={i}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-[11px] text-slate-200"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {place.aboutTags && place.aboutTags.length > 0 ? (
                    <div className="bg-slate-800/50 border border-slate-800 rounded-xl divide-y divide-slate-800">
                      {place.aboutTags.map((tag, i) => (
                        <div key={i} className="p-2.5 flex items-center justify-between gap-2">
                          <span className="text-slate-400">{tag.key}</span>
                          <span className="text-slate-100 font-semibold text-right">{tag.value}</span>
                        </div>
                      ))}
                    </div>
                  ) : (!place.amenities || place.amenities.length === 0) ? (
                    <p className="text-xs text-slate-500 bg-slate-800/40 border border-slate-800 rounded-xl p-4 text-center">
                      No additional OpenStreetMap attributes available for this location.
                    </p>
                  ) : null}

                  <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-3 space-y-1 text-[11px] text-slate-400">
                    <p>
                      <strong className="text-slate-300">Data Source:</strong> OpenStreetMap, Wikipedia &amp; TripSync Community
                    </p>
                    <p className="font-mono">
                      <strong className="text-slate-300 font-sans">Coordinates:</strong> {place.lat.toFixed(6)}, {place.lng.toFixed(6)}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Photo Lightbox */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-[70] bg-black/95 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImg(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-slate-800 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImg}
            alt="Place Preview"
            className="max-w-full max-h-[85vh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
};

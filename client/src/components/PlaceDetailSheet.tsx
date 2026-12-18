import React, { useEffect, useState } from 'react';
import { Camera, Clock, Globe, MapPin, Navigation, Phone, Plus, Star, X } from 'lucide-react';
import { Place, User } from '../types';
import { api } from '../services/api';

export interface PlaceReview {
  id: string;
  user_id: string;
  user_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface RichPlace extends Place {
  website?: string;
  reviewCount?: number;
}

interface PlaceDetailSheetProps {
  place: RichPlace | null;
  currentUser?: User | null;
  hasActiveTrip?: boolean;
  onClose: () => void;
  onNavigate: (place: RichPlace) => void;
  onOpenStreetView: (place: RichPlace) => void;
  onAddStop?: (place: RichPlace) => void;
}

/** Interactive Google Maps-style place details panel with OSM hours/phone and TripSync reviews. */
export const PlaceDetailSheet: React.FC<PlaceDetailSheetProps> = ({
  place,
  currentUser,
  hasActiveTrip = false,
  onClose,
  onNavigate,
  onOpenStreetView,
  onAddStop
}) => {
  const [reviews, setReviews] = useState<PlaceReview[]>([]);
  const [avgRating, setAvgRating] = useState<number | null>(null);
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!place) return;
    let cancelled = false;
    setReviews([]);
    setAvgRating(null);
    api
      .get(`/places/${encodeURIComponent(place.id)}/reviews`)
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.data?.reviews)) setReviews(res.data.reviews);
        if (res.data?.avgRating) setAvgRating(res.data.avgRating);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [place?.id]);

  if (!place) return null;

  const displayRating = avgRating || place.rating || 4.2;

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.id) return;
    setSubmitting(true);
    try {
      const res = await api.post(`/places/${encodeURIComponent(place.id)}/reviews`, {
        userId: currentUser.id,
        userName: currentUser.name,
        rating: ratingInput,
        comment: commentInput
      });
      if (Array.isArray(res.data?.reviews)) setReviews(res.data.reviews);
      if (res.data?.avgRating) setAvgRating(res.data.avgRating);
      setCommentInput('');
    } catch {
      alert('Unable to post review right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-slate-900 border-t sm:border border-slate-700 rounded-t-3xl sm:rounded-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="p-4 border-b border-slate-800 flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                {place.subcategory || place.category}
              </span>
              <span className="text-xs font-bold text-amber-400 flex items-center gap-1">
                <Star className="w-3.5 h-3.5 fill-amber-400" /> {displayRating}
                {(reviews.length > 0 || (place.reviewCount || 0) > 0) && (
                  <span className="text-slate-400 font-normal">
                    ({reviews.length || place.reviewCount} reviews)
                  </span>
                )}
              </span>
              {place.distanceKm != null && (
                <span className="text-[11px] text-emerald-400 font-semibold">{place.distanceKm} km away</span>
              )}
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-white">{place.name}</h3>
            {place.address && (
              <p className="text-xs text-slate-400 flex items-start gap-1">
                <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
                <span>{place.address}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          {/* Quick Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                onNavigate(place);
                onClose();
              }}
              className="py-2.5 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" /> Directions
            </button>
            <button
              type="button"
              onClick={() => onOpenStreetView(place)}
              className="py-2.5 px-3 bg-cyan-600/20 hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/40 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Camera className="w-3.5 h-3.5" /> Street Photos
            </button>
            {hasActiveTrip && onAddStop && (
              <button
                type="button"
                onClick={() => {
                  onAddStop(place);
                  onClose();
                }}
                className="py-2.5 px-3 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 col-span-2 sm:col-span-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Stop
              </button>
            )}
          </div>

          {/* OpenStreetMap Live Metadata */}
          <div className="space-y-2 text-xs bg-slate-800/50 border border-slate-800 rounded-xl p-3">
            {place.opening_hours && (
              <div className="flex items-center gap-2 text-slate-200">
                <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong className="text-slate-400">Hours:</strong> {place.opening_hours}
                </span>
              </div>
            )}
            {place.phone && (
              <a href={`tel:${place.phone}`} className="flex items-center gap-2 text-indigo-300 hover:underline">
                <Phone className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>{place.phone}</span>
              </a>
            )}
            {place.website && (
              <a
                href={place.website}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-cyan-300 hover:underline truncate"
              >
                <Globe className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="truncate">{place.website}</span>
              </a>
            )}
            {place.amenities && place.amenities.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {place.amenities.map((a, i) => (
                  <span
                    key={i}
                    className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-700 text-[10px] text-slate-300"
                  >
                    {a}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Reviews Section */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              TripSync Ratings &amp; Reviews ({reviews.length})
            </h4>

            {currentUser && (
              <form onSubmit={handleSubmitReview} className="bg-slate-800/60 border border-slate-700/80 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">Rate this place:</span>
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
                    placeholder="Share a quick tip or review..."
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold"
                  >
                    Post
                  </button>
                </div>
              </form>
            )}

            {reviews.length === 0 ? (
              <p className="text-xs text-slate-500">No reviews yet. Be the first traveler to rate this place!</p>
            ) : (
              <div className="space-y-2">
                {reviews.map((rev) => (
                  <div key={rev.id} className="bg-slate-800/50 border border-slate-800 rounded-xl p-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-white">{rev.user_name}</span>
                      <span className="text-amber-400 font-bold">⭐ {rev.rating}</span>
                    </div>
                    {rev.comment && <p className="text-xs text-slate-300">{rev.comment}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

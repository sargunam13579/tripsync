import React, { useEffect, useState } from 'react';
import { Camera, ChevronLeft, ChevronRight, ExternalLink, Loader2, MapPin, X } from 'lucide-react';
import { fetchStreetPhotos, StreetPhoto } from '../utils/mapExtras';

interface StreetViewModalProps {
  target: { lat: number; lng: number; name: string } | null;
  onClose: () => void;
}

/** Shows geotagged open street-level photos around any map coordinate plus 360 panorama link. */
export const StreetViewModal: React.FC<StreetViewModalProps> = ({ target, onClose }) => {
  const [photos, setPhotos] = useState<StreetPhoto[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setLoading(true);
    setPhotos([]);
    setActiveIndex(0);
    fetchStreetPhotos(target.lat, target.lng, 2000)
      .then((list) => {
        if (!cancelled) setPhotos(list);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target?.lat, target?.lng]);

  if (!target) return null;

  const activePhoto = photos[activeIndex];
  const externalPanoUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${target.lat},${target.lng}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <div className="min-w-0 flex items-center gap-2">
            <Camera className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">Street Photos &amp; View</h3>
              <p className="text-[11px] text-slate-400 truncate">{target.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {loading ? (
            <div className="h-56 flex flex-col items-center justify-center gap-2 text-xs text-slate-400 bg-slate-950 rounded-xl border border-slate-800">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              <span>Loading nearby geotagged street photos...</span>
            </div>
          ) : activePhoto ? (
            <div className="space-y-3">
              <div className="relative bg-black rounded-xl overflow-hidden border border-slate-700">
                <img
                  src={activePhoto.thumbUrl}
                  alt={activePhoto.title}
                  className="w-full h-60 sm:h-72 object-cover"
                />
                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setActiveIndex((i) => (i - 1 + photos.length) % photos.length)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/70 text-white hover:bg-black"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveIndex((i) => (i + 1) % photos.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/70 text-white hover:bg-black"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/75 text-[10px] font-bold text-white">
                  {activeIndex + 1} / {photos.length}
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-bold text-white line-clamp-2">{activePhoto.title}</p>
                <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
                  <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                  <span>{activePhoto.distanceM}m from pin</span>
                  {activePhoto.author && <span>• {activePhoto.author}</span>}
                </p>
              </div>

              {photos.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {photos.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      className={`w-16 h-12 rounded-lg overflow-hidden border-2 shrink-0 ${
                        idx === activeIndex ? 'border-indigo-500' : 'border-slate-700 opacity-70'
                      }`}
                    >
                      <img src={p.thumbUrl} alt={p.title} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="h-44 flex flex-col items-center justify-center gap-2 text-center p-4 bg-slate-950 rounded-xl border border-slate-800">
              <Camera className="w-7 h-7 text-slate-500" />
              <p className="text-xs font-semibold text-slate-300">
                No open Wikimedia street photos found within 2 km of this pin.
              </p>
              <p className="text-[11px] text-slate-500">
                Use 360° Panorama View below for full street coverage.
              </p>
            </div>
          )}

          <a
            href={externalPanoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open 360° Street View Panorama
          </a>
        </div>
      </div>
    </div>
  );
};

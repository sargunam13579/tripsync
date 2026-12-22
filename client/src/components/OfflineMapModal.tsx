import React, { useEffect, useRef, useState } from 'react';
import { Download, HardDrive, MapPin, Trash2, X, Loader2 } from 'lucide-react';
import {
  clearOfflineTilesAndRegions,
  downloadRegionTiles,
  getCachedTileCount,
  getSavedOfflineRegions,
  OfflineMapRegion,
  removeOfflineRegionRecord
} from '../utils/offlineTiles';

interface OfflineMapModalProps {
  isOpen: boolean;
  center: { lat: number; lng: number; name?: string };
  onClose: () => void;
  onJumpToRegion?: (lat: number, lng: number) => void;
}

/** Downloads and manages offline OpenStreetMap tile regions stored in CacheStorage. */
export const OfflineMapModal: React.FC<OfflineMapModalProps> = ({
  isOpen,
  center,
  onClose,
  onJumpToRegion
}) => {
  const [regions, setRegions] = useState<OfflineMapRegion[]>([]);
  const [cachedCount, setCachedCount] = useState(0);
  const [regionName, setRegionName] = useState('');
  const [radiusKm, setRadiusKm] = useState(4);
  const [isDownloading, setIsDownloading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refreshStats = async () => {
    setRegions(getSavedOfflineRegions());
    const count = await getCachedTileCount();
    setCachedCount(count);
  };

  useEffect(() => {
    if (isOpen) {
      setRegionName(center.name?.split(',')[0] || `Area (${center.lat.toFixed(2)}, ${center.lng.toFixed(2)})`);
      refreshStats();
    }
    return () => {
      abortRef.current?.abort();
    };
  }, [isOpen, center.lat, center.lng, center.name]);

  if (!isOpen) return null;

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setProgress({ done: 0, total: 1 });
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await downloadRegionTiles({
        name: regionName.trim() || 'Offline Map Area',
        lat: center.lat,
        lng: center.lng,
        radiusKm,
        signal: ctrl.signal,
        onProgress: (done, total) => setProgress({ done, total })
      });
      await refreshStats();
    } finally {
      setIsDownloading(false);
      setProgress(null);
      abortRef.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-extrabold text-white">Offline Maps Manager</h3>
          </div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto">
          <div className="bg-slate-800/60 border border-slate-700 rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">Download Current Map Area</span>
              <span className="text-[11px] text-emerald-400 font-mono">{cachedCount} tiles cached</span>
            </div>

            <input
              type="text"
              value={regionName}
              onChange={(e) => setRegionName(e.target.value)}
              placeholder="Area Name (e.g. Ooty / Kodaikanal)"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
            />

            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400">Radius:</span>
              {[2, 4, 6].map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => setRadiusKm(km)}
                  className={`px-2.5 py-1 rounded-lg font-bold border ${
                    radiusKm === km
                      ? 'bg-indigo-600 border-indigo-400 text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                >
                  {km} km
                </button>
              ))}
            </div>

            {isDownloading && progress ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-indigo-300 font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Caching tiles for offline use...
                  </span>
                  <span>
                    {progress.done} / {progress.total}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleDownload}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg"
              >
                <Download className="w-4 h-4" /> Download Area Offline
              </button>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300">Saved Offline Regions ({regions.length})</span>
              {cachedCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearOfflineTilesAndRegions();
                    await refreshStats();
                  }}
                  className="text-[11px] font-semibold text-rose-400 hover:underline"
                >
                  Clear Cache
                </button>
              )}
            </div>

            {regions.length === 0 ? (
              <p className="text-xs text-slate-500 bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                No offline areas downloaded yet. Download before entering low-signal zones.
              </p>
            ) : (
              <div className="space-y-2">
                {regions.map((r) => (
                  <div
                    key={r.id}
                    className="bg-slate-800/70 border border-slate-700 rounded-xl p-2.5 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToRegion?.(r.lat, r.lng);
                        onClose();
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-xs font-bold text-white truncate flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        {r.name}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {r.radiusKm} km radius • {r.tileCount} tiles
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        removeOfflineRegionRecord(r.id);
                        setRegions(getSavedOfflineRegions());
                      }}
                      className="w-8 h-8 rounded-full text-rose-400 hover:bg-rose-600/20 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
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

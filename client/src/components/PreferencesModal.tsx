import React, { useState } from 'react';
import { Settings, Save, Check } from 'lucide-react';
import { UserPreferences } from '../types';

interface PreferencesModalProps {
  preferences: UserPreferences;
  userName?: string;
  onSave: (prefs: UserPreferences, nextUserName?: string) => Promise<void> | void;
  onClose: () => void;
}

export const PreferencesModal: React.FC<PreferencesModalProps> = ({
  preferences,
  userName = 'Traveler',
  onSave,
  onClose
}) => {
  const [form, setForm] = useState<UserPreferences>({ ...preferences });
  const [displayName, setDisplayName] = useState(userName);
  const [savedMsg, setSavedMsg] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(form, displayName.trim() || 'Traveler');
    setSavedMsg(true);
    setTimeout(() => {
      setSavedMsg(false);
      onClose();
    }, 900);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-lg space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <Settings className="w-5 h-5 text-indigo-400" />
            <span>Profile & Settings</span>
          </h3>
          <button onClick={onClose} className="text-slate-400 hover:text-white text-xs">✕ Close</button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs text-slate-400 block mb-1">Your Display Name (Shown on Group Map)</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Sago"
              className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Default Travel Mode</label>
              <select
                value={form.travel_mode}
                onChange={(e) => setForm({ ...form, travel_mode: e.target.value as any })}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
              >
                <option value="driving">Driving (Car)</option>
                <option value="two_wheeler">2-Wheeler (Bike)</option>
                <option value="walking">Walking</option>
                <option value="transit">Public Transit</option>
                <option value="cycling">Cycling</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">AI Voice Assistant Name</label>
              <input
                type="text"
                value={form.voice_name}
                onChange={(e) => setForm({ ...form, voice_name: e.target.value })}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Dietary Preference</label>
              <select
                value={form.dietary_preference}
                onChange={(e) => setForm({ ...form, dietary_preference: e.target.value as any })}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
              >
                <option value="all">All Foods</option>
                <option value="vegetarian">Pure Vegetarian</option>
                <option value="non_vegetarian">Non-Vegetarian</option>
                <option value="vegan">Vegan</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Distance Units</label>
              <select
                value={form.units}
                onChange={(e) => setForm({ ...form, units: e.target.value as any })}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-xs text-white"
              >
                <option value="km">Kilometers (km)</option>
                <option value="mi">Miles (mi)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.avoid_tolls}
                onChange={(e) => setForm({ ...form, avoid_tolls: e.target.checked })}
                className="rounded border-slate-700 bg-slate-800 text-indigo-600 focus:ring-0"
              />
              <span>Avoid Toll Roads in Navigation</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.avoid_highways}
                onChange={(e) => setForm({ ...form, avoid_highways: e.target.checked })}
                className="rounded border-slate-700 bg-slate-800 text-indigo-600 focus:ring-0"
              />
              <span>Avoid Highways (Prefer Local Roads)</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            {savedMsg && (
              <span className="text-xs text-emerald-400 flex items-center gap-1 font-bold my-auto mr-auto">
                <Check className="w-4 h-4" /> Preferences Saved!
              </span>
            )}
            <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg flex items-center gap-1">
              <Save className="w-4 h-4" /> Save Preferences
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

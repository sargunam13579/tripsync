import React, { useState, useRef } from 'react';
import { ArrowLeft, Camera, Save, Check, Settings, User as UserIcon } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { User, UserPreferences } from '../types';

interface ProfilePageProps {
  user: User;
  preferences: UserPreferences;
  onSaveProfile: (
    profile: { name: string; age: number | null; gender: string; avatar: string },
    prefs: UserPreferences
  ) => Promise<void> | void;
  onBack: () => void;
}

function resizeDataUrlToAvatar(srcUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 256;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      } else {
        resolve(srcUrl);
      }
    };
    img.onerror = () => resolve(srcUrl);
    img.src = srcUrl;
  });
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  user,
  preferences,
  onSaveProfile,
  onBack
}) => {
  const [name, setName] = useState(user.name || 'Traveler');
  const [age, setAge] = useState<string>(user.age ? String(user.age) : '');
  const [gender, setGender] = useState<string>(user.gender || '');
  const [avatar, setAvatar] = useState<string>(user.avatar || '');
  const [form, setForm] = useState<UserPreferences>({ ...preferences });
  const [savedMsg, setSavedMsg] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handlePickPhoto = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapacitorCamera.getPhoto({
          quality: 75,
          width: 320,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt
        });
        if (photo.dataUrl) {
          const resized = await resizeDataUrlToAvatar(photo.dataUrl);
          setAvatar(resized);
          return;
        }
      } catch {
        // Fall through to file input if native picker dismissed/unavailable
      }
    }
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const resized = await resizeDataUrlToAvatar(reader.result);
        setAvatar(resized);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const parsedAge = age.trim() ? parseInt(age.trim(), 10) : null;
    const cleanName = name.trim() || 'Traveler';
    const nextAvatar =
      avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanName)}`;
    try {
      await onSaveProfile(
        {
          name: cleanName,
          age: parsedAge && Number.isFinite(parsedAge) && parsedAge > 0 ? parsedAge : null,
          gender: gender.trim(),
          avatar: nextAvatar
        },
        form
      );
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const genderOptions = ['Male', 'Female', 'Other', 'Prefer not to say'];

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="px-3 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-xs font-bold text-slate-200 flex items-center gap-1.5"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
        <h2 className="text-lg font-extrabold text-white">Profile & Settings</h2>
        <div className="w-14" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Profile Details Card */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl">
          {/* Avatar Upload */}
          <div className="flex flex-col items-center gap-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="relative">
              {avatar ? (
                <img
                  src={avatar}
                  alt={name}
                  className="w-24 h-24 rounded-full object-cover border-2 border-indigo-500 bg-slate-800 shadow-lg"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-slate-800 border-2 border-indigo-500 flex items-center justify-center text-indigo-300">
                  <UserIcon className="w-10 h-10" />
                </div>
              )}
              <button
                type="button"
                onClick={handlePickPhoto}
                className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white border-2 border-slate-900 flex items-center justify-center shadow-lg"
                title="Change Profile Picture"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={handlePickPhoto}
              className="text-xs font-semibold text-indigo-400 hover:text-indigo-300"
            >
              Upload / Take Profile Photo
            </button>
          </div>

          {/* Name, Age, Gender Fields */}
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1.5">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1.5">Age</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="e.g. 22"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 block mb-1.5">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="">Select gender</option>
                  {genderOptions.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Navigation & App Settings Section (kept inside Profile) */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Settings className="w-4 h-4 text-indigo-400" />
            <span>Navigation & Travel Settings</span>
          </h3>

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
        </div>

        {/* Save Action Bar */}
        <div className="flex items-center gap-3">
          {savedMsg && (
            <span className="text-xs text-emerald-400 flex items-center gap-1 font-bold">
              <Check className="w-4 h-4" /> Profile Saved!
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="ml-auto w-full sm:w-auto px-6 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-lg flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" /> Save Profile & Settings
          </button>
        </div>
      </form>
    </div>
  );
};

import React, { useState, useRef } from 'react';
import { Camera, Save, Check, User as UserIcon, Wrench, AlertTriangle, Smartphone, Globe2 } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Camera as CapacitorCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { User, UserPreferences } from '../types';

interface ProfilePageProps {
  user: User;
  preferences: UserPreferences;
  garageAlertCount?: number;
  onOpenGarage?: () => void;
  passportStats?: { totalKm: number; citiesCount: number };
  onOpenPassport?: () => void;
  onSaveProfile: (
    profile: { name: string; age: number | null; gender: string; avatar: string; upi_id?: string },
    prefs: UserPreferences
  ) => Promise<void> | void;
  onBack?: () => void;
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
  garageAlertCount = 0,
  onOpenGarage,
  passportStats,
  onOpenPassport,
  onSaveProfile
}) => {
  const [name, setName] = useState(user.name || 'Traveler');
  const [age, setAge] = useState<string>(user.age ? String(user.age) : '');
  const [gender, setGender] = useState<string>(user.gender || '');
  const [upiId, setUpiId] = useState<string>(user.upi_id || '');
  const [avatar, setAvatar] = useState<string>(user.avatar || '');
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
          upi_id: upiId.trim(),
          avatar: nextAvatar
        },
        preferences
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
      <div className="flex items-center justify-center">
        <h2 className="text-lg font-extrabold text-white">Profile</h2>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Profile Details Card */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-5 shadow-xl">
          {/* Avatar Upload */}
          <div className="flex flex-col items-center">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="relative cursor-pointer" onClick={handlePickPhoto}>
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
                onClick={(e) => {
                  e.stopPropagation();
                  handlePickPhoto();
                }}
                className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white border-2 border-slate-900 flex items-center justify-center shadow-lg"
                title="Change Profile Picture"
                aria-label="Change Profile Picture"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>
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

            <div>
              <label className="text-xs font-semibold text-slate-400 flex items-center gap-1.5 mb-1.5">
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                <span>UPI ID for Instant Split Payments (Optional)</span>
              </label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g., name@okaxis or 9876543210@ybl"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* My Garage, Fuel Logbook & Service Reminders Quick Access */}
        {onOpenGarage && (
          <button
            type="button"
            onClick={onOpenGarage}
            className="w-full bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-xl transition-all active:scale-[0.99]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
                <Wrench className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <h3 className="text-sm font-extrabold text-white truncate">My Garage &amp; Fuel Logbook</h3>
                <p className="text-[11px] text-slate-400 truncate">
                  Track mileage, petrol/EV refills &amp; Insurance / PUC / Service due dates
                </p>
              </div>
            </div>
            {garageAlertCount > 0 ? (
              <span className="px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-black flex items-center gap-1 shrink-0">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{garageAlertCount} Due</span>
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full bg-slate-800 text-xs font-bold text-cyan-300 shrink-0">
                Open
              </span>
            )}
          </button>
        )}

        {/* Travel Passport & Monthly KM Analytics Card */}
        {onOpenPassport && (
          <button
            type="button"
            onClick={onOpenPassport}
            className="w-full bg-slate-900/90 hover:bg-slate-800/90 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3 shadow-xl transition-all active:scale-[0.99]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 flex items-center justify-center shrink-0">
                <Globe2 className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <h3 className="text-sm font-extrabold text-white truncate">Travel Passport &amp; KM Analytics</h3>
                <p className="text-[11px] text-slate-400 truncate">
                  Monthly KM driven, avg speed, top places visited &amp; CO₂ saved
                </p>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-xs font-black text-cyan-300 shrink-0">
              {passportStats ? `${passportStats.totalKm} km · ${passportStats.citiesCount}` : 'View'}
            </span>
          </button>
        )}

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
            <Save className="w-4 h-4" /> Save Profile
          </button>
        </div>
      </form>
    </div>
  );
};

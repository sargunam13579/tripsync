import React, { useEffect, useState, useMemo } from 'react';
import { ShieldAlert, ShieldCheck, PhoneCall, Cross, Navigation, Plus } from 'lucide-react';
import { EmergencyContact, Place, SafeCheckInSession } from '../types';
import { getDistanceKm } from '../utils/geo';
import { formatCountdownMmSs } from './SafeRideModal';

interface SOSModuleProps {
  userLocation: { lat: number; lng: number } | null;
  emergencyContacts: EmergencyContact[];
  places?: Place[];
  safeCheckIn?: SafeCheckInSession | null;
  onOpenSafeRide?: () => void;
  onTriggerSOS: () => Promise<any>;
  onAddContact: (contact: any) => Promise<void> | void;
  onNavigateToHospital: (lat: number, lng: number, name: string) => void;
}

export const SOSModule: React.FC<SOSModuleProps> = ({
  userLocation,
  emergencyContacts,
  places = [],
  safeCheckIn = null,
  onOpenSafeRide,
  onTriggerSOS,
  onAddContact,
  onNavigateToHospital
}) => {
  const [holding, setHolding] = useState(false);
  const [holdTimer, setHoldTimer] = useState<any>(null);
  const [sosTriggered, setSosTriggered] = useState(false);
  const [serverFacilities, setServerFacilities] = useState<any[] | null>(null);
  const [showAddContact, setShowAddContact] = useState(false);
  const [contactForm, setContactForm] = useState({ name: '', phone: '', relationship: 'Family' });
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!safeCheckIn) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [safeCheckIn]);

  const startHold = () => {
    setHolding(true);
    const timer = setTimeout(async () => {
      setSosTriggered(true);
      try {
        const res = await onTriggerSOS();
        if (res?.data?.nearestFacilities) {
          setServerFacilities(res.data.nearestFacilities);
        }
      } catch {}
    }, 2000);
    setHoldTimer(timer);
  };

  const stopHold = () => {
    setHolding(false);
    if (holdTimer) clearTimeout(holdTimer);
  };

  const nearbyFacilities = useMemo(() => {
    if (serverFacilities && serverFacilities.length > 0) {
      return serverFacilities.map((f) => ({
        name: f.name,
        type: f.subcategory === 'hospital' ? 'Hospital' : 'Essential / Care',
        distanceKm: f.distanceKm ?? 0,
        phone: f.phone || '112',
        address: f.address || '',
        lat: f.lat,
        lng: f.lng
      }));
    }

    const baseLat = userLocation?.lat ?? 13.0827;
    const baseLng = userLocation?.lng ?? 80.2707;
    const essentialPlaces = places.filter((p) => p.category === 'essential');
    if (essentialPlaces.length > 0) {
      return essentialPlaces
        .map((p) => ({
          name: p.name,
          type: p.subcategory === 'hospital' ? 'Hospital' : 'Emergency & Fuel',
          distanceKm: Math.round(getDistanceKm(baseLat, baseLng, p.lat, p.lng) * 10) / 10,
          phone: p.phone || '112',
          address: p.address || '',
          lat: p.lat,
          lng: p.lng
        }))
        .sort((a, b) => a.distanceKm - b.distanceKm);
    }

    return [
      {
        name: 'Apollo Speciality Hospital Highway Trauma Care',
        type: 'Hospital',
        distanceKm: Math.round(getDistanceKm(baseLat, baseLng, 12.84, 80.06) * 10) / 10,
        phone: '+91 1066',
        address: 'GST Road Highway Corridor',
        lat: 12.84,
        lng: 80.06
      },
      {
        name: 'National Emergency Helpline (Police / Ambulance)',
        type: 'Emergency 112',
        distanceKm: 0,
        phone: '112 / 100 / 108',
        address: 'Pan-India Emergency Response',
        lat: baseLat,
        lng: baseLng
      }
    ];
  }, [serverFacilities, places, userLocation]);

  return (
    <div className="p-4 max-w-4xl mx-auto space-y-6">
      {/* Emergency Header */}
      <div className="bg-gradient-to-r from-rose-950 via-slate-900 to-rose-950 border border-rose-600/40 p-6 rounded-2xl shadow-2xl flex flex-col sm:flex-row items-center justify-between gap-6">
        <div>
          <span className="text-[10px] font-bold tracking-widest uppercase px-2.5 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/40">
            EMERGENCY SAFETY HUBS
          </span>
          <h2 className="text-2xl font-black text-white mt-2 flex items-center gap-2">
            <ShieldAlert className="w-7 h-7 text-rose-500 animate-pulse" />
            <span>Emergency SOS System</span>
          </h2>
          <p className="text-xs text-rose-200 mt-1">
            Instantly broadcast emergency location to your group & auto-navigate to nearest medical care.
          </p>
        </div>

        {/* SOS Button with Hold Protection */}
        <div className="text-center">
          <button
            onMouseDown={startHold}
            onMouseUp={stopHold}
            onMouseLeave={stopHold}
            onTouchStart={startHold}
            onTouchEnd={stopHold}
            className={`w-28 h-28 rounded-full font-black text-sm flex flex-col items-center justify-center transition-all duration-300 shadow-2xl ${
              sosTriggered
                ? 'bg-emerald-600 text-white animate-pulse border-4 border-emerald-400 shadow-emerald-500/50'
                : holding
                  ? 'bg-rose-500 text-white scale-105 border-4 border-rose-300 shadow-rose-500/80'
                  : 'bg-rose-600 hover:bg-rose-500 text-white border-4 border-rose-400 shadow-rose-600/50'
            }`}
          >
            <ShieldAlert className="w-8 h-8 mb-1" />
            <span>{sosTriggered ? 'SOS SENT!' : holding ? 'HOLD 2s...' : 'HOLD SOS'}</span>
          </button>
          <span className="text-[10px] text-slate-400 block mt-2 font-medium">Press & hold 2s to activate</span>
        </div>
      </div>

      {/* Night Solo Safety: Safe-Ride Check-In Timer Card */}
      {onOpenSafeRide && (
        <div className="bg-slate-900/90 border border-emerald-500/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xl">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                safeCheckIn
                  ? 'bg-emerald-500 text-slate-950 animate-pulse'
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
              }`}
            >
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
                <span>Safe-Ride Night Check-In Timer</span>
                {safeCheckIn && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-mono">
                    {formatCountdownMmSs(Math.max(0, safeCheckIn.checkInAt - nowMs))}
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {safeCheckIn
                  ? 'Guard active — auto-alerts friends & SOS contacts if check-in is missed'
                  : 'Set 15m / 30m / Arrival check-in timer when travelling solo at night'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSafeRide}
            className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow shrink-0 active:scale-95"
          >
            {safeCheckIn ? "I'm Safe / Manage" : 'Start Check-In'}
          </button>
        </div>
      )}

      {/* Emergency Status Banner */}
      {sosTriggered && (
        <div className="bg-rose-950/80 border-2 border-rose-500 p-4 rounded-xl flex items-center justify-between text-rose-200 text-xs font-bold animate-pulse">
          <span>🚨 SOS Alert Active! Live emergency GPS coordinates broadcasted to trip members & logged on server.</span>
          <button onClick={() => setSosTriggered(false)} className="px-3 py-1 bg-slate-800 text-white rounded">
            Dismiss
          </button>
        </div>
      )}

      {/* Grid: Nearest Emergency Facilities & Emergency Contacts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Nearest Hospitals & Police */}
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Cross className="w-5 h-5 text-rose-400" />
            <span>Nearest Medical & Emergency Hubs</span>
          </h3>

          <div className="space-y-3">
            {nearbyFacilities.map((fac, idx) => (
              <div key={idx} className="bg-slate-800/80 border border-slate-700/80 p-4 rounded-xl space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/30">
                      {fac.type}
                    </span>
                    <h4 className="text-sm font-bold text-white mt-1">{fac.name}</h4>
                  </div>
                  <span className="text-xs font-bold text-emerald-400 font-mono">{fac.distanceKm} km</span>
                </div>

                <p className="text-xs text-slate-300">{fac.address}</p>
                <div className="flex items-center gap-2 text-xs font-mono text-indigo-400">
                  <PhoneCall className="w-3.5 h-3.5" />
                  <a href={`tel:${fac.phone.split('/')[0].trim()}`} className="hover:underline">
                    {fac.phone}
                  </a>
                </div>

                <button
                  onClick={() => onNavigateToHospital(fac.lat, fac.lng, fac.name)}
                  className="w-full bg-rose-600 hover:bg-rose-500 text-white font-bold py-2 rounded-lg text-xs shadow-md flex items-center justify-center gap-1 mt-2"
                >
                  <Navigation className="w-4 h-4" /> Navigate Now
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Emergency Contacts Manager */}
        <div className="bg-slate-900/90 border border-slate-800 p-5 rounded-2xl shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <PhoneCall className="w-5 h-5 text-indigo-400" />
              <span>Emergency Contacts</span>
            </h3>
            <button
              onClick={() => setShowAddContact(true)}
              className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs border border-slate-700 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>

          {emergencyContacts.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              No emergency contacts saved yet. Add a family member or friend for quick dialing.
            </div>
          ) : (
            <div className="space-y-3">
              {emergencyContacts.map((c) => (
                <div
                  key={c.id}
                  className="bg-slate-800/80 border border-slate-700/80 p-3.5 rounded-xl flex items-center justify-between"
                >
                  <div>
                    <h4 className="text-sm font-bold text-white">{c.name}</h4>
                    <a href={`tel:${c.phone}`} className="text-xs text-indigo-400 font-mono mt-0.5 hover:underline block">
                      {c.phone}
                    </a>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded-full bg-slate-700 text-slate-300 font-medium">
                    {c.relationship}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Add Contact Modal */}
      {showAddContact && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-sm space-y-4">
            <h3 className="text-lg font-bold text-white">Add Emergency Contact</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Contact Name</label>
                <input
                  type="text"
                  placeholder="e.g. Appa / Karthik"
                  value={contactForm.name}
                  onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Phone Number</label>
                <input
                  type="tel"
                  placeholder="+91 98765 43210"
                  value={contactForm.phone}
                  onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Relationship</label>
                <select
                  value={contactForm.relationship}
                  onChange={(e) => setContactForm({ ...contactForm, relationship: e.target.value })}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-sm text-white"
                >
                  <option value="Family">Family</option>
                  <option value="Friend">Friend</option>
                  <option value="Partner">Partner</option>
                  <option value="Medical">Medical</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setShowAddContact(false)} className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold">
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!contactForm.name.trim() || !contactForm.phone.trim()) return;
                  await onAddContact(contactForm);
                  setContactForm({ name: '', phone: '', relationship: 'Family' });
                  setShowAddContact(false);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-lg"
              >
                Save Contact
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

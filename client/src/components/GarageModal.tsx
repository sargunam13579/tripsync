import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Bike,
  Calendar,
  Car,
  CheckCircle2,
  Fuel,
  Gauge,
  Plus,
  ShieldCheck,
  Trash2,
  Wrench,
  X
} from 'lucide-react';
import { FuelLogEntry, GarageVehicle } from '../types';
import { useBackHandler } from '../utils/backNavigation';
import {
  computeVehicleStats,
  evaluateVehicleReminders,
  getGarageFuelLogs,
  getGarageVehicles,
  saveGarageFuelLogs,
  saveGarageVehicles
} from '../utils/garageStore';

interface GarageModalProps {
  isOpen: boolean;
  userId: string;
  onVehiclesChanged?: (vehicles: GarageVehicle[]) => void;
  onClose: () => void;
}

export const GarageModal: React.FC<GarageModalProps> = ({
  isOpen,
  userId,
  onVehiclesChanged,
  onClose
}) => {
  const [vehicles, setVehicles] = useState<GarageVehicle[]>(() => getGarageVehicles(userId));
  const [logs, setLogs] = useState<FuelLogEntry[]>(() => getGarageFuelLogs(userId));
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(() => getGarageVehicles(userId)[0]?.id || '');

  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [showLogFuel, setShowLogFuel] = useState(false);
  const [showEditReminders, setShowEditReminders] = useState(false);

  const [vForm, setVForm] = useState({
    name: '',
    vehicleKind: 'bike' as 'bike' | 'car' | 'ev',
    fuelType: 'petrol' as 'petrol' | 'diesel' | 'ev',
    plateNo: '',
    odometerKm: '',
    insuranceDue: '',
    pucDue: '',
    nextServiceDate: '',
    nextServiceKm: ''
  });

  const [logForm, setLogForm] = useState({
    odometerKm: '',
    litresOrKwh: '',
    costRs: '',
    note: ''
  });

  const [remForm, setRemForm] = useState({
    odometerKm: '',
    insuranceDue: '',
    pucDue: '',
    nextServiceDate: '',
    nextServiceKm: ''
  });

  useBackHandler(showAddVehicle, () => setShowAddVehicle(false), 92);
  useBackHandler(showLogFuel, () => setShowLogFuel(false), 91);
  useBackHandler(showEditReminders, () => setShowEditReminders(false), 90);
  useBackHandler(isOpen && !showAddVehicle && !showLogFuel && !showEditReminders, onClose, 87);

  useEffect(() => {
    const loadedV = getGarageVehicles(userId);
    const loadedL = getGarageFuelLogs(userId);
    setVehicles(loadedV);
    setLogs(loadedL);
    setSelectedVehicleId(loadedV[0]?.id || '');
  }, [userId]);

  if (!isOpen) return null;

  const activeVehicle = vehicles.find((v) => v.id === selectedVehicleId) || vehicles[0] || null;
  const stats = activeVehicle ? computeVehicleStats(activeVehicle.id, logs) : null;
  const reminders = activeVehicle ? evaluateVehicleReminders(activeVehicle) : [];
  const activeLogs = activeVehicle
    ? logs.filter((l) => l.vehicleId === activeVehicle.id).sort((a, b) => b.odometerKm - a.odometerKm)
    : [];

  const unitLabel = activeVehicle?.fuelType === 'ev' ? 'kWh' : 'L';
  const mileageUnit = activeVehicle?.fuelType === 'ev' ? 'km/kWh' : 'km/L';

  const handleCreateVehicle = () => {
    const cleanName = vForm.name.trim();
    if (!cleanName) return;
    const odo = Math.max(0, Number(vForm.odometerKm) || 0);
    const srvKm = Number(vForm.nextServiceKm) > 0 ? Number(vForm.nextServiceKm) : undefined;
    const newV: GarageVehicle = {
      id: `veh-${Date.now()}`,
      name: cleanName,
      vehicleKind: vForm.vehicleKind,
      fuelType: vForm.vehicleKind === 'ev' ? 'ev' : vForm.fuelType,
      plateNo: vForm.plateNo.trim().toUpperCase() || undefined,
      odometerKm: odo,
      insuranceDue: vForm.insuranceDue || undefined,
      pucDue: vForm.pucDue || undefined,
      nextServiceDate: vForm.nextServiceDate || undefined,
      nextServiceKm: srvKm,
      createdAt: new Date().toISOString()
    };
    const nextVehicles = [newV, ...vehicles];
    setVehicles(nextVehicles);
    saveGarageVehicles(userId, nextVehicles);
    onVehiclesChanged?.(nextVehicles);
    setSelectedVehicleId(newV.id);
    setVForm({
      name: '',
      vehicleKind: 'bike',
      fuelType: 'petrol',
      plateNo: '',
      odometerKm: '',
      insuranceDue: '',
      pucDue: '',
      nextServiceDate: '',
      nextServiceKm: ''
    });
    setShowAddVehicle(false);
  };

  const handleAddFuelLog = () => {
    if (!activeVehicle) return;
    const odo = Number(logForm.odometerKm);
    const qty = Number(logForm.litresOrKwh);
    const cost = Number(logForm.costRs);
    if (!Number.isFinite(odo) || odo <= 0 || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost <= 0) {
      alert('Please enter valid Odometer, Quantity, and Cost.');
      return;
    }
    const entry: FuelLogEntry = {
      id: `fuel-${Date.now()}`,
      vehicleId: activeVehicle.id,
      odometerKm: odo,
      litresOrKwh: qty,
      costRs: cost,
      fullTank: true,
      date: new Date().toISOString(),
      note: logForm.note.trim() || undefined
    };
    const nextLogs = [entry, ...logs];
    setLogs(nextLogs);
    saveGarageFuelLogs(userId, nextLogs);

    if (odo > (activeVehicle.odometerKm || 0)) {
      const nextVehicles = vehicles.map((v) => (v.id === activeVehicle.id ? { ...v, odometerKm: odo } : v));
      setVehicles(nextVehicles);
      saveGarageVehicles(userId, nextVehicles);
      onVehiclesChanged?.(nextVehicles);
    }

    setLogForm({ odometerKm: '', litresOrKwh: '', costRs: '', note: '' });
    setShowLogFuel(false);
  };

  const handleDeleteLog = (logId: string) => {
    const nextLogs = logs.filter((l) => l.id !== logId);
    setLogs(nextLogs);
    saveGarageFuelLogs(userId, nextLogs);
  };

  const handleDeleteVehicle = (vehicleId: string) => {
    const nextVehicles = vehicles.filter((v) => v.id !== vehicleId);
    const nextLogs = logs.filter((l) => l.vehicleId !== vehicleId);
    setVehicles(nextVehicles);
    setLogs(nextLogs);
    saveGarageVehicles(userId, nextVehicles);
    saveGarageFuelLogs(userId, nextLogs);
    onVehiclesChanged?.(nextVehicles);
    setSelectedVehicleId(nextVehicles[0]?.id || '');
  };

  const openRemindersEditor = () => {
    if (!activeVehicle) return;
    setRemForm({
      odometerKm: String(activeVehicle.odometerKm || 0),
      insuranceDue: activeVehicle.insuranceDue || '',
      pucDue: activeVehicle.pucDue || '',
      nextServiceDate: activeVehicle.nextServiceDate || '',
      nextServiceKm: activeVehicle.nextServiceKm ? String(activeVehicle.nextServiceKm) : ''
    });
    setShowEditReminders(true);
  };

  const handleSaveReminders = () => {
    if (!activeVehicle) return;
    const nextVehicles = vehicles.map((v) =>
      v.id === activeVehicle.id
        ? {
            ...v,
            odometerKm: Math.max(0, Number(remForm.odometerKm) || v.odometerKm),
            insuranceDue: remForm.insuranceDue || undefined,
            pucDue: remForm.pucDue || undefined,
            nextServiceDate: remForm.nextServiceDate || undefined,
            nextServiceKm: Number(remForm.nextServiceKm) > 0 ? Number(remForm.nextServiceKm) : undefined
          }
        : v
    );
    setVehicles(nextVehicles);
    saveGarageVehicles(userId, nextVehicles);
    onVehiclesChanged?.(nextVehicles);
    setShowEditReminders(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-slate-900 border border-slate-700/90 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/40 flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-white truncate">My Garage &amp; Fuel Logbook</h3>
              <p className="text-[10.5px] text-slate-400 truncate">
                Mileage tracker, petrol/EV fills &amp; Insurance/PUC/Service dues
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAddVehicle((v) => !v)}
              className="px-3 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Vehicle</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              aria-label="Close Garage"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-4">
          {showAddVehicle ? (
            <div className="bg-slate-800/80 border border-indigo-500/40 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black uppercase tracking-wider text-indigo-300">Add Vehicle</h4>
                <button
                  type="button"
                  onClick={() => setShowAddVehicle(false)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'bike' as const, label: 'Bike', icon: Bike },
                  { id: 'car' as const, label: 'Car', icon: Car },
                  { id: 'ev' as const, label: 'EV', icon: BatteryCharging }
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = vForm.vehicleKind === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setVForm((f) => ({
                          ...f,
                          vehicleKind: opt.id,
                          fuelType: opt.id === 'ev' ? 'ev' : f.fuelType === 'ev' ? 'petrol' : f.fuelType
                        }))
                      }
                      className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        active ? 'bg-indigo-600/30 border-indigo-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Model (e.g. Classic 350)"
                  value={vForm.name}
                  onChange={(e) => setVForm({ ...vForm, name: e.target.value })}
                  className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Reg No (e.g. TN09AB1234)"
                  value={vForm.plateNo}
                  onChange={(e) => setVForm({ ...vForm, plateNo: e.target.value })}
                  className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white uppercase"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  placeholder="Current Odometer (km)"
                  value={vForm.odometerKm}
                  onChange={(e) => setVForm({ ...vForm, odometerKm: e.target.value })}
                  className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
                {vForm.vehicleKind !== 'ev' ? (
                  <select
                    value={vForm.fuelType}
                    onChange={(e) => setVForm({ ...vForm, fuelType: e.target.value as 'petrol' | 'diesel' })}
                    className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  >
                    <option value="petrol">Petrol</option>
                    <option value="diesel">Diesel</option>
                  </select>
                ) : (
                  <div className="bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-emerald-300 font-bold flex items-center">
                    Electric (kWh)
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400 block mb-0.5">Insurance Due Date</span>
                  <input
                    type="date"
                    value={vForm.insuranceDue}
                    onChange={(e) => setVForm({ ...vForm, insuranceDue: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400 block mb-0.5">PUC / Emission Due</span>
                  <input
                    type="date"
                    value={vForm.pucDue}
                    onChange={(e) => setVForm({ ...vForm, pucDue: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[10px] text-slate-400 block mb-0.5">Next Service Date</span>
                  <input
                    type="date"
                    value={vForm.nextServiceDate}
                    onChange={(e) => setVForm({ ...vForm, nextServiceDate: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-slate-400 block mb-0.5">Next Service Odo (km)</span>
                  <input
                    type="number"
                    placeholder="e.g. 15000"
                    value={vForm.nextServiceKm}
                    onChange={(e) => setVForm({ ...vForm, nextServiceKm: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={handleCreateVehicle}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold"
              >
                Save Vehicle to Garage
              </button>
            </div>
          ) : vehicles.length === 0 ? (
            <div className="text-center py-8 px-4 bg-slate-800/40 border border-slate-800 rounded-2xl space-y-3">
              <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-300 mx-auto flex items-center justify-center">
                <Bike className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-extrabold text-white">No Vehicles Saved Yet</h4>
              <p className="text-xs text-slate-400">
                Add your Bike, Car, or EV to automatically compute real mileage, ₹/km running cost, and Insurance/PUC/Service reminders.
              </p>
              <button
                type="button"
                onClick={() => setShowAddVehicle(true)}
                className="px-4 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Add Your First Vehicle</span>
              </button>
            </div>
          ) : (
            <>
              {/* Vehicle Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {vehicles.map((v) => {
                  const selected = v.id === activeVehicle?.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVehicleId(v.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-extrabold border whitespace-nowrap flex items-center gap-1.5 transition-all shrink-0 ${
                        selected
                          ? 'bg-indigo-600 border-indigo-400 text-white shadow'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {v.vehicleKind === 'bike' ? (
                        <Bike className="w-3.5 h-3.5" />
                      ) : v.vehicleKind === 'ev' ? (
                        <BatteryCharging className="w-3.5 h-3.5" />
                      ) : (
                        <Car className="w-3.5 h-3.5" />
                      )}
                      <span>{v.name}</span>
                      {v.plateNo && <span className="opacity-70 text-[10px]">({v.plateNo})</span>}
                    </button>
                  );
                })}
              </div>

              {activeVehicle && stats && (
                <>
                  {/* Telemetry & Mileage Cards */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-2.5 text-center">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Mileage</span>
                      <span className="text-sm font-black text-emerald-400">
                        {stats.avgMileage ? `${stats.avgMileage} ${mileageUnit}` : 'Need 2+ logs'}
                      </span>
                    </div>
                    <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-2.5 text-center">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Running Cost</span>
                      <span className="text-sm font-black text-cyan-300">
                        {stats.costPerKm ? `₹${stats.costPerKm}/km` : '—'}
                      </span>
                    </div>
                    <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-2.5 text-center">
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Month Spend</span>
                      <span className="text-sm font-black text-amber-300">₹{stats.monthSpendRs.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Reminders Strip */}
                  <div className="bg-slate-800/60 border border-slate-700/80 rounded-2xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-indigo-400" />
                        <span className="text-xs font-extrabold text-white">
                          Insurance / PUC / Service · Odo {activeVehicle.odometerKm.toLocaleString()} km
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={openRemindersEditor}
                        className="text-[11px] font-bold text-cyan-300 hover:underline"
                      >
                        Edit Dates
                      </button>
                    </div>

                    {showEditReminders ? (
                      <div className="pt-1 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block">Odometer (km)</span>
                            <input
                              type="number"
                              value={remForm.odometerKm}
                              onChange={(e) => setRemForm({ ...remForm, odometerKm: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block">Next Service (km)</span>
                            <input
                              type="number"
                              value={remForm.nextServiceKm}
                              onChange={(e) => setRemForm({ ...remForm, nextServiceKm: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block">Insurance Due</span>
                            <input
                              type="date"
                              value={remForm.insuranceDue}
                              onChange={(e) => setRemForm({ ...remForm, insuranceDue: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block">PUC Due</span>
                            <input
                              type="date"
                              value={remForm.pucDue}
                              onChange={(e) => setRemForm({ ...remForm, pucDue: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                            />
                          </label>
                        </div>
                        <label className="block">
                          <span className="text-[10px] text-slate-400 block">Next Service Date</span>
                          <input
                            type="date"
                            value={remForm.nextServiceDate}
                            onChange={(e) => setRemForm({ ...remForm, nextServiceDate: e.target.value })}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"
                          />
                        </label>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowEditReminders(false)}
                            className="px-3 py-1 rounded-lg bg-slate-900 text-xs text-slate-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveReminders}
                            className="px-3 py-1 rounded-lg bg-indigo-600 text-xs font-bold text-white"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : reminders.length > 0 ? (
                      <div className="space-y-1.5">
                        {reminders.map((r) => (
                          <div
                            key={r.key}
                            className={`px-2.5 py-1.5 rounded-xl border text-[11px] flex items-center justify-between gap-2 ${
                              r.status === 'overdue'
                                ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                                : r.status === 'due_soon'
                                  ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                            }`}
                          >
                            <span className="font-bold flex items-center gap-1.5">
                              {r.status === 'ok' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5" />
                              )}
                              <span>{r.label}</span>
                            </span>
                            <span className="font-semibold">{r.detail}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        Tap <strong className="text-cyan-300">Edit Dates</strong> to set Insurance, PUC, or Service alerts.
                      </p>
                    )}
                  </div>

                  {/* Fuel / Charging Refill Action + Logbook */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-white flex items-center gap-1.5">
                        <Fuel className="w-4 h-4 text-emerald-400" />
                        <span>{activeVehicle.fuelType === 'ev' ? 'Charging Logbook' : 'Fuel Refill Logbook'}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setLogForm((f) => ({
                              ...f,
                              odometerKm: f.odometerKm || String(activeVehicle.odometerKm || '')
                            }));
                            setShowLogFuel((v) => !v);
                          }}
                          className="px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Log Refill</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Remove ${activeVehicle.name} from Garage?`)) {
                              handleDeleteVehicle(activeVehicle.id);
                            }
                          }}
                          className="w-8 h-8 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center"
                          title="Delete vehicle"
                          aria-label="Delete vehicle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {showLogFuel && (
                      <div className="bg-slate-800 border border-emerald-500/40 rounded-2xl p-3 space-y-2.5">
                        <div className="grid grid-cols-3 gap-2">
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block mb-0.5">Odometer (km)</span>
                            <input
                              type="number"
                              placeholder="12450"
                              value={logForm.odometerKm}
                              onChange={(e) => setLogForm({ ...logForm, odometerKm: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block mb-0.5">{unitLabel} Filled</span>
                            <input
                              type="number"
                              step="0.1"
                              placeholder={unitLabel === 'kWh' ? '4.2' : '5.5'}
                              value={logForm.litresOrKwh}
                              onChange={(e) => setLogForm({ ...logForm, litresOrKwh: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-slate-400 block mb-0.5">Cost (₹)</span>
                            <input
                              type="number"
                              placeholder="560"
                              value={logForm.costRs}
                              onChange={(e) => setLogForm({ ...logForm, costRs: e.target.value })}
                              className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                            />
                          </label>
                        </div>
                        <input
                          type="text"
                          placeholder="Station / Note (e.g., IndianOil Full Tank)"
                          value={logForm.note}
                          onChange={(e) => setLogForm({ ...logForm, note: e.target.value })}
                          className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowLogFuel(false)}
                            className="px-3 py-1.5 rounded-xl bg-slate-900 text-xs text-slate-300"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleAddFuelLog}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold text-white"
                          >
                            Save Entry
                          </button>
                        </div>
                      </div>
                    )}

                    {activeLogs.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-4 bg-slate-800/40 rounded-xl">
                        Log 2 fuel refills with odometer readings to unlock live {mileageUnit} &amp; ₹/km stats!
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {activeLogs.map((l) => (
                          <div
                            key={l.id}
                            className="bg-slate-800/70 border border-slate-700/70 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-white flex items-center gap-1.5">
                                <Gauge className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                <span>{l.odometerKm.toLocaleString()} km</span>
                                <span className="text-slate-400 font-normal">
                                  · {l.litresOrKwh} {unitLabel}
                                </span>
                              </div>
                              <div className="text-[10.5px] text-slate-400 flex items-center gap-1 mt-0.5 truncate">
                                <Calendar className="w-3 h-3 shrink-0" />
                                <span>{new Date(l.date).toLocaleDateString()}</span>
                                {l.note && <span>· {l.note}</span>}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-black text-emerald-300">₹{l.costRs}</span>
                              <button
                                type="button"
                                onClick={() => handleDeleteLog(l.id)}
                                className="text-slate-400 hover:text-rose-400 p-1"
                                aria-label="Delete fuel log"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

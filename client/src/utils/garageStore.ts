import { FuelLogEntry, GarageVehicle } from '../types';
import { getFuelPrefs, saveFuelPrefs } from './fuelEstimator';

const VEHICLES_KEY_PREFIX = 'tripsync_garage_vehicles_';
const FUEL_LOGS_KEY_PREFIX = 'tripsync_garage_logs_';
const UPI_BOOK_KEY_PREFIX = 'tripsync_upi_book_';
const PERSONAL_EXP_KEY_PREFIX = 'tripsync_personal_expenses_';

export function getGarageVehicles(userId: string): GarageVehicle[] {
  try {
    const raw = localStorage.getItem(`${VEHICLES_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGarageVehicles(userId: string, vehicles: GarageVehicle[]): void {
  try {
    localStorage.setItem(`${VEHICLES_KEY_PREFIX}${userId}`, JSON.stringify(vehicles));
  } catch {}
}

export function getGarageFuelLogs(userId: string): FuelLogEntry[] {
  try {
    const raw = localStorage.getItem(`${FUEL_LOGS_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGarageFuelLogs(userId: string, logs: FuelLogEntry[]): void {
  try {
    localStorage.setItem(`${FUEL_LOGS_KEY_PREFIX}${userId}`, JSON.stringify(logs));
  } catch {}
  syncRealMileageToEstimator(getGarageVehicles(userId), logs);
}

export function getUpiBook(userId: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(`${UPI_BOOK_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveUpiEntry(userId: string, peerId: string, upiId: string): Record<string, string> {
  const current = getUpiBook(userId);
  const next = { ...current, [peerId]: upiId.trim() };
  try {
    localStorage.setItem(`${UPI_BOOK_KEY_PREFIX}${userId}`, JSON.stringify(next));
  } catch {}
  return next;
}

export function getPersonalExpenses(userId: string): { expenses: any[]; settlements: any[] } {
  try {
    const raw = localStorage.getItem(`${PERSONAL_EXP_KEY_PREFIX}${userId}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && Array.isArray(parsed.expenses)) {
      return {
        expenses: parsed.expenses,
        settlements: Array.isArray(parsed.settlements) ? parsed.settlements : []
      };
    }
  } catch {}
  return { expenses: [], settlements: [] };
}

export function savePersonalExpenses(userId: string, expenses: any[], settlements: any[]): void {
  try {
    localStorage.setItem(`${PERSONAL_EXP_KEY_PREFIX}${userId}`, JSON.stringify({ expenses, settlements }));
  } catch {}
}

export interface VehicleStats {
  avgMileage: number | null; // km/L or km/kWh
  costPerKm: number | null;
  monthSpendRs: number;
  totalSpendRs: number;
  totalFuelUnits: number;
}

export function computeVehicleStats(vehicleId: string, logs: FuelLogEntry[]): VehicleStats {
  const vLogs = logs
    .filter((l) => l.vehicleId === vehicleId)
    .sort((a, b) => a.odometerKm - b.odometerKm);

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();

  let monthSpendRs = 0;
  let totalSpendRs = 0;
  let totalFuelUnits = 0;

  for (const l of vLogs) {
    const cost = Number(l.costRs || 0);
    const qty = Number(l.litresOrKwh || 0);
    totalSpendRs += cost;
    totalFuelUnits += qty;
    const d = new Date(l.date);
    if (Number.isFinite(d.getTime()) && d.getFullYear() === curYear && d.getMonth() === curMonth) {
      monthSpendRs += cost;
    }
  }

  let avgMileage: number | null = null;
  let costPerKm: number | null = null;

  if (vLogs.length >= 2) {
    const distKm = vLogs[vLogs.length - 1].odometerKm - vLogs[0].odometerKm;
    const unitsSinceFirst = vLogs
      .slice(1)
      .reduce((sum, l) => sum + Number(l.litresOrKwh || 0), 0);
    const costSinceFirst = vLogs
      .slice(1)
      .reduce((sum, l) => sum + Number(l.costRs || 0), 0);

    if (distKm > 0 && unitsSinceFirst > 0) {
      avgMileage = Math.round((distKm / unitsSinceFirst) * 10) / 10;
    }
    if (distKm > 0 && costSinceFirst > 0) {
      costPerKm = Math.round((costSinceFirst / distKm) * 10) / 10;
    }
  }

  return {
    avgMileage,
    costPerKm,
    monthSpendRs: Math.round(monthSpendRs),
    totalSpendRs: Math.round(totalSpendRs),
    totalFuelUnits: Math.round(totalFuelUnits * 10) / 10
  };
}

function syncRealMileageToEstimator(vehicles: GarageVehicle[], logs: FuelLogEntry[]): void {
  try {
    const prefs = getFuelPrefs();
    let changed = false;
    const next = { ...prefs };
    for (const v of vehicles) {
      const st = computeVehicleStats(v.id, logs);
      if (st.avgMileage && st.avgMileage > 2) {
        if (v.vehicleKind === 'bike') {
          next.bikeMileageKmL = st.avgMileage;
          changed = true;
        } else if (v.vehicleKind === 'car') {
          next.carMileageKmL = st.avgMileage;
          changed = true;
        }
      }
    }
    if (changed) saveFuelPrefs(next);
  } catch {}
}

export interface ReminderAlertItem {
  key: 'insurance' | 'puc' | 'service_date' | 'service_km';
  label: string;
  detail: string;
  status: 'overdue' | 'due_soon' | 'ok';
}

export function evaluateVehicleReminders(v: GarageVehicle): ReminderAlertItem[] {
  const items: ReminderAlertItem[] = [];
  const todayMid = new Date();
  todayMid.setHours(0, 0, 0, 0);

  const checkDate = (
    key: ReminderAlertItem['key'],
    label: string,
    dateStr?: string
  ) => {
    if (!dateStr) return;
    const d = new Date(dateStr);
    if (!Number.isFinite(d.getTime())) return;
    d.setHours(0, 0, 0, 0);
    const daysLeft = Math.round((d.getTime() - todayMid.getTime()) / 86400000);
    if (daysLeft < 0) {
      items.push({ key, label, detail: `Overdue by ${Math.abs(daysLeft)}d (${dateStr})`, status: 'overdue' });
    } else if (daysLeft <= 15) {
      items.push({ key, label, detail: daysLeft === 0 ? 'Due Today!' : `Due in ${daysLeft}d (${dateStr})`, status: 'due_soon' });
    } else {
      items.push({ key, label, detail: `Valid until ${dateStr}`, status: 'ok' });
    }
  };

  checkDate('insurance', 'Insurance', v.insuranceDue);
  checkDate('puc', 'PUC / Emission', v.pucDue);
  checkDate('service_date', 'Service Date', v.nextServiceDate);

  if (v.nextServiceKm && v.nextServiceKm > 0) {
    const kmLeft = v.nextServiceKm - (v.odometerKm || 0);
    if (kmLeft <= 0) {
      items.push({
        key: 'service_km',
        label: 'Service Odometer',
        detail: `Due now (${v.odometerKm.toLocaleString()} / ${v.nextServiceKm.toLocaleString()} km)`,
        status: 'overdue'
      });
    } else if (kmLeft <= 350) {
      items.push({
        key: 'service_km',
        label: 'Service Odometer',
        detail: `${kmLeft} km left (Target ${v.nextServiceKm.toLocaleString()} km)`,
        status: 'due_soon'
      });
    } else {
      items.push({
        key: 'service_km',
        label: 'Service Odometer',
        detail: `${kmLeft.toLocaleString()} km left`,
        status: 'ok'
      });
    }
  }

  return items;
}

export function countUrgentReminders(vehicles: GarageVehicle[]): number {
  let count = 0;
  for (const v of vehicles) {
    for (const r of evaluateVehicleReminders(v)) {
      if (r.status === 'overdue' || r.status === 'due_soon') count++;
    }
  }
  return count;
}

export function compressReceiptImage(dataUrl: string, maxWidth = 840, quality = 0.7): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export function buildUpiPaymentUri(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
}): string {
  const pa = params.upiId.trim();
  const pn = params.payeeName.trim() || 'TripSync Member';
  const am = Math.max(1, Number(params.amount || 0)).toFixed(2);
  const tn = (params.note || 'TripSync Expense Settle').trim();
  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${encodeURIComponent(am)}&cu=INR&tn=${encodeURIComponent(tn)}`;
}

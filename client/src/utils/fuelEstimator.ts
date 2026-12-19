import { MapTravelMode } from '../components/DirectionModal';

export interface FuelPrefs {
  carMileageKmL: number;
  bikeMileageKmL: number;
  fuelPricePerL: number;
}

export interface FuelEstimate {
  litres: number;
  totalCost: number;
  perPersonCost: number;
  mileageUsed: number;
}

const FUEL_PREFS_KEY = 'tripsync_fuel_prefs';

export const DEFAULT_FUEL_PREFS: FuelPrefs = {
  carMileageKmL: 15,
  bikeMileageKmL: 45,
  fuelPricePerL: 102
};

export function getFuelPrefs(): FuelPrefs {
  try {
    const raw = localStorage.getItem(FUEL_PREFS_KEY);
    if (!raw) return DEFAULT_FUEL_PREFS;
    const parsed = JSON.parse(raw);
    return {
      carMileageKmL:
        Number(parsed?.carMileageKmL) > 0 ? Number(parsed.carMileageKmL) : DEFAULT_FUEL_PREFS.carMileageKmL,
      bikeMileageKmL:
        Number(parsed?.bikeMileageKmL) > 0 ? Number(parsed.bikeMileageKmL) : DEFAULT_FUEL_PREFS.bikeMileageKmL,
      fuelPricePerL:
        Number(parsed?.fuelPricePerL) > 0 ? Number(parsed.fuelPricePerL) : DEFAULT_FUEL_PREFS.fuelPricePerL
    };
  } catch {
    return DEFAULT_FUEL_PREFS;
  }
}

export function saveFuelPrefs(prefs: FuelPrefs): void {
  try {
    localStorage.setItem(FUEL_PREFS_KEY, JSON.stringify(prefs));
  } catch {}
}

export function estimateFuelCost(
  distanceKm: number,
  travelMode: MapTravelMode,
  prefs: FuelPrefs,
  peopleCount = 1
): FuelEstimate | null {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) return null;
  if (travelMode !== 'driving' && travelMode !== 'two_wheeler') return null;

  const mileageUsed =
    travelMode === 'two_wheeler'
      ? Math.max(1, prefs.bikeMileageKmL || DEFAULT_FUEL_PREFS.bikeMileageKmL)
      : Math.max(1, prefs.carMileageKmL || DEFAULT_FUEL_PREFS.carMileageKmL);
  const price = Math.max(1, prefs.fuelPricePerL || DEFAULT_FUEL_PREFS.fuelPricePerL);
  const people = Math.max(1, Math.round(peopleCount || 1));

  const litres = distanceKm / mileageUsed;
  const totalCost = Math.max(1, Math.round(litres * price));
  const perPersonCost = Math.max(1, Math.round(totalCost / people));

  return {
    litres: Math.round(litres * 10) / 10,
    totalCost,
    perPersonCost,
    mileageUsed
  };
}

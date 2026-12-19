export interface OpeningHoursStatus {
  status: 'open' | 'closed' | 'unknown';
  detail: string;
}

const DAY_MAP: Record<string, number> = {
  su: 0,
  mo: 1,
  tu: 2,
  we: 3,
  th: 4,
  fr: 5,
  sa: 6
};

function parseTimeToMins(hh: number, mm: number, meridiem?: string): number {
  let hours = hh;
  if (meridiem) {
    const m = meridiem.toUpperCase();
    if (m === 'PM' && hours < 12) hours += 12;
    if (m === 'AM' && hours === 12) hours = 0;
  }
  return hours * 60 + mm;
}

function expandDaySpec(spec: string): number[] {
  const days = new Set<number>();
  const parts = spec.split(',').map((p) => p.trim().toLowerCase());
  for (const part of parts) {
    if (part.includes('-')) {
      const [startRaw, endRaw] = part.split('-').map((s) => s.trim().slice(0, 2));
      const s = DAY_MAP[startRaw];
      const e = DAY_MAP[endRaw];
      if (s === undefined || e === undefined) return [];
      let cur = s;
      for (let guard = 0; guard < 7; guard++) {
        days.add(cur);
        if (cur === e) break;
        cur = (cur + 1) % 7;
      }
    } else {
      const d = DAY_MAP[part.slice(0, 2)];
      if (d === undefined) return [];
      days.add(d);
    }
  }
  return Array.from(days);
}

/**
 * Evaluates standard OpenStreetMap opening_hours strings against current local time.
 * Returns null if no hours exist, or 'unknown' when the string is too complex to guess.
 */
export function evaluateOsmOpeningHours(hoursStr?: string | null): OpeningHoursStatus | null {
  if (!hoursStr || !String(hoursStr).trim()) return null;
  const raw = String(hoursStr).trim();
  const lower = raw.toLowerCase();

  if (lower.includes('24/7') || lower === '24 hours' || lower.startsWith('24/7 ')) {
    return { status: 'open', detail: `Open 24 hours (${raw})` };
  }

  const now = new Date();
  const curDay = now.getDay();
  const curMins = now.getHours() * 60 + now.getMinutes();

  // Case 1: Simple daily range e.g. "06:00-22:00", "09:00 - 21:30", "06:00 AM - 11:00 PM"
  const simpleMatch = /^(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[-–]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(raw);
  if (simpleMatch) {
    const startMins = parseTimeToMins(Number(simpleMatch[1]), Number(simpleMatch[2]), simpleMatch[3]);
    const endMins = parseTimeToMins(Number(simpleMatch[4]), Number(simpleMatch[5]), simpleMatch[6]);
    const isOpen =
      endMins > startMins
        ? curMins >= startMins && curMins < endMins
        : curMins >= startMins || curMins < endMins;
    return { status: isOpen ? 'open' : 'closed', detail: `${isOpen ? 'Open now' : 'Closed'} • ${raw}` };
  }

  // Case 2: Semicolon-separated day rules e.g. "Mo-Sa 09:00-20:00; Su off" or "Mo-Su 08:00-22:00"
  const rules = raw.split(';').map((r) => r.trim()).filter(Boolean);
  let matchedAnyRule = false;
  for (const rule of rules) {
    const offMatch = /^([A-Za-z,\-\s]+)\s+off$/i.exec(rule);
    if (offMatch) {
      const days = expandDaySpec(offMatch[1]);
      if (days.includes(curDay)) {
        return { status: 'closed', detail: `Closed today • ${raw}` };
      }
      if (days.length > 0) matchedAnyRule = true;
      continue;
    }

    const dayRangeMatch = /^([A-Za-z,\-]+)\s+(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/i.exec(rule);
    if (dayRangeMatch) {
      const days = expandDaySpec(dayRangeMatch[1]);
      if (days.length === 0) return { status: 'unknown', detail: raw };
      matchedAnyRule = true;
      if (days.includes(curDay)) {
        const startMins = parseTimeToMins(Number(dayRangeMatch[2]), Number(dayRangeMatch[3]));
        const endMins = parseTimeToMins(Number(dayRangeMatch[4]), Number(dayRangeMatch[5]));
        const isOpen =
          endMins > startMins
            ? curMins >= startMins && curMins < endMins
            : curMins >= startMins || curMins < endMins;
        return { status: isOpen ? 'open' : 'closed', detail: `${isOpen ? 'Open now' : 'Closed'} • ${raw}` };
      }
    } else {
      return { status: 'unknown', detail: raw };
    }
  }

  if (matchedAnyRule) {
    return { status: 'closed', detail: `Closed today • ${raw}` };
  }
  return { status: 'unknown', detail: raw };
}

export interface UserPlacePin {
  userId: string;
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  category: string;
  isSaved: boolean;
  customLabel: string;
  updatedAt?: string;
}

const LOCAL_USER_PINS_KEY = 'tripsync_user_place_pins';

export function getLocalUserPlacePins(userId: string): UserPlacePin[] {
  try {
    const raw = localStorage.getItem(LOCAL_USER_PINS_KEY);
    const all: UserPlacePin[] = raw ? JSON.parse(raw) : [];
    return all.filter((p) => p.userId === userId && (p.isSaved || p.customLabel.trim().length > 0));
  } catch {
    return [];
  }
}

export function saveLocalUserPlacePin(userId: string, pin: UserPlacePin) {
  try {
    const raw = localStorage.getItem(LOCAL_USER_PINS_KEY);
    const all: UserPlacePin[] = raw ? JSON.parse(raw) : [];
    const filtered = all.filter((p) => !(p.userId === userId && p.placeId === pin.placeId));
    const keep = pin.isSaved || pin.customLabel.trim().length > 0;
    const next = keep ? [{ ...pin, userId, updatedAt: new Date().toISOString() }, ...filtered] : filtered;
    localStorage.setItem(LOCAL_USER_PINS_KEY, JSON.stringify(next));
  } catch {}
}

export function mergeUserPlacePins(serverPins: UserPlacePin[], localPins: UserPlacePin[]): UserPlacePin[] {
  const map = new Map<string, UserPlacePin>();
  [...localPins, ...serverPins].forEach((p) => {
    if (!p?.placeId) return;
    if (p.isSaved || p.customLabel?.trim()) {
      map.set(p.placeId, p);
    }
  });
  return Array.from(map.values());
}

/** Resizes a user-selected image data URL to <= 720px JPEG for lightweight DB/network uploads. */
export function resizeImageToPlacePhoto(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 720;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      } else {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

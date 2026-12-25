import { Trip, TripMember, TripStop, Message, Poll, Expense, Settlement, User, TripHistoryItem, LiveFriend } from '../types';
import { getDistanceKm } from './geo';

const LOCAL_TRIPS_KEY = 'tripsync_local_trips';
const LOCAL_HISTORY_KEY = 'tripsync_trip_history';
const LOCAL_FRIENDS_KEY_PREFIX = 'tripsync_friends_backup_';

export function getLocalFriendsBackup(userId: string): LiveFriend[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_FRIENDS_KEY_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveLocalFriendsBackup(userId: string, friends: LiveFriend[]) {
  try {
    localStorage.setItem(`${LOCAL_FRIENDS_KEY_PREFIX}${userId}`, JSON.stringify(friends));
  } catch {}
}

export interface LocalTripBundle {
  trip: Trip;
  members: TripMember[];
  stops: TripStop[];
  messages: Message[];
  polls: Poll[];
  expenses: Expense[];
}

export function generateTripCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

export async function geocodeLocation(query: string): Promise<{ lat: number; lng: number } | null> {
  if (!query || !query.trim()) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query.trim())}&limit=1`,
      { signal: ctrl.signal }
    );
    clearTimeout(timer);
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
  } catch {}
  return null;
}

export function getLocalTripBundles(): LocalTripBundle[] {
  try {
    const raw = localStorage.getItem(LOCAL_TRIPS_KEY);
    const parsed: LocalTripBundle[] = raw ? JSON.parse(raw) : [];
    return parsed.map((b) => ({
      ...b,
      members: (b.members || []).filter((m) => !(m.id === 'usr-alex' && m.name === 'Traveler'))
    }));
  } catch {
    return [];
  }
}

export function saveLocalTripBundles(bundles: LocalTripBundle[]) {
  try {
    localStorage.setItem(LOCAL_TRIPS_KEY, JSON.stringify(bundles));
  } catch {}
}

export function createLocalTripBundle(
  tripData: any,
  user: User,
  startCoords: { lat: number; lng: number },
  destCoords: { lat: number; lng: number },
  realLocation?: { lat: number; lng: number } | null,
  batteryLevel?: number
): LocalTripBundle {
  const tripId = 'trip-' + Date.now();
  const trip: Trip = {
    id: tripId,
    name: tripData.name.trim(),
    start_location: tripData.startLocation || 'Current Location',
    start_lat: startCoords.lat,
    start_lng: startCoords.lng,
    destination: tripData.destination.trim(),
    dest_lat: destCoords.lat,
    dest_lng: destCoords.lng,
    date_time: tripData.dateTime || new Date().toISOString(),
    description: tripData.description || '',
    trip_type: tripData.tripType || 'road_trip',
    max_members: tripData.maxMembers || 10,
    trip_code: generateTripCode(),
    owner_id: user.id,
    status: 'active'
  };

  const creatorMember: TripMember = {
    id: user.id,
    name: user.name,
    avatar: user.avatar,
    age: user.age,
    gender: user.gender,
    role: 'admin',
    lat: realLocation?.lat,
    lng: realLocation?.lng,
    battery_level: batteryLevel,
    is_online: true
  };

  const bundle: LocalTripBundle = {
    trip,
    members: [creatorMember],
    stops: [],
    messages: [],
    polls: [],
    expenses: []
  };

  const all = getLocalTripBundles();
  saveLocalTripBundles([bundle, ...all]);
  return bundle;
}

export function upsertLocalTripBundle(trip: Trip, members: TripMember[] = [], replaceOldId?: string) {
  const all = getLocalTripBundles().filter((b) => b.trip.id !== trip.id && (!replaceOldId || b.trip.id !== replaceOldId));
  const existing = getLocalTripBundles().find((b) => b.trip.id === trip.id || (replaceOldId && b.trip.id === replaceOldId));
  const nextBundle: LocalTripBundle = {
    trip,
    members: members.length > 0 ? members : existing?.members || [],
    stops: existing?.stops || [],
    messages: existing?.messages || [],
    polls: existing?.polls || [],
    expenses: existing?.expenses || []
  };
  saveLocalTripBundles([nextBundle, ...all]);
}

export function updateLocalTripBundle(tripId: string, updater: (b: LocalTripBundle) => LocalTripBundle): LocalTripBundle | null {
  const all = getLocalTripBundles();
  const idx = all.findIndex((b) => b.trip.id === tripId);
  if (idx === -1) return null;
  const updated = updater(all[idx]);
  all[idx] = updated;
  saveLocalTripBundles(all);
  return updated;
}

export function deleteLocalTripBundle(tripId: string) {
  const remaining = getLocalTripBundles().filter((b) => b.trip.id !== tripId);
  saveLocalTripBundles(remaining);
}

export function computeExpenseSummary(expenses: Expense[], members: TripMember[]): {
  totalExpense: number;
  settlements: Settlement[];
} {
  const totalExpense = expenses.reduce((sum, e) => sum + e.amount, 0);
  if (expenses.length === 0 || members.length <= 1) {
    return { totalExpense, settlements: [] };
  }

  const map: Record<string, { userId: string; name: string; paid: number; owed: number; net: number }> = {};
  members.forEach((m) => {
    map[m.id] = { userId: m.id, name: m.name, paid: 0, owed: 0, net: 0 };
  });

  expenses.forEach((e) => {
    if (!map[e.payer_id]) {
      map[e.payer_id] = { userId: e.payer_id, name: e.payer_name, paid: 0, owed: 0, net: 0 };
    }
    map[e.payer_id].paid += e.amount;
    const participants = Object.keys(map);
    const share = e.amount / Math.max(1, participants.length);
    participants.forEach((pid) => {
      map[pid].owed += share;
    });
  });

  Object.values(map).forEach((b) => {
    b.net = Math.round((b.paid - b.owed) * 100) / 100;
  });

  const debtors = Object.values(map)
    .filter((b) => b.net < -0.01)
    .map((b) => ({ ...b, net: Math.abs(b.net) }));
  const creditors = Object.values(map)
    .filter((b) => b.net > 0.01)
    .map((b) => ({ ...b }));
  const settlements: Settlement[] = [];

  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].net, creditors[j].net);
    settlements.push({
      from: debtors[i].name,
      fromUserId: debtors[i].userId,
      to: creditors[j].name,
      toUserId: creditors[j].userId,
      amount: Math.round(amt * 100) / 100
    });
    debtors[i].net -= amt;
    creditors[j].net -= amt;
    if (debtors[i].net < 0.01) i++;
    if (creditors[j].net < 0.01) j++;
  }

  return { totalExpense, settlements };
}

export function getLocalTripHistory(userId: string): TripHistoryItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    const all: TripHistoryItem[] = raw ? JSON.parse(raw) : [];
    return all.filter((h) => h.user_id === userId);
  } catch {
    return [];
  }
}

export function mergeTripHistoryLists(
  primary: TripHistoryItem[],
  secondary: TripHistoryItem[]
): TripHistoryItem[] {
  const map = new Map<string, TripHistoryItem>();
  [...secondary, ...primary].forEach((item) => {
    if (!item?.id) return;
    const key = item.id;
    if (!map.has(key)) map.set(key, item);
  });
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.finished_at).getTime() - new Date(a.finished_at).getTime()
  );
}

export function saveLocalTripHistoryEntry(entry: TripHistoryItem) {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    const all: TripHistoryItem[] = raw ? JSON.parse(raw) : [];
    const next = [entry, ...all.filter((h) => h.id !== entry.id && !(h.user_id === entry.user_id && h.trip_id === entry.trip_id && h.finished_at === entry.finished_at))];
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
  } catch {}
}

export function deleteLocalTripHistoryEntry(userId: string, historyId: string) {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    const all: TripHistoryItem[] = raw ? JSON.parse(raw) : [];
    const next = all.filter((h) => !(h.user_id === userId && h.id === historyId));
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
  } catch {}
}

export function buildLocalTripHistoryEntry(params: {
  trip: Trip;
  user: User;
  members: TripMember[];
  stops: TripStop[];
  expenses: Expense[];
  totalExpense: number;
  messagesCount: number;
}): TripHistoryItem {
  const { trip, user, members, stops, expenses, totalExpense, messagesCount } = params;
  const selfMember = members.find((m) => m.id === user.id);
  const userRole: 'admin' | 'member' =
    selfMember?.role === 'admin' || trip.owner_id === user.id ? 'admin' : 'member';
  const dist =
    Number.isFinite(Number(trip.start_lat)) &&
    Number.isFinite(Number(trip.start_lng)) &&
    Number.isFinite(Number(trip.dest_lat)) &&
    Number.isFinite(Number(trip.dest_lng))
      ? Math.round(getDistanceKm(trip.start_lat, trip.start_lng, trip.dest_lat, trip.dest_lng) * 10) / 10
      : 0;
  const nowIso = new Date().toISOString();

  return {
    id: `hist-${trip.id}-${user.id}-${Date.now()}`,
    user_id: user.id,
    trip_id: trip.id,
    trip_name: trip.name,
    trip_code: trip.trip_code,
    trip_type: trip.trip_type || 'road_trip',
    start_location: trip.start_location || 'Start',
    start_lat: trip.start_lat ?? null,
    start_lng: trip.start_lng ?? null,
    destination: trip.destination,
    dest_lat: trip.dest_lat ?? null,
    dest_lng: trip.dest_lng ?? null,
    date_time: trip.date_time || nowIso,
    description: trip.description || '',
    user_role: userRole,
    distance_km: dist,
    member_count: Math.max(1, members.length),
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      avatar: m.avatar,
      role: m.role
    })),
    stops,
    expenses,
    total_expense: totalExpense,
    messages_count: messagesCount,
    created_at: trip.date_time || nowIso,
    finished_at: nowIso
  };
}

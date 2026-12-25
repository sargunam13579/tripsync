import { FriendZone, LiveFriend, LocationAlarm } from '../types';
import { getDistanceKm } from './geo';

const ALARMS_KEY_PREFIX = 'tripsync_location_alarms_';
const ZONES_KEY_PREFIX = 'tripsync_friend_zones_';

export function getLocationAlarms(userId: string): LocationAlarm[] {
  try {
    const raw = localStorage.getItem(`${ALARMS_KEY_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveLocationAlarms(userId: string, alarms: LocationAlarm[]): void {
  try {
    localStorage.setItem(`${ALARMS_KEY_PREFIX}${userId}`, JSON.stringify(alarms));
  } catch {}
}

export function getFriendZones(userId: string): FriendZone[] {
  try {
    const raw = localStorage.getItem(`${ZONES_KEY_PREFIX}${userId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveFriendZones(userId: string, zones: FriendZone[]): void {
  try {
    localStorage.setItem(`${ZONES_KEY_PREFIX}${userId}`, JSON.stringify(zones));
  } catch {}
}

export function formatRadiusLabel(radiusM: number): string {
  if (radiusM < 1000) return `${Math.round(radiusM)} m`;
  const km = radiusM / 1000;
  return Number.isInteger(km) ? `${km} km` : `${km.toFixed(1)} km`;
}

export interface TriggeredZoneEvent {
  zone: FriendZone;
  friend: LiveFriend;
  event: 'enter' | 'exit';
}

/**
 * Evaluates all active friend arrival/departure zones with hysteresis so GPS edge noise
 * never creates repeated alerts. Seeds initial state silently on first sight.
 */
export function evaluateFriendZones(
  zones: FriendZone[],
  friends: LiveFriend[],
  presenceState: Map<string, 'inside' | 'outside'>,
  cooldownMap: Map<string, number>,
  now = Date.now()
): TriggeredZoneEvent[] {
  const events: TriggeredZoneEvent[] = [];
  const activeZones = zones.filter((z) => z.enabled);
  const hysteresisM = 35;

  for (const z of activeZones) {
    for (const f of friends) {
      if (z.friendId !== 'all' && z.friendId !== f.friendId) continue;
      if (!f.theyShareWithMe || !f.isOnline || f.lat == null || f.lng == null) continue;

      const key = `${z.id}:${f.friendId}`;
      const distM = getDistanceKm(f.lat, f.lng, z.lat, z.lng) * 1000;
      const prev = presenceState.get(key);

      if (!prev) {
        presenceState.set(key, distM <= z.radiusM ? 'inside' : 'outside');
        continue;
      }

      if (prev === 'outside' && distM <= z.radiusM) {
        presenceState.set(key, 'inside');
        const lastAlertAt = cooldownMap.get(`${key}:enter`) || 0;
        if ((z.triggerOn === 'enter' || z.triggerOn === 'both') && now - lastAlertAt > 180000) {
          cooldownMap.set(`${key}:enter`, now);
          events.push({ zone: z, friend: f, event: 'enter' });
        }
      } else if (prev === 'inside' && distM > z.radiusM + hysteresisM) {
        presenceState.set(key, 'outside');
        const lastAlertAt = cooldownMap.get(`${key}:exit`) || 0;
        if ((z.triggerOn === 'exit' || z.triggerOn === 'both') && now - lastAlertAt > 180000) {
          cooldownMap.set(`${key}:exit`, now);
          events.push({ zone: z, friend: f, event: 'exit' });
        }
      }
    }
  }

  return events;
}

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { BellRing, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { NavigationTabs, TabType } from './components/NavigationTabs';
import { MapView } from './components/MapView';
import { GroupDashboard } from './components/GroupDashboard';
import { AIAssistantModal } from './components/AIAssistantModal';
import { ExpenseManager } from './components/ExpenseManager';
import { GroupChat } from './components/GroupChat';
import { SOSModule } from './components/SOSModule';
import { ProfilePage } from './components/ProfilePage';
import { FriendsPage } from './components/FriendsPage';
import { LocationAlarmModal } from './components/LocationAlarmModal';
import { LiveShareModal, ActiveLiveShareSession } from './components/LiveShareModal';
import { GarageModal } from './components/GarageModal';
import { SafeRideModal } from './components/SafeRideModal';
import { TripPlannerModal } from './components/TripPlannerModal';
import { TravelPassportModal } from './components/TravelPassportModal';
import { TripAnalyticsModal } from './components/TripAnalyticsModal';
import { CallModal, ActiveCallSession } from './components/CallModal';
import {
  User,
  UserPreferences,
  Trip,
  TripMember,
  TripStop,
  Place,
  MeetingPoint,
  Message,
  Poll,
  Expense,
  Settlement,
  EmergencyContact,
  AIResponse,
  AIChatMessage,
  GroupNotification,
  TripHistoryItem,
  PitStopAlert,
  PitStopType,
  MemberSelectedRoute,
  LiveFriend,
  FriendRequestItem,
  FriendActivityState,
  LocationAlarm,
  FriendZone,
  SafeCheckInSession,
  SafeCheckInAlertEvent,
  TripItineraryItem,
  TripPackingItem,
  RideLogRecord
} from './types';
import { getSoloPlannerData, saveSoloPlannerData } from './utils/commuteStore';
import { computeTravelPassportSummary, deleteRideLog, getRideLogs, saveRideLog } from './utils/rideAnalyticsStore';
import { api, getSocket, getServerBaseUrl } from './services/api';
import {
  watchAccurateLocation,
  getAccurateCurrentLocation,
  getLastKnownLocation,
  nudgeLocationWatch,
  setKeepScreenOn,
  startTravelAlarmRinging,
  stopTravelAlarmRinging,
  playSoftZoneChime
} from './utils/gps';
import {
  getLocationAlarms,
  saveLocationAlarms,
  getFriendZones,
  saveFriendZones,
  evaluateFriendZones,
  formatRadiusLabel
} from './utils/alarmStore';
import { getDistanceKm } from './utils/geo';
import {
  countUrgentReminders,
  getGarageVehicles,
  getPersonalExpenses,
  savePersonalExpenses
} from './utils/garageStore';
import { dispatchBackAction, useBackHandler } from './utils/backNavigation';
import { geocodeSearch } from './utils/geocode';
import {
  geocodeLocation,
  getLocalTripBundles,
  createLocalTripBundle,
  upsertLocalTripBundle,
  updateLocalTripBundle,
  deleteLocalTripBundle,
  computeExpenseSummary,
  getLocalTripHistory,
  mergeTripHistoryLists,
  saveLocalTripHistoryEntry,
  deleteLocalTripHistoryEntry,
  buildLocalTripHistoryEntry,
  getLocalFriendsBackup,
  saveLocalFriendsBackup
} from './utils/localStore';

const ACTIVE_TRIP_KEY = 'tripsync_active_trip_id';
const DEVICE_USER_KEY = 'tripsync_device_user';

function deriveDeterministicFriendCode(userId: string): string {
  let h = 2166136261;
  for (let i = 0; i < userId.length; i++) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const code = (h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `TS-${code}`;
}

function getOrCreateDeviceUser(): User {
  try {
    const raw = localStorage.getItem(DEVICE_USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id && parsed?.name) {
        if (!parsed.friend_code) {
          parsed.friend_code = deriveDeterministicFriendCode(parsed.id);
          try {
            localStorage.setItem(DEVICE_USER_KEY, JSON.stringify(parsed));
          } catch {}
        }
        return parsed;
      }
    }
  } catch {}
  const suffix = Math.random().toString(36).slice(2, 8);
  const id = `usr-${Date.now().toString(36)}-${suffix}`;
  const created: User = {
    id,
    name: 'Traveler',
    email: `traveler-${suffix}@tripsync.app`,
    avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=TripSync-${suffix}`,
    friend_code: deriveDeterministicFriendCode(id)
  };
  try {
    localStorage.setItem(DEVICE_USER_KEY, JSON.stringify(created));
  } catch {}
  return created;
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabType>('map');
  const [user, setUser] = useState<User>(() => getOrCreateDeviceUser());

  const [preferences, setPreferences] = useState<UserPreferences>({
    travel_mode: 'driving',
    avoid_tolls: false,
    avoid_highways: false,
    budget_tier: 'medium',
    dietary_preference: 'all',
    stay_preference: 'hotel',
    voice_name: 'Nexus',
    units: 'km'
  });

  const [userTrips, setUserTrips] = useState<(Trip & { role?: string; member_count?: number })[]>([]);
  const [activeTrip, setActiveTrip] = useState<Trip | null>(null);
  const [groupMembers, setGroupMembers] = useState<TripMember[]>([]);
  const [stops, setStops] = useState<TripStop[]>([]);
  const [tripItinerary, setTripItinerary] = useState<TripItineraryItem[]>([]);
  const [tripPacking, setTripPacking] = useState<TripPackingItem[]>([]);
  const [soloPlanner, setSoloPlanner] = useState<{
    itinerary: TripItineraryItem[];
    packing: TripPackingItem[];
  }>(() => getSoloPlannerData(user.id));
  const [isPlannerOpen, setIsPlannerOpen] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [meetingPoints, setMeetingPoints] = useState<MeetingPoint[]>([]);
  const [activeMeetingPoint, setActiveMeetingPoint] = useState<MeetingPoint | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [totalExpense, setTotalExpense] = useState<number>(0);
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);
  const [sosBanner, setSosBanner] = useState<{ userName: string; lat: number; lng: number } | null>(null);
  const [notifications, setNotifications] = useState<GroupNotification[]>([]);
  const [activeToast, setActiveToast] = useState<GroupNotification | null>(null);
  const [friends, setFriends] = useState<LiveFriend[]>(() => getLocalFriendsBackup(user.id));
  const [incomingFriendRequests, setIncomingFriendRequests] = useState<FriendRequestItem[]>([]);
  const [outgoingFriendRequests, setOutgoingFriendRequests] = useState<FriendRequestItem[]>([]);
  const [pendingFriendCodePrefill, setPendingFriendCodePrefill] = useState<string | null>(null);
  const [friendActivity, setFriendActivity] = useState<FriendActivityState>({
    activityMode: 'idle',
    destinationName: '',
    destLat: null,
    destLng: null,
    tripName: ''
  });
  const [locationAlarms, setLocationAlarms] = useState<LocationAlarm[]>(() => getLocationAlarms(user.id));
  const [friendZones, setFriendZones] = useState<FriendZone[]>(() => getFriendZones(user.id));
  const [alarmModalState, setAlarmModalState] = useState<{
    open: boolean;
    target?: { name: string; lat: number; lng: number } | null;
  }>({ open: false, target: null });
  const [ringingAlarm, setRingingAlarm] = useState<{ alarm: LocationAlarm; distM: number } | null>(null);
  const [activeLiveShare, setActiveLiveShare] = useState<ActiveLiveShareSession | null>(() => {
    try {
      const raw = localStorage.getItem(`tripsync_live_share_${user.id}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ActiveLiveShareSession;
      if (parsed?.token && parsed?.expiresAt && new Date(parsed.expiresAt).getTime() > Date.now()) {
        return parsed;
      }
    } catch {}
    return null;
  });
  const [isLiveShareModalOpen, setIsLiveShareModalOpen] = useState(false);
  const [isGeneratingLiveShare, setIsGeneratingLiveShare] = useState(false);
  const [showGarageModal, setShowGarageModal] = useState(false);
  const [garageAlertCount, setGarageAlertCount] = useState<number>(() =>
    countUrgentReminders(getGarageVehicles(user.id))
  );
  const [safeCheckIn, setSafeCheckIn] = useState<SafeCheckInSession | null>(() => {
    try {
      const raw = localStorage.getItem(`tripsync_safe_checkin_${user.id}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as SafeCheckInSession;
      if (parsed?.id && parsed?.checkInAt) return parsed;
    } catch {}
    return null;
  });
  const [isSafeRideModalOpen, setIsSafeRideModalOpen] = useState(false);
  const [isSubmittingSafeRide, setIsSubmittingSafeRide] = useState(false);
  const [safePromptGraceLeftSec, setSafePromptGraceLeftSec] = useState<number | null>(null);
  const [sentSafeAlertInfo, setSentSafeAlertInfo] = useState<{ smsUrl: string; message: string } | null>(null);
  const [incomingFriendSafetyAlert, setIncomingFriendSafetyAlert] = useState<SafeCheckInAlertEvent | null>(null);
  const [personalExpState, setPersonalExpState] = useState<{ expenses: Expense[]; settlements: any[] }>(() =>
    getPersonalExpenses(user.id)
  );
  const navMetricsRef = useRef<{
    headingDeg: number | null;
    etaMins: number | null;
    distanceKm: number | null;
    routeCoords: [number, number][] | null;
  }>({ headingDeg: null, etaMins: null, distanceKm: null, routeCoords: null });
  const lastSharedRouteKeyRef = useRef<string>('');
  const wasNavigatingRef = useRef<boolean>(false);
  const [tripHistory, setTripHistory] = useState<TripHistoryItem[]>(() => getLocalTripHistory(user.id));
  const [rideLogs, setRideLogs] = useState<RideLogRecord[]>(() => getRideLogs(user.id));
  const [isPassportOpen, setIsPassportOpen] = useState(false);
  const [aiChatHistory, setAiChatHistory] = useState<AIChatMessage[]>([
    {
      sender: 'ai',
      text: 'Vanakkam! I am Nexus, your AI travel co-pilot. Ask me for vegetarian food, petrol/EV stops, best meeting points for your group, member locations, or trip plans!'
    }
  ]);

  // 1-to-1 Voice & Video Call (WebRTC over Socket.IO) state
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [localCallStream, setLocalCallStream] = useState<MediaStream | null>(null);
  const [remoteCallStream, setRemoteCallStream] = useState<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const incomingOfferRef = useRef<any>(null);
  const pendingIceRef = useRef<any[]>([]);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  activeCallRef.current = activeCall;

  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [batteryLevel, setBatteryLevel] = useState(94);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(() => {
    const cached = getLastKnownLocation();
    return cached ? { lat: cached.lat, lng: cached.lng } : null;
  });
  const [userAccuracy, setUserAccuracy] = useState<number | null>(() => getLastKnownLocation()?.accuracyM ?? null);
  const [userSpeed, setUserSpeed] = useState<number>(0);
  const [userHeading, setUserHeading] = useState<number | null>(() => getLastKnownLocation()?.heading ?? null);

  // Modals & Navigation History state
  const [previousTab, setPreviousTab] = useState<TabType>('map');
  const [showAnalyticsModal, setShowAnalyticsModal] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<{
    code: string;
    name?: string;
    start?: string;
    dest?: string;
    dlat?: number;
    dlng?: number;
  } | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const [isMapDirectionsActive, setIsMapDirectionsActive] = useState(false);
  const [isMapNavigating, setIsMapNavigating] = useState(false);
  const [isGroupPinPickerOpen, setIsGroupPinPickerOpen] = useState(false);
  const [showExitHint, setShowExitHint] = useState(false);

  // Convoy Alert, Live Arrival Detection, Pit-Stop Alert & Map Focus state
  const [convoyLimitKm, setConvoyLimitKm] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('tripsync_convoy_limit_km');
      if (saved !== null && Number.isFinite(Number(saved))) return Number(saved);
    } catch {}
    return 1;
  });
  const [convoyAlert, setConvoyAlert] = useState<{ member: TripMember; distKm: number } | null>(null);
  const [activePitStop, setActivePitStop] = useState<PitStopAlert | null>(null);
  const [mapFocusTarget, setMapFocusTarget] = useState<{ lat: number; lng: number; seq: number } | null>(null);
  const [mapStopRequest, setMapStopRequest] = useState<{ name: string; lat: number; lng: number; seq: number } | null>(null);
  const [mapDirectionsRequest, setMapDirectionsRequest] = useState<{
    origin?: { lat: number; lng: number; name: string } | null;
    destination: { lat: number; lng: number; name: string };
    seq: number;
    isGroupTrip?: boolean;
  } | null>(null);
  const convoyDismissedRef = useRef<Map<string, number>>(new Map());
  const arrivedMembersRef = useRef<Set<string>>(new Set());

  const activeTabRef = useRef<TabType>(activeTab);
  activeTabRef.current = activeTab;
  const previousTabRef = useRef<TabType>(previousTab);
  previousTabRef.current = previousTab;
  const lastBackPressRef = useRef<number>(0);
  const exitHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // App-level modal back handlers
  useBackHandler(Boolean(activeCall), () => true, 110);
  useBackHandler(
    Boolean(pendingInvite),
    () => {
      setPendingInvite(null);
    },
    100
  );
  useBackHandler(
    showAnalyticsModal,
    () => {
      setShowAnalyticsModal(false);
    },
    95
  );

  // Google-Maps-style Android hardware/gesture Back button navigation
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let backHandle: any = null;
    let disposed = false;

    CapacitorApp.addListener('backButton', () => {
      if (dispatchBackAction()) return;

      const cur = activeTabRef.current;
      const prev = previousTabRef.current;

      if (cur === 'profile' || cur === 'sos') {
        setActiveTab(prev && prev !== cur ? prev : 'map');
        return;
      }

      if (cur !== 'map') {
        setActiveTab('map');
        return;
      }

      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        if (exitHintTimerRef.current) {
          clearTimeout(exitHintTimerRef.current);
          exitHintTimerRef.current = null;
        }
        setShowExitHint(false);
        CapacitorApp.exitApp();
      } else {
        lastBackPressRef.current = now;
        setShowExitHint(true);
        if (exitHintTimerRef.current) clearTimeout(exitHintTimerRef.current);
        exitHintTimerRef.current = setTimeout(() => {
          setShowExitHint(false);
          exitHintTimerRef.current = null;
        }, 2000);
      }
    })
      .then((h) => {
        if (disposed) {
          h?.remove?.();
        } else {
          backHandle = h;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      backHandle?.remove?.();
      if (exitHintTimerRef.current) {
        clearTimeout(exitHintTimerRef.current);
        exitHintTimerRef.current = null;
      }
    };
  }, []);

  const liveSyncRef = useRef({ user, userLocation, userSpeed, batteryLevel, activeTrip, userTrips, friends, friendActivity, activeLiveShare });
  liveSyncRef.current = { user, userLocation, userSpeed, batteryLevel, activeTrip, userTrips, friends, friendActivity, activeLiveShare };
  const removedFriendIdsRef = useRef<Set<string>>(new Set());
  const lastPresenceEmitAtRef = useRef<number>(0);
  const zonePresenceRef = useRef<Map<string, 'inside' | 'outside'>>(new Map());
  const zoneCooldownRef = useRef<Map<string, number>>(new Map());
  const prevMembersSnapRef = useRef<{ tripId: string; members: TripMember[] } | null>(null);
  const lastNotifRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const toastTimerRef = useRef<any>(null);

  const pushNotification = useCallback(
    (type: GroupNotification['type'], actorName?: string, customMsg?: string) => {
      const cleanName = (actorName && actorName.trim()) || 'Member';
      const dedupeKey = `${type}:${cleanName.toLowerCase()}`;
      const now = Date.now();
      if (lastNotifRef.current.key === dedupeKey && now - lastNotifRef.current.ts < 5000) {
        return;
      }
      lastNotifRef.current = { key: dedupeKey, ts: now };

      const defaultMsg: Record<GroupNotification['type'], string> = {
        joined: `${cleanName} joined the group trip`,
        left: `${cleanName} left the group trip`,
        online: `${cleanName} is now Online`,
        offline: `${cleanName} went Offline`,
        missed_call: `${cleanName} missed call`,
        arrived: `🎉 ${cleanName} arrived at the destination`,
        pitstop: `${cleanName} sent a pit-stop alert`,
        convoy: `⚠️ ${cleanName} is separated from the group`,
        friend: `${cleanName} sent a Friend Live request`,
        zone: `${cleanName} updated an Arrival Zone`,
        safety: `🚨 ${cleanName} needs a Safe-Ride check-in!`
      };
      const entry: GroupNotification = {
        id: `notif-${now}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        userName: cleanName,
        message: customMsg || defaultMsg[type],
        timestamp: new Date().toISOString(),
        read: false
      };

      setNotifications((prev) => [entry, ...prev].slice(0, 40));
      setActiveToast(entry);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setActiveToast((cur) => (cur?.id === entry.id ? null : cur));
      }, 4500);
    },
    []
  );

  const detectMemberChanges = useCallback(
    (tripId: string, nextMembers: TripMember[]) => {
      const prevSnap = prevMembersSnapRef.current;
      if (!prevSnap || prevSnap.tripId !== tripId) {
        prevMembersSnapRef.current = { tripId, members: nextMembers };
        return;
      }
      const prevMap = new Map(prevSnap.members.map((m) => [m.id, m]));

      nextMembers.forEach((nm) => {
        if (!prevMap.has(nm.id) && nm.id !== liveSyncRef.current.user.id) {
          pushNotification('joined', nm.name);
        }
      });

      // Left notifications come from explicit server 'member-left' socket events so redeploy/sync never causes false "left" alerts
      prevMembersSnapRef.current = { tripId, members: nextMembers };
    },
    [pushNotification]
  );

  // Detect soft keyboard open/close on mobile so bottom tabs stay hidden under keyboard
  useEffect(() => {
    let maxHeight = window.innerHeight;
    const checkKeyboard = () => {
      if (window.visualViewport && window.visualViewport.scale !== 1) return;
      const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
      if (vh > maxHeight) maxHeight = vh;
      const shrunk = maxHeight - vh > 120;
      if (!shrunk) {
        setIsKeyboardOpen(false);
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const isEditable =
        !!active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable);
      if (isEditable) setIsKeyboardOpen(true);
    };

    window.addEventListener('resize', checkKeyboard);
    window.visualViewport?.addEventListener('resize', checkKeyboard);
    return () => {
      window.removeEventListener('resize', checkKeyboard);
      window.visualViewport?.removeEventListener('resize', checkKeyboard);
    };
  }, []);

  const applyPreferencesFromDB = (prefs: any) => {
    if (!prefs || !prefs.user_id) return;
    setPreferences({
      user_id: prefs.user_id,
      travel_mode: prefs.travel_mode || 'driving',
      avoid_tolls: !!prefs.avoid_tolls,
      avoid_highways: !!prefs.avoid_highways,
      budget_tier: prefs.budget_tier || 'medium',
      dietary_preference: prefs.dietary_preference || 'all',
      stay_preference: prefs.stay_preference || 'hotel',
      voice_name: prefs.voice_name || 'Nexus',
      units: prefs.units || 'km'
    });
  };

  const refreshExpenses = useCallback(async (tripId: string) => {
    try {
      const res = await api.get(`/expenses/balances/${tripId}`);
      if (res.data) {
        setExpenses(res.data.expenses || []);
        setSettlements(res.data.settlements || []);
        setTotalExpense(res.data.totalExpense || 0);
      }
    } catch {}
  }, []);

  const loadTripDetails = useCallback(
    async (tripId: string) => {
      try {
        const res = await api.get(`/trips/${tripId}`);
        if (res.data?.trip) {
          const nextMembers: TripMember[] = res.data.members || [];
          detectMemberChanges(res.data.trip.id, nextMembers);
          setActiveTrip(res.data.trip);
          setGroupMembers(nextMembers);
          setStops(res.data.stops || []);
          if (Array.isArray(res.data.itinerary)) setTripItinerary(res.data.itinerary);
          if (Array.isArray(res.data.packing)) setTripPacking(res.data.packing);
          setMessages(res.data.messages || []);
          setPolls(res.data.polls || []);
          localStorage.setItem(ACTIVE_TRIP_KEY, res.data.trip.id);
          upsertLocalTripBundle(res.data.trip, nextMembers);
          await refreshExpenses(res.data.trip.id);
          return;
        }
      } catch {}

      const localBundle = getLocalTripBundles().find((b) => b.trip.id === tripId);
      if (localBundle) {
        // Attempt to sync/recover trip with cloud server (e.g. if created offline or server restarted)
        try {
          const { user: curUser, userLocation: curLoc, batteryLevel: curBat } = liveSyncRef.current;
          const syncRes = await api.post('/trips/sync', {
            trip: localBundle.trip,
            userId: curUser.id,
            userName: curUser.name,
            userAvatar: curUser.avatar,
            userAge: curUser.age,
            userGender: curUser.gender,
            lat: curLoc?.lat ?? null,
            lng: curLoc?.lng ?? null,
            batteryLevel: curBat,
            cachedMembers: localBundle.members
          });
          if (syncRes.data?.trip) {
            const syncedTrip: Trip = syncRes.data.trip;
            const syncedMembers: TripMember[] = syncRes.data.members || [];
            prevMembersSnapRef.current = { tripId: syncedTrip.id, members: syncedMembers };
            upsertLocalTripBundle(syncedTrip, syncedMembers, localBundle.trip.id);
            setUserTrips((prev) => {
              const filtered = prev.filter((t) => t.id !== localBundle.trip.id && t.id !== syncedTrip.id);
              return [syncedTrip, ...filtered];
            });
            setActiveTrip(syncedTrip);
            setGroupMembers(syncedMembers);
            localStorage.setItem(ACTIVE_TRIP_KEY, syncedTrip.id);
            await refreshExpenses(syncedTrip.id);
            return;
          }
        } catch {}

        setActiveTrip(localBundle.trip);
        setGroupMembers(localBundle.members);
        setStops(localBundle.stops);
        setMessages(localBundle.messages);
        setPolls(localBundle.polls);
        setExpenses(localBundle.expenses);
        const summary = computeExpenseSummary(localBundle.expenses, localBundle.members);
        setTotalExpense(summary.totalExpense);
        setSettlements(summary.settlements);
        localStorage.setItem(ACTIVE_TRIP_KEY, tripId);
      }
    },
    [refreshExpenses]
  );

  const applyFriendsPayload = useCallback(
    (uId: string, data: any) => {
      if (Array.isArray(data?.friends)) {
        setFriends(data.friends);
        saveLocalFriendsBackup(uId, data.friends);
      }
      if (Array.isArray(data?.incomingRequests)) {
        setIncomingFriendRequests(data.incomingRequests);
      }
      if (Array.isArray(data?.outgoingRequests)) {
        setOutgoingFriendRequests(data.outgoingRequests);
      }
    },
    []
  );

  const loadFriends = useCallback(
    async (u: User) => {
      try {
        await api.post('/friends/register', {
          userId: u.id,
          userName: u.name,
          userAvatar: u.avatar,
          friendCode: u.friend_code
        });
        const res = await api.get(`/friends/${u.id}`, {
          params: { name: u.name, avatar: u.avatar, friendCode: u.friend_code }
        });
        const serverFriends: LiveFriend[] = Array.isArray(res.data?.friends) ? res.data.friends : [];
        const localBackup = getLocalFriendsBackup(u.id).filter(
          (f) => !removedFriendIdsRef.current.has(f.friendId)
        );
        if (serverFriends.length === 0 && localBackup.length > 0) {
          const syncRes = await api.post('/friends/sync-backup', {
            userId: u.id,
            userName: u.name,
            userAvatar: u.avatar,
            friendCode: u.friend_code,
            backupFriends: localBackup
          });
          applyFriendsPayload(u.id, syncRes.data);
        } else {
          applyFriendsPayload(u.id, res.data);
        }
      } catch {}
    },
    [applyFriendsPayload]
  );

  const loadUserContext = useCallback(
    async (u: User) => {
      try {
        const [tripsRes, contactsRes, historyRes] = await Promise.all([
          api.get(`/trips/user/${u.id}`).catch(() => ({ data: { trips: null } })),
          api.get(`/sos/contacts/${u.id}`).catch(() => ({ data: { contacts: [] } })),
          api.get(`/trips/history/${u.id}`).catch(() => ({ data: { history: null } })),
          loadFriends(u)
        ]);
        const serverTrips = tripsRes.data?.trips;
        const localTrips = getLocalTripBundles().map((b) => b.trip);
        const tripsList = Array.isArray(serverTrips) && serverTrips.length > 0 ? serverTrips : localTrips;
        setUserTrips(tripsList);

        const localHistory = getLocalTripHistory(u.id);
        const serverHistory = Array.isArray(historyRes.data?.history) ? historyRes.data.history : [];
        const mergedHistory = mergeTripHistoryLists(serverHistory, localHistory);
        mergedHistory.forEach((entry) => saveLocalTripHistoryEntry(entry));
        setTripHistory(mergedHistory);

        if (contactsRes.data?.contacts) {
          setEmergencyContacts(contactsRes.data.contacts);
        }

        const savedTripId = localStorage.getItem(ACTIVE_TRIP_KEY);
        const targetTripId =
          savedTripId && tripsList.some((t: Trip) => t.id === savedTripId)
            ? savedTripId
            : tripsList[0]?.id;
        if (targetTripId) {
          await loadTripDetails(targetTripId);
        }
      } catch {}
    },
    [loadTripDetails, loadFriends]
  );

  const parseInviteFromUrl = useCallback((rawInput: string) => {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) return;
    if (trimmed.includes('/track/')) return;

    try {
      const parsed = new URL(trimmed);
      const friendParam = parsed.searchParams.get('friend') || parsed.searchParams.get('friendCode');
      if (friendParam && friendParam.trim()) {
        setPendingFriendCodePrefill(friendParam.trim().toUpperCase());
        setActiveTab('friends');
        return;
      }
    } catch {}

    const currentActive = liveSyncRef.current.activeTrip || liveSyncRef.current.userTrips[0];
    const openInviteIfAllowed = (inviteData: {
      code: string;
      name?: string;
      start?: string;
      dest?: string;
      dlat?: number;
      dlng?: number;
    }) => {
      if (currentActive) {
        if (currentActive.trip_code === inviteData.code) {
          setActiveTab('group');
          alert(`You are already in "${currentActive.name}".`);
        } else {
          alert(
            `You are already in an active group trip ("${currentActive.name}"). Finish or leave your current trip before joining a new one.`
          );
        }
        return;
      }
      setPendingInvite(inviteData);
    };

    try {
      const parsed = new URL(trimmed);
      const code = parsed.searchParams.get('code') || parsed.searchParams.get('join');
      if (!code) return;
      openInviteIfAllowed({
        code: code.trim().toUpperCase(),
        name: parsed.searchParams.get('name') || undefined,
        start: parsed.searchParams.get('start') || undefined,
        dest: parsed.searchParams.get('dest') || undefined,
        dlat: parsed.searchParams.get('dlat') ? parseFloat(parsed.searchParams.get('dlat')!) : undefined,
        dlng: parsed.searchParams.get('dlng') ? parseFloat(parsed.searchParams.get('dlng')!) : undefined
      });
      return;
    } catch {}

    const alphanumericOnly = trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (alphanumericOnly.length >= 4 && alphanumericOnly.length <= 12) {
      openInviteIfAllowed({ code: alphanumericOnly });
    }
  }, []);

  // Load trip context, places, deep-link invite & battery on mount (no auth required)
  useEffect(() => {
    loadUserContext(user).then(() => {
      try {
        if (window.location.search) {
          parseInviteFromUrl(window.location.href);
        }
      } catch {}
    });

    let listenerHandle: any = null;
    let resumeHandle: any = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.getLaunchUrl()
        .then((res) => {
          if (res?.url) parseInviteFromUrl(res.url);
        })
        .catch(() => {});
      CapacitorApp.addListener('appUrlOpen', (event) => {
        if (event?.url) parseInviteFromUrl(event.url);
      })
        .then((h) => {
          listenerHandle = h;
        })
        .catch(() => {});
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          nudgeLocationWatch();
        }
      })
        .then((h) => {
          resumeHandle = h;
        })
        .catch(() => {});
    }

    api
      .get('/places/search')
      .then((res) => {
        if (res.data.places) setPlaces(res.data.places);
      })
      .catch(() => {});

    // Read real device battery when supported
    if ('getBattery' in navigator) {
      (navigator as any)
        .getBattery()
        .then((bat: any) => {
          setBatteryLevel(Math.round(bat.level * 100));
          bat.addEventListener('levelchange', () => setBatteryLevel(Math.round(bat.level * 100)));
        })
        .catch(() => {});
    }

    const handleOnline = () => {
      setIsOnline(true);
      nudgeLocationWatch();
      const s = getSocket();
      if (!s.connected) {
        s.connect();
      }
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      listenerHandle?.remove?.();
      resumeHandle?.remove?.();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [loadUserContext, parseInviteFromUrl]);

  // Continuous live GPS watch (Capacitor native GPS on Android + browser geolocation on web)
  useEffect(() => {
    return watchAccurateLocation((fix) => {
      setUserLocation({ lat: fix.lat, lng: fix.lng });
      if (fix.accuracyM !== undefined) setUserAccuracy(fix.accuracyM);
      setUserSpeed(fix.speedKmh || 0);
      if (fix.heading != null) setUserHeading(fix.heading);
    });
  }, []);

  // Keep screen awake during active Turn-by-Turn Navigation so Android never sleeps/throttles live GPS while driving
  useEffect(() => {
    const keepAwake = activeTab === 'map' && isMapNavigating;
    setKeepScreenOn(keepAwake);
    return () => {
      if (keepAwake) setKeepScreenOn(false);
    };
  }, [activeTab, isMapNavigating]);

  // Broadcast live location to trip room whenever GPS/trip updates (always on)
  useEffect(() => {
    if (!activeTrip || !user || !userLocation) return;
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('location-update', {
        tripId: activeTrip.id,
        userId: user.id,
        lat: userLocation.lat,
        lng: userLocation.lng,
        speed: userSpeed,
        batteryLevel,
        sharingActive: true
      });
    }
  }, [activeTrip?.id, user?.id, userLocation?.lat, userLocation?.lng, userSpeed, batteryLevel]);

  // WebSockets real-time sync setup + reconnect + periodic member sync
  useEffect(() => {
    if (!activeTrip || !user) return;
    const socket = getSocket();

    const joinRoom = () => {
      socket.emit('join-trip', { tripId: activeTrip.id, userId: user.id, userName: user.name });
      const { userLocation: curLoc, userSpeed: curSpeed, batteryLevel: curBat } = liveSyncRef.current;
      if (curLoc) {
        socket.emit('location-update', {
          tripId: activeTrip.id,
          userId: user.id,
          lat: curLoc.lat,
          lng: curLoc.lng,
          speed: curSpeed,
          batteryLevel: curBat,
          sharingActive: true
        });
      }
    };

    joinRoom();

    const onConnect = () => {
      joinRoom();
      loadTripDetails(activeTrip.id);
    };

    const onLocationBroadcast = (data: any) => {
      setGroupMembers((prev) => {
        const exists = prev.some((m) => m.id === data.userId);
        if (!exists) {
          loadTripDetails(activeTrip.id);
          return prev;
        }
        return prev.map((m) =>
          m.id === data.userId
            ? { ...m, lat: data.lat, lng: data.lng, speed: data.speed, battery_level: data.batteryLevel, is_online: true }
            : m
        );
      });
    };

    const onNewMessage = (msg: Message) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        const next = [...prev, msg];
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
        return next;
      });
    };

    const onMessageEdited = ({ messageId, text, edited_at }: { messageId: string; text: string; edited_at: string }) => {
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === messageId ? { ...m, text, edited_at } : m));
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
        return next;
      });
    };

    const onMessageDeleted = ({ messageId }: { messageId: string }) => {
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                text: 'This message was deleted',
                is_deleted: 1,
                attachment_type: undefined,
                attachment_data: null,
                is_pinned: 0,
                pinned_by: null
              }
            : m
        );
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
        return next;
      });
    };

    const onMessagePinned = ({
      messageId,
      is_pinned,
      pinned_by
    }: {
      messageId: string;
      is_pinned: number;
      pinned_by: string | null;
    }) => {
      setMessages((prev) => {
        const next = prev.map((m) => {
          if (is_pinned) {
            return m.id === messageId
              ? { ...m, is_pinned: 1, pinned_by }
              : { ...m, is_pinned: 0, pinned_by: null };
          }
          return m.id === messageId ? { ...m, is_pinned: 0, pinned_by: null } : m;
        });
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
        return next;
      });
    };

    const onPollCreated = (poll: Poll) => {
      setPolls((prev) => (prev.some((p) => p.id === poll.id) ? prev : [poll, ...prev]));
    };

    const onPollUpdated = ({ pollId, responses }: { pollId: string; responses: any[] }) => {
      setPolls((prev) => prev.map((p) => (p.id === pollId ? { ...p, responses } : p)));
    };

    const onSOSReceived = (alertData: any) => {
      setSosBanner({ userName: alertData.userName, lat: alertData.lat, lng: alertData.lng });
    };

    const onMemberJoined = (payload?: { userId?: string; userName?: string }) => {
      if (payload?.userId && payload.userId !== user.id) {
        pushNotification('joined', payload.userName || 'Friend');
      }
      loadTripDetails(activeTrip.id);
    };

    const onMemberLeft = (payload?: { userId?: string; userName?: string }) => {
      if (payload?.userId && payload.userId !== user.id) {
        pushNotification('left', payload.userName || 'Member');
      }
      loadTripDetails(activeTrip.id);
    };

    const onMemberOnline = (payload?: { userId?: string }) => {
      if (payload?.userId) {
        setGroupMembers((prev) => prev.map((m) => (m.id === payload.userId ? { ...m, is_online: true } : m)));
      }
    };

    const onMemberOffline = (payload: { userId: string }) => {
      setGroupMembers((prev) => prev.map((m) => (m.id === payload.userId ? { ...m, is_online: false } : m)));
    };

    const onMemberRouteBroadcast = (payload: { userId: string; selected_route: MemberSelectedRoute | null }) => {
      if (!payload?.userId) return;
      setGroupMembers((prev) =>
        prev.map((m) => (m.id === payload.userId ? { ...m, selected_route: payload.selected_route } : m))
      );
    };

    const onPitStopReceived = (alert: PitStopAlert) => {
      setActivePitStop(alert);
      const label =
        alert.type === 'fuel'
          ? '⛽ Low Fuel'
          : alert.type === 'food'
            ? '🍽️ Food Break'
            : alert.type === 'breakdown'
              ? '🔧 Breakdown'
              : '🚻 Restroom';
      if (alert.userId !== user.id) {
        pushNotification('pitstop', alert.userName, `${label} — ${alert.userName} requested a stop`);
      }
    };

    const onPitStopCleared = ({ alertId }: { alertId?: string }) => {
      setActivePitStop((cur) => (!alertId || (cur && cur.id === alertId) ? null : cur));
    };

    const onPlannerUpdated = (payload: {
      tripId?: string;
      itinerary?: TripItineraryItem[];
      packing?: TripPackingItem[];
    }) => {
      if (payload?.tripId && payload.tripId !== activeTrip.id) return;
      if (Array.isArray(payload?.itinerary)) setTripItinerary(payload.itinerary);
      if (Array.isArray(payload?.packing)) setTripPacking(payload.packing);
    };

    socket.on('connect', onConnect);
    socket.on('location-broadcast', onLocationBroadcast);
    socket.on('new-message', onNewMessage);
    socket.on('message-edited', onMessageEdited);
    socket.on('message-deleted', onMessageDeleted);
    socket.on('message-pinned', onMessagePinned);
    socket.on('poll-created', onPollCreated);
    socket.on('poll-updated', onPollUpdated);
    socket.on('sos-alert-received', onSOSReceived);
    socket.on('member-joined', onMemberJoined);
    socket.on('member-left', onMemberLeft);
    socket.on('member-online', onMemberOnline);
    socket.on('member-offline', onMemberOffline);
    socket.on('member-route-broadcast', onMemberRouteBroadcast);
    socket.on('pitstop-alert-received', onPitStopReceived);
    socket.on('pitstop-alert-cleared', onPitStopCleared);
    socket.on('planner-updated', onPlannerUpdated);

    // Stay online across ALL TripSync pages (Map, Group, AI, Split, Chat, Profile, SOS)
    const syncInterval = setInterval(() => {
      socket.emit('heartbeat', { tripId: activeTrip.id, userId: user.id, userName: user.name });
      loadTripDetails(activeTrip.id);
    }, 8000);

    const onVisibility = () => {
      if (!document.hidden) {
        socket.emit('heartbeat', { tripId: activeTrip.id, userId: user.id, userName: user.name });
        loadTripDetails(activeTrip.id);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    let appStateHandle: any = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          nudgeLocationWatch();
          if (!socket.connected) socket.connect();
          joinRoom();
          loadTripDetails(activeTrip.id);
        }
      })
        .then((h) => {
          appStateHandle = h;
        })
        .catch(() => {});
    }

    return () => {
      clearInterval(syncInterval);
      document.removeEventListener('visibilitychange', onVisibility);
      appStateHandle?.remove?.();
      socket.off('connect', onConnect);
      socket.off('location-broadcast', onLocationBroadcast);
      socket.off('new-message', onNewMessage);
      socket.off('message-edited', onMessageEdited);
      socket.off('message-deleted', onMessageDeleted);
      socket.off('message-pinned', onMessagePinned);
      socket.off('poll-created', onPollCreated);
      socket.off('poll-updated', onPollUpdated);
      socket.off('sos-alert-received', onSOSReceived);
      socket.off('member-joined', onMemberJoined);
      socket.off('member-left', onMemberLeft);
      socket.off('member-online', onMemberOnline);
      socket.off('member-offline', onMemberOffline);
      socket.off('member-route-broadcast', onMemberRouteBroadcast);
      socket.off('pitstop-alert-received', onPitStopReceived);
      socket.off('pitstop-alert-cleared', onPitStopCleared);
      socket.off('planner-updated', onPlannerUpdated);
    };
  }, [activeTrip?.id, user?.id, loadTripDetails, pushNotification]);

  // Reset arrival tracking & active pit-stop when switching/ending trip
  useEffect(() => {
    arrivedMembersRef.current.clear();
    setConvoyAlert(null);
    setActivePitStop(null);
  }, [activeTrip?.id]);

  // Feature #1: Real-time Convoy Separation Alert monitor
  useEffect(() => {
    if (!activeTrip || !userLocation || convoyLimitKm <= 0) {
      setConvoyAlert(null);
      return;
    }
    const now = Date.now();
    let worst: { member: TripMember; distKm: number } | null = null;
    for (const m of groupMembers) {
      if (m.id === user.id || m.lat == null || m.lng == null) continue;
      if (m.is_online === false) continue;
      const distKm = getDistanceKm(userLocation.lat, userLocation.lng, m.lat, m.lng);
      if (distKm > convoyLimitKm) {
        const dismissedAt = convoyDismissedRef.current.get(m.id) || 0;
        if (now - dismissedAt < 60000) continue;
        if (!worst || distKm > worst.distKm) {
          worst = { member: m, distKm };
        }
      }
    }
    setConvoyAlert(worst);
  }, [activeTrip?.id, convoyLimitKm, userLocation?.lat, userLocation?.lng, groupMembers, user.id]);

  // Feature #2: Automatic Destination Arrival Detection (<= 150m)
  useEffect(() => {
    if (!activeTrip || activeTrip.dest_lat == null || activeTrip.dest_lng == null) return;
    for (const m of groupMembers) {
      if (arrivedMembersRef.current.has(m.id)) continue;
      const lat = m.id === user.id && userLocation ? userLocation.lat : m.lat;
      const lng = m.id === user.id && userLocation ? userLocation.lng : m.lng;
      if (lat == null || lng == null) continue;
      const distKm = getDistanceKm(lat, lng, activeTrip.dest_lat, activeTrip.dest_lng);
      if (distKm <= 0.15) {
        arrivedMembersRef.current.add(m.id);
        pushNotification(
          'arrived',
          m.name,
          `🎉 ${m.id === user.id ? 'You' : m.name} arrived at ${activeTrip.destination.split(',')[0]}!`
        );
      }
    }
  }, [activeTrip?.id, activeTrip?.dest_lat, activeTrip?.dest_lng, activeTrip?.destination, groupMembers, userLocation?.lat, userLocation?.lng, user.id, pushNotification]);

  const cleanupCall = useCallback(() => {
    try {
      pcRef.current?.close();
    } catch {}
    pcRef.current = null;
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      localStreamRef.current = null;
    }
    incomingOfferRef.current = null;
    pendingIceRef.current = [];
    setLocalCallStream(null);
    setRemoteCallStream(null);
    setActiveCall(null);
  }, []);

  const acquireCallMedia = useCallback(async (callType: 'voice' | 'video') => {
    if (Capacitor.isNativePlatform() && callType === 'video') {
      try {
        await Camera.requestPermissions({ permissions: ['camera'] });
      } catch {}
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone/Camera is not supported on this device.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: callType === 'video' ? { facingMode: 'user' } : false
    });
    localStreamRef.current = stream;
    setLocalCallStream(stream);
    return stream;
  }, []);

  const createCallPeerConnection = useCallback(
    (peerId: string, stream: MediaStream) => {
      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      });
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const inbound = new MediaStream();
      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          setRemoteCallStream(event.streams[0]);
        } else if (event.track) {
          inbound.addTrack(event.track);
          setRemoteCallStream(inbound);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          getSocket().emit('call-ice-candidate', {
            toUserId: peerId,
            fromUserId: user.id,
            candidate: event.candidate
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setActiveCall((cur) => (cur ? { ...cur, status: 'connected' } : cur));
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupCall();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [user.id, cleanupCall]
  );

  // Broadcast App-Active Live GPS & Travel Status to Accepted Friends (idle / solo travel / group trip)
  useEffect(() => {
    const socket = getSocket();
    if (!socket.connected || !user?.id) return;
    const now = Date.now();
    const isMovingMode = friendActivity.activityMode !== 'idle' || Boolean(activeLiveShare);
    const minIntervalMs = isMovingMode ? 1000 : 2200;
    if (now - lastPresenceEmitAtRef.current < minIntervalMs && userLocation) {
      return;
    }
    lastPresenceEmitAtRef.current = now;

    const effectiveDest =
      friendActivity.destinationName ||
      (activeTrip?.destination ? activeTrip.destination : '');
    const effectiveMode = activeTrip ? 'group_trip' : friendActivity.activityMode;
    const nm = navMetricsRef.current;
    const routeCoords = nm.routeCoords;
    const routeKey =
      routeCoords && routeCoords.length >= 2
        ? `${routeCoords.length}:${routeCoords[0][0]},${routeCoords[0][1]}:${routeCoords[routeCoords.length - 1][0]},${routeCoords[routeCoords.length - 1][1]}`
        : '';
    const shouldAttachRoute = Boolean(activeLiveShare && routeKey && lastSharedRouteKeyRef.current !== routeKey);
    if (shouldAttachRoute) {
      lastSharedRouteKeyRef.current = routeKey;
    }

    socket.emit('presence-location-update', {
      userId: user.id,
      userName: user.name,
      userAvatar: user.avatar,
      friendCode: user.friend_code,
      lat: userLocation?.lat ?? null,
      lng: userLocation?.lng ?? null,
      speed: userSpeed,
      batteryLevel,
      heading: nm.headingDeg ?? userHeading ?? null,
      activityMode: effectiveMode,
      destinationName: effectiveDest,
      destLat: friendActivity.destLat ?? (activeTrip?.dest_lat ?? null),
      destLng: friendActivity.destLng ?? (activeTrip?.dest_lng ?? null),
      etaMins: activeLiveShare ? nm.etaMins : null,
      distanceKm: activeLiveShare ? nm.distanceKm : null,
      ...(shouldAttachRoute ? { routeCoords } : {}),
      tripName: activeTrip?.name || friendActivity.tripName || ''
    });
  }, [
    user?.id,
    user?.name,
    user?.avatar,
    user?.friend_code,
    userLocation?.lat,
    userLocation?.lng,
    userSpeed,
    batteryLevel,
    activeTrip?.id,
    activeTrip?.name,
    activeTrip?.destination,
    activeTrip?.dest_lat,
    activeTrip?.dest_lng,
    friendActivity.activityMode,
    friendActivity.destinationName,
    friendActivity.destLat,
    friendActivity.destLng,
    friendActivity.tripName,
    activeLiveShare?.token
  ]);

  // Global Socket User Registration, Friends Live Listeners + WebRTC Call Signaling
  useEffect(() => {
    const socket = getSocket();
    const registerUser = () => {
      socket.emit('register-user', {
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        friendCode: user.friend_code
      });
      const cur = liveSyncRef.current;
      const nm = navMetricsRef.current;
      socket.emit('presence-location-update', {
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        friendCode: user.friend_code,
        lat: cur.userLocation?.lat ?? null,
        lng: cur.userLocation?.lng ?? null,
        speed: cur.userSpeed,
        batteryLevel: cur.batteryLevel,
        heading: nm.headingDeg ?? null,
        activityMode: cur.activeTrip ? 'group_trip' : cur.friendActivity.activityMode,
        destinationName: cur.friendActivity.destinationName || cur.activeTrip?.destination || '',
        destLat: cur.friendActivity.destLat ?? cur.activeTrip?.dest_lat ?? null,
        destLng: cur.friendActivity.destLng ?? cur.activeTrip?.dest_lng ?? null,
        etaMins: cur.activeLiveShare ? nm.etaMins : null,
        distanceKm: cur.activeLiveShare ? nm.distanceKm : null,
        ...(cur.activeLiveShare && nm.routeCoords ? { routeCoords: nm.routeCoords } : {}),
        tripName: cur.activeTrip?.name || cur.friendActivity.tripName || ''
      });
      loadFriends(user);
    };
    registerUser();

    const onFriendReqReceived = (reqItem: any) => {
      if (!reqItem?.userId) return;
      pushNotification('friend', reqItem.name || 'Friend', `${reqItem.name || 'Traveler'} sent you a Friend Live request`);
      loadFriends(user);
    };

    const onFriendReqAccepted = (data: any) => {
      if (data?.byName) {
        pushNotification('friend', data.byName, `${data.byName} accepted your Friend request`);
      }
      loadFriends(user);
    };

    const onFriendShareUpdated = (data: any) => {
      if (!data?.friendId) return;
      setFriends((prev) => {
        const next = prev.map((f) =>
          f.friendId === data.friendId
            ? {
                ...f,
                theyShareWithMe: Boolean(data.theyShareWithMe),
                ...(data.theyShareWithMe
                  ? {}
                  : { lat: null, lng: null, speed: 0, isOnline: false, activityMode: 'paused' as const, destinationName: '' })
              }
            : f
        );
        saveLocalFriendsBackup(user.id, next);
        return next;
      });
      if (data.theyShareWithMe) loadFriends(user);
    };

    const onFriendRemoved = (data: any) => {
      if (data?.friendId) {
        removedFriendIdsRef.current.add(data.friendId);
        setFriends((prev) => {
          const next = prev.filter((f) => f.friendId !== data.friendId);
          saveLocalFriendsBackup(user.id, next);
          return next;
        });
      }
      loadFriends(user);
    };

    const onFriendLiveUpdate = (data: any) => {
      if (!data?.friendId) return;
      setFriends((prev) => {
        const idx = prev.findIndex((f) => f.friendId === data.friendId);
        if (idx === -1) {
          loadFriends(user);
          return prev;
        }
        const next = prev.map((f) =>
          f.friendId === data.friendId && f.theyShareWithMe
            ? {
                ...f,
                name: data.name || f.name,
                avatar: data.avatar || f.avatar,
                lat: data.lat != null ? data.lat : f.lat,
                lng: data.lng != null ? data.lng : f.lng,
                speed: data.speed ?? 0,
                batteryLevel: data.batteryLevel ?? f.batteryLevel,
                isOnline: true,
                activityMode: data.activityMode || 'idle',
                destinationName: data.destinationName || '',
                destLat: data.destLat ?? null,
                destLng: data.destLng ?? null,
                tripName: data.tripName || '',
                lastUpdated: data.lastUpdated || new Date().toISOString()
              }
            : f
        );
        saveLocalFriendsBackup(user.id, next);
        return next;
      });
    };

    const onFriendLiveOffline = (data: any) => {
      if (!data?.friendId) return;
      setFriends((prev) =>
        prev.map((f) =>
          f.friendId === data.friendId
            ? { ...f, isOnline: false, speed: 0, activityMode: 'idle', lastUpdated: data.lastUpdated || new Date().toISOString() }
            : f
        )
      );
    };

    const onCallOffer = (payload: any) => {
      if (!payload?.fromUserId || !payload?.sdp) return;
      if (activeCallRef.current) {
        socket.emit('call-reject', {
          toUserId: payload.fromUserId,
          fromUserId: user.id,
          reason: 'busy'
        });
        return;
      }
      incomingOfferRef.current = payload;
      pendingIceRef.current = [];
      setActiveCall({
        status: 'incoming',
        callType: payload.callType === 'video' ? 'video' : 'voice',
        peerId: payload.fromUserId,
        peerName: payload.fromUserName || 'Group Member',
        peerAvatar: payload.fromAvatar
      });
    };

    const onCallAnswer = async (payload: any) => {
      const pc = pcRef.current;
      if (!pc || !payload?.sdp) return;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        for (const c of pendingIceRef.current) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(c));
          } catch {}
        }
        pendingIceRef.current = [];
        setActiveCall((cur) => (cur ? { ...cur, status: 'connected' } : cur));
      } catch {}
    };

    const onCallIce = async (payload: any) => {
      if (!payload?.candidate) return;
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } catch {}
      } else {
        pendingIceRef.current.push(payload.candidate);
      }
    };

    const onCallReject = (payload: any) => {
      const reason = payload?.reason;
      cleanupCall();
      if (reason === 'offline') {
        alert('Friend app open pannala (offline). Un friend TripSync open panna udane Missed Call notification theriyum.');
      } else if (reason === 'busy') {
        alert('Member is currently on another call.');
      } else {
        alert('Call declined.');
      }
    };

    const onCallEnd = () => {
      cleanupCall();
    };

    const onMissedCall = (payload: any) => {
      const caller = payload?.fromUserName || 'Group Member';
      const kind = payload?.callType === 'video' ? 'video' : 'voice';
      pushNotification('missed_call', caller, `Missed ${kind} call from ${caller}`);
    };

    const onSafeCheckInAlert = (payload: SafeCheckInAlertEvent) => {
      if (!payload?.userId || payload.userId === user.id) return;
      playSoftZoneChime();
      try {
        if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 400]);
      } catch {}
      pushNotification(
        'safety',
        payload.userName || 'Friend',
        `🚨 ${payload.userName || 'Friend'} missed their Safe-Ride check-in!`
      );
      setIncomingFriendSafetyAlert(payload);
    };

    socket.on('connect', registerUser);
    socket.on('friend-request-received', onFriendReqReceived);
    socket.on('friend-request-accepted', onFriendReqAccepted);
    socket.on('friend-share-updated', onFriendShareUpdated);
    socket.on('friend-removed', onFriendRemoved);
    socket.on('friend-live-update', onFriendLiveUpdate);
    socket.on('friend-live-offline', onFriendLiveOffline);
    socket.on('call-offer', onCallOffer);
    socket.on('call-answer', onCallAnswer);
    socket.on('call-ice-candidate', onCallIce);
    socket.on('call-reject', onCallReject);
    socket.on('call-end', onCallEnd);
    socket.on('missed-call', onMissedCall);
    socket.on('safe-checkin-alert', onSafeCheckInAlert);

    return () => {
      socket.off('connect', registerUser);
      socket.off('friend-request-received', onFriendReqReceived);
      socket.off('friend-request-accepted', onFriendReqAccepted);
      socket.off('friend-share-updated', onFriendShareUpdated);
      socket.off('friend-removed', onFriendRemoved);
      socket.off('friend-live-update', onFriendLiveUpdate);
      socket.off('friend-live-offline', onFriendLiveOffline);
      socket.off('call-offer', onCallOffer);
      socket.off('call-answer', onCallAnswer);
      socket.off('call-ice-candidate', onCallIce);
      socket.off('call-reject', onCallReject);
      socket.off('call-end', onCallEnd);
      socket.off('missed-call', onMissedCall);
      socket.off('safe-checkin-alert', onSafeCheckInAlert);
    };
  }, [user.id, user.name, user.avatar, user.friend_code, cleanupCall, pushNotification, loadFriends]);

  const handleStartCall = async (member: TripMember, callType: 'voice' | 'video') => {
    const isAcceptedFriend = liveSyncRef.current.friends.some((f) => f.friendId === member.id);
    if ((!activeTrip && !isAcceptedFriend) || member.id === user.id) return;
    if (activeCallRef.current) return;

    try {
      const stream = await acquireCallMedia(callType);
      setActiveCall({
        status: 'outgoing',
        callType,
        peerId: member.id,
        peerName: member.name,
        peerAvatar: member.avatar,
        statusNote: member.is_online ? 'Ringing...' : 'Connecting...'
      });

      const pc = createCallPeerConnection(member.id, stream);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      getSocket().emit('call-offer', {
        tripId: activeTrip?.id || 'friend-call',
        toUserId: member.id,
        fromUserId: user.id,
        fromUserName: user.name,
        fromAvatar: user.avatar,
        callType,
        sdp: offer
      });
    } catch (err: any) {
      cleanupCall();
      alert(err?.message || 'Unable to access microphone/camera for calling.');
    }
  };

  const handleSendFriendRequest = async (targetCode: string): Promise<{ ok: boolean; message: string }> => {
    try {
      const res = await api.post('/friends/request', {
        fromUserId: user.id,
        fromName: user.name,
        fromAvatar: user.avatar,
        fromFriendCode: user.friend_code,
        targetFriendCode: targetCode
      });
      applyFriendsPayload(user.id, res.data);
      if (res.data?.status === 'accepted' || res.data?.status === 'already_friends') {
        return { ok: true, message: 'Already connected! Live sharing is active.' };
      }
      return { ok: true, message: `Friend request sent to ${targetCode}.` };
    } catch (err: any) {
      return {
        ok: false,
        message: err?.response?.data?.error || 'Could not send request. Check internet & code.'
      };
    }
  };

  const handleRespondFriendRequest = async (requestId: string, action: 'accept' | 'decline') => {
    try {
      const res = await api.post('/friends/respond', { requestId, userId: user.id, action });
      applyFriendsPayload(user.id, res.data);
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Unable to respond to friend request.');
    }
  };

  const handleToggleFriendShare = async (friendId: string, share: boolean) => {
    try {
      const res = await api.post('/friends/toggle-share', { userId: user.id, friendId, share });
      applyFriendsPayload(user.id, res.data);
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Unable to update sharing setting.');
    }
  };

  const handleRemoveFriend = async (friendId: string) => {
    removedFriendIdsRef.current.add(friendId);
    setFriends((prev) => {
      const next = prev.filter((f) => f.friendId !== friendId);
      saveLocalFriendsBackup(user.id, next);
      return next;
    });
    try {
      const res = await api.delete(`/friends/${user.id}/${friendId}`);
      applyFriendsPayload(user.id, res.data);
    } catch {}
  };

  const handleLocateFriend = (friend: LiveFriend) => {
    if (friend.lat == null || friend.lng == null) return;
    setMapFocusTarget({ lat: friend.lat, lng: friend.lng, seq: Date.now() });
    setActiveTab('map');
  };

  const handleCallFriend = (friend: LiveFriend, callType: 'voice' | 'video') => {
    handleStartCall(
      {
        id: friend.friendId,
        name: friend.name,
        avatar: friend.avatar,
        role: 'member',
        is_online: friend.isOnline
      },
      callType
    );
  };

  // Offline Satellite GPS Travel Alarm Evaluator (works 100% offline in bus/train/car)
  useEffect(() => {
    if (!userLocation) return;
    const armed = locationAlarms.filter((a) => a.enabled && !a.triggered);
    if (armed.length === 0) return;

    for (const alarm of armed) {
      const distM = Math.round(getDistanceKm(userLocation.lat, userLocation.lng, alarm.lat, alarm.lng) * 1000);
      if (distM <= alarm.radiusM) {
        setLocationAlarms((prev) => {
          const next = prev.map((a) => (a.id === alarm.id ? { ...a, triggered: true, enabled: false } : a));
          saveLocationAlarms(user.id, next);
          return next;
        });
        setRingingAlarm({ alarm, distM });
        startTravelAlarmRinging(alarm.name);
        break;
      }
    }
  }, [userLocation?.lat, userLocation?.lng, locationAlarms, user.id]);

  // Friend Arrival & Departure Zone Evaluator (Home / College / Office)
  useEffect(() => {
    if (friendZones.length === 0 || friends.length === 0) return;
    const events = evaluateFriendZones(
      friendZones,
      friends,
      zonePresenceRef.current,
      zoneCooldownRef.current
    );
    for (const ev of events) {
      const verb = ev.event === 'enter' ? 'arrived at' : 'left';
      const msg = `${ev.friend.name} ${verb} ${ev.zone.name}`;
      pushNotification('zone', ev.friend.name, msg);
      playSoftZoneChime(msg);
    }
  }, [friends, friendZones, pushNotification]);

  useEffect(() => {
    return () => {
      stopTravelAlarmRinging();
    };
  }, []);

  const handleDismissRingingAlarm = useCallback(() => {
    stopTravelAlarmRinging();
    setRingingAlarm(null);
  }, []);

  useBackHandler(Boolean(ringingAlarm), handleDismissRingingAlarm, 115);

  const handleAddAlarm = (data: { name: string; lat: number; lng: number; radiusM: number }) => {
    const newAlarm: LocationAlarm = {
      id: `alm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: data.name,
      lat: data.lat,
      lng: data.lng,
      radiusM: data.radiusM,
      enabled: true,
      triggered: false,
      createdAt: new Date().toISOString()
    };
    setLocationAlarms((prev) => {
      const filtered = prev.filter(
        (a) => !(Math.abs(a.lat - data.lat) < 0.002 && Math.abs(a.lng - data.lng) < 0.002)
      );
      const next = [newAlarm, ...filtered];
      saveLocationAlarms(user.id, next);
      return next;
    });
    setAlarmModalState({ open: false, target: null });
  };

  const handleToggleAlarm = (id: string) => {
    setLocationAlarms((prev) => {
      const next = prev.map((a) =>
        a.id === id
          ? a.triggered
            ? { ...a, enabled: true, triggered: false }
            : { ...a, enabled: !a.enabled, triggered: false }
          : a
      );
      saveLocationAlarms(user.id, next);
      return next;
    });
  };

  const handleDeleteAlarm = (id: string) => {
    setLocationAlarms((prev) => {
      const next = prev.filter((a) => a.id !== id);
      saveLocationAlarms(user.id, next);
      return next;
    });
  };

  const handleAddFriendZone = (zoneData: {
    name: string;
    friendId: string | 'all';
    lat: number;
    lng: number;
    radiusM: number;
    triggerOn: 'enter' | 'exit' | 'both';
  }) => {
    const newZone: FriendZone = {
      id: `zn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: zoneData.name,
      friendId: zoneData.friendId,
      lat: zoneData.lat,
      lng: zoneData.lng,
      radiusM: zoneData.radiusM,
      triggerOn: zoneData.triggerOn,
      enabled: true,
      createdAt: new Date().toISOString()
    };
    setFriendZones((prev) => {
      const next = [newZone, ...prev];
      saveFriendZones(user.id, next);
      return next;
    });
  };

  const handleToggleFriendZone = (id: string) => {
    setFriendZones((prev) => {
      const next = prev.map((z) => (z.id === id ? { ...z, enabled: !z.enabled } : z));
      saveFriendZones(user.id, next);
      return next;
    });
  };

  const handleDeleteFriendZone = (id: string) => {
    setFriendZones((prev) => {
      const next = prev.filter((z) => z.id !== id);
      saveFriendZones(user.id, next);
      return next;
    });
  };

  const handleLocateZone = (lat: number, lng: number) => {
    setMapFocusTarget({ lat, lng, seq: Date.now() });
    setActiveTab('map');
  };

  const handleAcceptCall = async () => {
    const offerPayload = incomingOfferRef.current;
    const curCall = activeCallRef.current;
    if (!offerPayload || !curCall) return;

    try {
      const stream = await acquireCallMedia(curCall.callType);
      const pc = createCallPeerConnection(offerPayload.fromUserId, stream);
      await pc.setRemoteDescription(new RTCSessionDescription(offerPayload.sdp));

      for (const c of pendingIceRef.current) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(c));
        } catch {}
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      getSocket().emit('call-answer', {
        toUserId: offerPayload.fromUserId,
        fromUserId: user.id,
        sdp: answer
      });

      setActiveCall((cur) => (cur ? { ...cur, status: 'connected' } : cur));
    } catch (err: any) {
      getSocket().emit('call-reject', {
        toUserId: offerPayload.fromUserId,
        fromUserId: user.id,
        reason: 'declined'
      });
      cleanupCall();
      alert(err?.message || 'Unable to access microphone/camera to answer call.');
    }
  };

  const handleRejectOrEndCall = () => {
    const curCall = activeCallRef.current;
    if (curCall) {
      if (curCall.status === 'incoming') {
        getSocket().emit('call-reject', {
          toUserId: curCall.peerId,
          fromUserId: user.id,
          reason: 'declined'
        });
      } else {
        getSocket().emit('call-end', {
          toUserId: curCall.peerId,
          fromUserId: user.id,
          fromUserName: user.name,
          callType: curCall.callType
        });
      }
    }
    cleanupCall();
  };

  const handleSaveProfileAndPreferences = async (
    profile: { name: string; age: number | null; gender: string; avatar: string; upi_id?: string },
    nextPrefs: UserPreferences
  ) => {
    setPreferences(nextPrefs);
    const activeUser: User = {
      ...user,
      name: profile.name.trim() || 'Traveler',
      age: profile.age,
      gender: profile.gender,
      upi_id: profile.upi_id !== undefined ? profile.upi_id.trim() : user.upi_id,
      avatar:
        profile.avatar ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(profile.name.trim() || 'Traveler')}`
    };
    setUser(activeUser);
    try {
      localStorage.setItem(DEVICE_USER_KEY, JSON.stringify(activeUser));
    } catch {}
    try {
      await api.put('/auth/preferences', {
        userId: activeUser.id,
        userName: activeUser.name,
        userAvatar: activeUser.avatar,
        age: activeUser.age,
        gender: activeUser.gender,
        upiId: activeUser.upi_id || '',
        travelMode: nextPrefs.travel_mode,
        avoidTolls: nextPrefs.avoid_tolls,
        avoidHighways: nextPrefs.avoid_highways,
        budgetTier: nextPrefs.budget_tier,
        dietaryPreference: nextPrefs.dietary_preference,
        stayPreference: nextPrefs.stay_preference,
        voiceName: nextPrefs.voice_name,
        units: nextPrefs.units
      });
    } catch {}
  };

  const handleSaveMyUpiId = async (upiId: string) => {
    await handleSaveProfileAndPreferences(
      {
        name: user.name,
        age: user.age ?? null,
        gender: user.gender || '',
        avatar: user.avatar,
        upi_id: upiId.trim()
      },
      preferences
    );
  };

  // AI Assistant Query Handler (with rich offline fallback if server unreachable)
  const handleAIQuery = async (query: string): Promise<AIResponse> => {
    try {
      const res = await api.post('/ai/query', {
        query,
        tripId: activeTrip?.id,
        userId: user?.id,
        currentLocation: userLocation,
        history: aiChatHistory.slice(-10).map((m) => ({ sender: m.sender, text: m.text }))
      });
      if (res.data?.response) return res.data;
    } catch {}

    const q = query.toLowerCase();
    if (q.includes('where') || q.includes('group') || q.includes('member')) {
      if (groupMembers.length === 0) {
        return {
          intent: 'SHOW_GROUP_STATUS',
          response: 'No active group members yet. Create or join a trip in Group tab!',
          action: 'NONE',
          data: {}
        };
      }
      const statusText = groupMembers
        .map((m) => `${m.name} (${m.is_online ? 'Online' : 'Offline'}${m.battery_level != null ? `, ${Math.round(m.battery_level)}%` : ''})`)
        .join(' • ');
      return {
        intent: 'SHOW_GROUP_STATUS',
        response: `Group Members (${groupMembers.length}): ${statusText}`,
        action: 'FOCUS_LIVE_GROUP_MAP',
        data: { members: groupMembers }
      };
    }

    if (q.includes('plan') || q.includes('itinerary')) {
      const start = activeTrip?.start_location || 'Your Start';
      const dest = activeTrip?.destination || 'Destination';
      return {
        intent: 'PLAN_TRIP',
        response: `Here is a quick 2-day plan from ${start} to ${dest}:`,
        action: 'GENERATED_ITINERARY',
        data: {
          title: `${start} to ${dest}`,
          budgetEst: '₹8000',
          days: [
            {
              day: 1,
              title: 'Arrival & Sightseeing',
              schedule: [
                { time: '07:00 AM', activity: `Start from ${start}` },
                { time: '01:00 PM', activity: `Lunch en route to ${dest}` },
                { time: '05:00 PM', activity: `Sunset spots in ${dest}` }
              ]
            },
            {
              day: 2,
              title: 'Explore & Return',
              schedule: [
                { time: '09:00 AM', activity: `Morning attractions in ${dest}` },
                { time: '04:30 PM', activity: `Return drive to ${start}` }
              ]
            }
          ]
        }
      };
    }

    return {
      intent: 'FALLBACK',
      response: activeTrip
        ? `I'm ready to help with "${activeTrip.name}"! Try asking "Where is everyone in our group?", "Find vegetarian restaurant", "Suggest meeting point", or "Plan a 2-day trip".`
        : 'I am Nexus AI! Create or join a trip first, then ask me about group member locations, meeting points, nearby restaurants/fuel, or route plans.',
      action: 'NONE',
      data: {}
    };
  };

  const handleExecuteAIAction = (action: string, data: any, navigateTo = false) => {
    if (action === 'SHOW_MEETING_POINT_SUGGESTION' && data?.meetingPoints) {
      setMeetingPoints(data.meetingPoints);
      setActiveMeetingPoint(data.meetingPoints[0]);
      if (navigateTo) setActiveTab('group');
    }
    if (action === 'FILTER_MAP_PLACES' && Array.isArray(data?.places)) {
      setPlaces((prev) => [...data.places, ...prev.filter((p) => !data.places.some((np: Place) => np.id === p.id))]);
      if (navigateTo) setActiveTab('map');
    }
    if (action === 'FOCUS_LIVE_GROUP_MAP' && navigateTo) {
      setActiveTab('map');
    }
    if ((action === 'ADD_EXPENSE' || action === 'OPEN_ADD_EXPENSE_MODAL') && navigateTo) {
      setActiveTab('expenses');
    }
  };

  const handleFindMeetingPoints = async () => {
    const res = await handleAIQuery('Suggest a place where everyone can meet');
    if (res.data?.meetingPoints) {
      setMeetingPoints(res.data.meetingPoints);
      setActiveMeetingPoint(res.data.meetingPoints[0]);
    }
  };

  // Stop & Trip Handlers
  const clearActiveTripUIState = () => {
    localStorage.removeItem(ACTIVE_TRIP_KEY);
    setActiveTrip(null);
    setGroupMembers([]);
    setStops([]);
    setTripItinerary([]);
    setTripPacking([]);
    setMessages([]);
    setPolls([]);
    setExpenses([]);
    setSettlements([]);
    setTotalExpense(0);
  };

  const handleCreateTrip = async (tripData: any) => {
    if (activeTrip || userTrips.length > 0) {
      const existingName = activeTrip?.name || userTrips[0]?.name || 'your current trip';
      alert(`You can only create or join one active group trip at a time. Please finish or leave "${existingName}" first.`);
      return;
    }
    let startCoords: { lat: number; lng: number } | null =
      tripData.startLat != null && tripData.startLng != null
        ? { lat: Number(tripData.startLat), lng: Number(tripData.startLng) }
        : null;
    if (!startCoords && tripData.startLocation?.trim()) {
      const startHits = await geocodeSearch(tripData.startLocation, userLocation);
      if (startHits[0]) {
        startCoords = { lat: parseFloat(startHits[0].lat), lng: parseFloat(startHits[0].lon) };
      } else {
        startCoords = await geocodeLocation(tripData.startLocation);
      }
    }
    const resolvedStart = startCoords || userLocation || { lat: 13.0827, lng: 80.2707 };

    let destCoords: { lat: number; lng: number } | null =
      tripData.destLat != null && tripData.destLng != null
        ? { lat: Number(tripData.destLat), lng: Number(tripData.destLng) }
        : null;
    if (!destCoords && tripData.destination?.trim()) {
      const destHits = await geocodeSearch(tripData.destination, resolvedStart);
      if (destHits[0]) {
        destCoords = { lat: parseFloat(destHits[0].lat), lng: parseFloat(destHits[0].lon) };
      } else {
        destCoords = await geocodeLocation(tripData.destination);
      }
    }
    const resolvedDest = destCoords || { lat: 11.9416, lng: 79.8083 };

    try {
      const res = await api.post('/trips/create', {
        ...tripData,
        startLocation: tripData.startLocation?.trim() || 'Current Location',
        startLat: resolvedStart.lat,
        startLng: resolvedStart.lng,
        destLat: resolvedDest.lat,
        destLng: resolvedDest.lng,
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        userAge: user.age,
        userGender: user.gender,
        userLat: userLocation?.lat ?? null,
        userLng: userLocation?.lng ?? null,
        batteryLevel
      });
      if (res.data?.trip) {
        localStorage.setItem(ACTIVE_TRIP_KEY, res.data.trip.id);
        setActiveTrip(res.data.trip);
        if (Array.isArray(res.data.members)) setGroupMembers(res.data.members);
        upsertLocalTripBundle(res.data.trip, res.data.members || []);
        await loadUserContext(user);
        await loadTripDetails(res.data.trip.id);
        return;
      }
      throw new Error('SERVER_NOT_CONFIGURED');
    } catch (err: any) {
      if (err?.response?.data?.error) {
        alert(err.response.data.error);
        return;
      }
      const bundle = createLocalTripBundle(tripData, user, resolvedStart, resolvedDest, userLocation, batteryLevel);
      setUserTrips((prev) => [bundle.trip, ...prev]);
      setActiveTrip(bundle.trip);
      setGroupMembers(bundle.members);
      setStops([]);
      setMessages([]);
      setPolls([]);
      setExpenses([]);
      setSettlements([]);
      setTotalExpense(0);
      localStorage.setItem(ACTIVE_TRIP_KEY, bundle.trip.id);
    }
  };

  const handleJoinTrip = async (code: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (activeTrip || userTrips.length > 0) {
      const existing = activeTrip || userTrips[0];
      if (existing?.trip_code === cleanCode) {
        setActiveTab('group');
        return;
      }
      alert(`You are already in an active group trip ("${existing?.name}"). Please finish or leave it before joining another trip.`);
      return;
    }
    try {
      const res = await api.post('/trips/join', {
        tripCode: cleanCode,
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        userAge: user.age,
        userGender: user.gender,
        lat: userLocation?.lat ?? null,
        lng: userLocation?.lng ?? null,
        batteryLevel
      });
      if (res.data?.trip) {
        localStorage.setItem(ACTIVE_TRIP_KEY, res.data.trip.id);
        setActiveTrip(res.data.trip);
        if (Array.isArray(res.data.members)) setGroupMembers(res.data.members);
        upsertLocalTripBundle(res.data.trip, res.data.members || []);
        await loadUserContext(user);
        await loadTripDetails(res.data.trip.id);
        alert(`Successfully joined trip ${res.data.trip.name}! 🎉`);
        return;
      }
      throw new Error('SERVER_NOT_CONFIGURED');
    } catch (err: any) {
      if (err?.response?.data?.error) {
        alert(err.response.data.error);
        return;
      }
      const localMatch = getLocalTripBundles().find((b) => b.trip.trip_code === cleanCode);
      if (localMatch) {
        await loadTripDetails(localMatch.trip.id);
        alert(`Opened trip ${localMatch.trip.name}! 🎉`);
      } else {
        alert(
          'Trip code not found on this device. Make sure the Render cloud server is live, or ask your friend to share the QR code / invite link!'
        );
      }
    }
  };

  const handleDeleteTrip = async (tripId: string) => {
    try {
      await api.delete(`/trips/${tripId}`, { params: { userId: user.id } });
    } catch (err: any) {
      if (err?.response?.status === 403 && err?.response?.data?.error) {
        alert(err.response.data.error);
        return;
      }
    }
    deleteLocalTripBundle(tripId);
    const remaining = userTrips.filter((t) => t.id !== tripId);
    setUserTrips(remaining);
    if (activeTrip?.id === tripId) {
      if (activeLiveShare?.autoExpireOnTripEnd) {
        handleStopLiveShare();
      }
      if (remaining.length > 0) {
        await loadTripDetails(remaining[0].id);
      } else {
        clearActiveTripUIState();
      }
    }
  };


  const handleLeaveTrip = async (tripId: string) => {
    try {
      const socket = getSocket();
      socket.emit('leave-trip', { tripId, userId: user.id, userName: user.name });
      await api.post(`/trips/${tripId}/leave`, { userId: user.id, userName: user.name });
    } catch {}
    pushNotification('left', user.name, 'You left the group trip');
    deleteLocalTripBundle(tripId);
    const remaining = userTrips.filter((t) => t.id !== tripId);
    setUserTrips(remaining);
    if (activeTrip?.id === tripId) {
      if (activeLiveShare?.autoExpireOnTripEnd) {
        handleStopLiveShare();
      }
      if (remaining.length > 0) {
        await loadTripDetails(remaining[0].id);
      } else {
        clearActiveTripUIState();
      }
    }
  };


  useEffect(() => {
    const key = `tripsync_live_share_${user.id}`;
    try {
      if (activeLiveShare) {
        localStorage.setItem(key, JSON.stringify(activeLiveShare));
      } else {
        localStorage.removeItem(key);
      }
    } catch {}
    if (!activeLiveShare?.expiresAt) return;
    const msLeft = new Date(activeLiveShare.expiresAt).getTime() - Date.now();
    if (msLeft <= 0) {
      setActiveLiveShare(null);
      return;
    }
    const timer = setTimeout(() => setActiveLiveShare(null), msLeft);
    return () => clearTimeout(timer);
  }, [activeLiveShare, user.id]);

  const handleNavMetricsChange = useCallback(
    (metrics: {
      headingDeg: number | null;
      etaMins: number | null;
      distanceKm: number | null;
      routeCoords: [number, number][] | null;
    }) => {
      navMetricsRef.current = metrics;
    },
    []
  );

  const handleStartLiveShare = useCallback(
    async (durationMinutes: number, autoExpireOnTripEnd: boolean) => {
      setIsGeneratingLiveShare(true);
      try {
        const nm = navMetricsRef.current;
        const destName = friendActivity.destinationName || activeTrip?.destination || '';
        const destLat = friendActivity.destLat ?? activeTrip?.dest_lat ?? null;
        const destLng = friendActivity.destLng ?? activeTrip?.dest_lng ?? null;
        const res = await api.post('/live-share/start', {
          userId: user.id,
          userName: user.name,
          userAvatar: user.avatar,
          lat: userLocation?.lat ?? null,
          lng: userLocation?.lng ?? null,
          speed: userSpeed,
          batteryLevel,
          heading: nm.headingDeg ?? userHeading ?? null,
          destinationName: destName,
          destLat,
          destLng,
          etaMins: nm.etaMins,
          distanceKm: nm.distanceKm,
          routeCoords: nm.routeCoords,
          durationMinutes
        });
        const base = getServerBaseUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
        const fullUrl = `${base}${res.data.path}`;
        lastSharedRouteKeyRef.current = '';
        setActiveLiveShare({
          token: res.data.token,
          url: fullUrl,
          expiresAt: res.data.expiresAt,
          autoExpireOnTripEnd
        });
      } catch (err: any) {
        alert(err?.response?.data?.error || 'Could not generate live tracking link. Check your connection.');
      } finally {
        setIsGeneratingLiveShare(false);
      }
    },
    [user, userLocation, userSpeed, batteryLevel, userHeading, friendActivity, activeTrip]
  );

  const handleStopLiveShare = useCallback(async () => {
    const currentToken = activeLiveShare?.token;
    setActiveLiveShare(null);
    lastSharedRouteKeyRef.current = '';
    try {
      await api.post('/live-share/stop', {
        userId: user.id,
        token: currentToken
      });
    } catch {}
  }, [activeLiveShare?.token, user.id]);

  const handleStartSafeRideTimer = useCallback(
    async (durationMinutes: number, mode: 'timer' | 'arrival') => {
      setIsSubmittingSafeRide(true);
      const graceSeconds = 60;
      const destName = friendActivity.destinationName || activeTrip?.destination || '';
      try {
        const res = await api.post('/sos/checkin/start', {
          userId: user.id,
          userName: user.name,
          tripId: activeTrip?.id || '',
          mode,
          durationMinutes,
          graceSeconds,
          destinationName: destName,
          lat: userLocation?.lat ?? null,
          lng: userLocation?.lng ?? null,
          batteryLevel
        });
        const checkInAt = res.data?.checkin?.checkInAt
          ? new Date(res.data.checkin.checkInAt).getTime()
          : Date.now() + durationMinutes * 60000;
        setSafeCheckIn({
          id: res.data?.checkin?.id || `chk-${Date.now()}`,
          durationMinutes,
          mode,
          checkInAt,
          graceSeconds,
          destinationName: destName || undefined,
          startedAt: Date.now()
        });
      } catch {
        setSafeCheckIn({
          id: `chk-${Date.now()}`,
          durationMinutes,
          mode,
          checkInAt: Date.now() + durationMinutes * 60000,
          graceSeconds,
          destinationName: destName || undefined,
          startedAt: Date.now()
        });
      } finally {
        setSafePromptGraceLeftSec(null);
        setSentSafeAlertInfo(null);
        setIsSubmittingSafeRide(false);
      }
    },
    [user.id, user.name, activeTrip?.id, activeTrip?.destination, friendActivity.destinationName, userLocation, batteryLevel]
  );

  const handleSafeCheckInConfirm = useCallback(
    async (extendMinutes?: number) => {
      stopTravelAlarmRinging();
      setSafePromptGraceLeftSec(null);
      const current = safeCheckIn;
      if (!current) return;
      setIsSubmittingSafeRide(true);
      try {
        const res = await api.post('/sos/checkin/safe', {
          userId: user.id,
          checkinId: current.id,
          extendMinutes,
          graceSeconds: current.graceSeconds,
          lat: userLocation?.lat ?? null,
          lng: userLocation?.lng ?? null
        });
        if (extendMinutes && extendMinutes > 0) {
          const nextCheckInAt = res.data?.checkInAt
            ? new Date(res.data.checkInAt).getTime()
            : Date.now() + extendMinutes * 60000;
          setSafeCheckIn({
            ...current,
            durationMinutes: extendMinutes,
            checkInAt: nextCheckInAt
          });
        } else {
          setSafeCheckIn(null);
        }
      } catch {
        if (extendMinutes && extendMinutes > 0) {
          setSafeCheckIn({
            ...current,
            durationMinutes: extendMinutes,
            checkInAt: Date.now() + extendMinutes * 60000
          });
        } else {
          setSafeCheckIn(null);
        }
      } finally {
        setIsSubmittingSafeRide(false);
      }
    },
    [safeCheckIn, user.id, userLocation]
  );

  const handleEscalateSafeCheckIn = useCallback(async () => {
    stopTravelAlarmRinging();
    setSafePromptGraceLeftSec(null);
    const current = safeCheckIn;
    setSafeCheckIn(null);
    const lat = userLocation?.lat ?? 13.0827;
    const lng = userLocation?.lng ?? 80.2707;
    try {
      await api.post('/sos/checkin/escalate', {
        userId: user.id,
        checkinId: current?.id,
        lat,
        lng
      });
    } catch {}
    try {
      await handleTriggerSOS();
    } catch {}

    const mapLink = `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
    const msg = `EMERGENCY (TripSync Safe-Ride): ${user.name} missed their safety check-in. Last live location: ${mapLink} (Battery ${batteryLevel}%)`;
    const nums = emergencyContacts
      .map((c) => (c.phone || '').replace(/[^\d+]/g, ''))
      .filter(Boolean)
      .join(',');
    const smsUrl = `sms:${nums}?body=${encodeURIComponent(msg)}`;
    setSentSafeAlertInfo({ smsUrl, message: msg });
  }, [safeCheckIn, userLocation, user.id, user.name, batteryLevel, emergencyContacts]);

  // Persist active Safe-Ride Check-In & monitor check-in deadline + 60s grace countdown
  useEffect(() => {
    const key = `tripsync_safe_checkin_${user.id}`;
    try {
      if (safeCheckIn) localStorage.setItem(key, JSON.stringify(safeCheckIn));
      else localStorage.removeItem(key);
    } catch {}
  }, [safeCheckIn, user.id]);

  useEffect(() => {
    if (!safeCheckIn || safePromptGraceLeftSec !== null) return;
    const check = () => {
      if (Date.now() >= safeCheckIn.checkInAt) {
        setSafePromptGraceLeftSec(safeCheckIn.graceSeconds || 60);
        startTravelAlarmRinging('Safe Ride Check In');
      }
    };
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [safeCheckIn, safePromptGraceLeftSec]);

  useEffect(() => {
    if (safePromptGraceLeftSec === null) return;
    if (safePromptGraceLeftSec <= 0) {
      handleEscalateSafeCheckIn();
      return;
    }
    const timer = setTimeout(() => {
      setSafePromptGraceLeftSec((s) => (s != null ? s - 1 : null));
    }, 1000);
    return () => clearTimeout(timer);
  }, [safePromptGraceLeftSec, handleEscalateSafeCheckIn]);

  // Auto-expire live browser link & trigger arrival check-in prompt when Solo Navigation ends
  useEffect(() => {
    if (wasNavigatingRef.current && !isMapNavigating) {
      if (activeLiveShare?.autoExpireOnTripEnd && !activeTrip) {
        handleStopLiveShare();
      }
      if (safeCheckIn?.mode === 'arrival' && safePromptGraceLeftSec === null) {
        setSafePromptGraceLeftSec(safeCheckIn.graceSeconds || 60);
        startTravelAlarmRinging('Safe Ride Arrival Check In');
      }
    }
    wasNavigatingRef.current = isMapNavigating;
  }, [isMapNavigating, activeLiveShare?.autoExpireOnTripEnd, activeTrip, handleStopLiveShare, safeCheckIn, safePromptGraceLeftSec]);

  const passportStats = useMemo(() => {
    const s = computeTravelPassportSummary(rideLogs, tripHistory, 'all');
    return { totalKm: s.totalKm, citiesCount: s.uniqueCitiesCount };
  }, [rideLogs, tripHistory]);

  const handleRideRecorded = useCallback(
    (record: RideLogRecord) => {
      const next = saveRideLog(user.id, record);
      setRideLogs(next);
    },
    [user.id]
  );

  const handleFinishTrip = async (tripId: string) => {
    const targetTrip = activeTrip?.id === tripId ? activeTrip : userTrips.find((t) => t.id === tripId);
    if (!targetTrip) return;

    const fallbackEntry = buildLocalTripHistoryEntry({
      trip: targetTrip,
      user,
      members: groupMembers,
      stops,
      expenses,
      totalExpense,
      messagesCount: 0
    });

    let savedEntry: TripHistoryItem = fallbackEntry;
    try {
      const socket = getSocket();
      socket.emit('leave-trip', { tripId, userId: user.id, userName: user.name });
      const res = await api.post(`/trips/${tripId}/finish`, {
        userId: user.id,
        userName: user.name
      });
      if (res.data?.historyEntry) {
        savedEntry = res.data.historyEntry;
      }
    } catch {}

    saveLocalTripHistoryEntry(savedEntry);
    setTripHistory((prev) => mergeTripHistoryLists([savedEntry], prev));
    pushNotification('left', user.name, `Finished "${targetTrip.name}" and saved to Trip History`);

    deleteLocalTripBundle(tripId);
    const remaining = userTrips.filter((t) => t.id !== tripId);
    setUserTrips(remaining);
    if (activeTrip?.id === tripId) {
      if (activeLiveShare?.autoExpireOnTripEnd) {
        handleStopLiveShare();
      }
      if (remaining.length > 0) {
        await loadTripDetails(remaining[0].id);
      } else {
        clearActiveTripUIState();
      }
    }
  };


  const handleDeleteHistory = async (historyId: string) => {
    try {
      await api.delete(`/trips/history/${user.id}/${historyId}`);
    } catch {}
    deleteLocalTripHistoryEntry(user.id, historyId);
    setTripHistory((prev) => prev.filter((h) => h.id !== historyId));
  };

  const handleStartTripAgain = async (item: TripHistoryItem) => {
    await handleCreateTrip({
      name: item.trip_name,
      startLocation: item.start_location,
      startLat: item.start_lat ?? undefined,
      startLng: item.start_lng ?? undefined,
      destination: item.destination,
      destLat: item.dest_lat ?? undefined,
      destLng: item.dest_lng ?? undefined,
      dateTime: new Date().toISOString().slice(0, 16),
      description: item.description || '',
      tripType: item.trip_type || 'road_trip',
      maxMembers: 10
    });
  };

  const handleAcceptInvite = async () => {
    if (!pendingInvite) return;
    const invite = pendingInvite;
    setPendingInvite(null);
    setActiveTab('group');

    const currentActive = activeTrip || userTrips[0];
    if (currentActive) {
      if (currentActive.trip_code !== invite.code) {
        alert(`You are already in an active group trip ("${currentActive.name}"). Finish or leave it before joining a new one.`);
      }
      return;
    }

    try {
      const res = await api.post('/trips/join', {
        tripCode: invite.code,
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        userAge: user.age,
        userGender: user.gender,
        lat: userLocation?.lat ?? null,
        lng: userLocation?.lng ?? null,
        batteryLevel,
        fallbackTrip: invite.name
          ? {
              name: invite.name,
              startLocation: invite.start || 'Start',
              destination: invite.dest || 'Destination',
              destLat: invite.dlat,
              destLng: invite.dlng
            }
          : undefined
      });
      if (res.data?.trip) {
        localStorage.setItem(ACTIVE_TRIP_KEY, res.data.trip.id);
        setActiveTrip(res.data.trip);
        if (Array.isArray(res.data.members)) setGroupMembers(res.data.members);
        upsertLocalTripBundle(res.data.trip, res.data.members || []);
        await loadUserContext(user);
        await loadTripDetails(res.data.trip.id);
        return;
      }
    } catch {}

    const existingLocal = getLocalTripBundles().find((b) => b.trip.trip_code === invite.code);
    if (existingLocal) {
      await loadTripDetails(existingLocal.trip.id);
      return;
    }

    const startCoords = userLocation || { lat: 13.0827, lng: 80.2707 };
    const destCoords = { lat: invite.dlat || 11.9416, lng: invite.dlng || 79.8083 };
    const bundle = createLocalTripBundle(
      {
        name: invite.name || `Group Trip (${invite.code})`,
        startLocation: invite.start || 'Start',
        destination: invite.dest || 'Destination'
      },
      user,
      startCoords,
      destCoords,
      userLocation,
      batteryLevel
    );
    const selfMember: TripMember = {
      id: user.id,
      name: user.name,
      avatar: user.avatar,
      age: user.age,
      gender: user.gender,
      role: 'member',
      lat: userLocation?.lat,
      lng: userLocation?.lng,
      battery_level: batteryLevel,
      is_online: true
    };
    const updatedBundle = updateLocalTripBundle(bundle.trip.id, (b) => ({
      ...b,
      trip: { ...b.trip, trip_code: invite.code },
      members: [selfMember]
    }));
    const finalTrip = updatedBundle ? updatedBundle.trip : { ...bundle.trip, trip_code: invite.code };
    setUserTrips((prev) => [finalTrip, ...prev]);
    setActiveTrip(finalTrip);
    setGroupMembers([selfMember]);
    setStops([]);
    setMessages([]);
    setPolls([]);
    setExpenses([]);
    setSettlements([]);
    setTotalExpense(0);
    localStorage.setItem(ACTIVE_TRIP_KEY, finalTrip.id);
  };

  const handleAddItinerary = async (data: {
    dayNumber: number;
    timeSlot: string;
    title: string;
    notes: string;
    locationName: string;
    lat: number | null;
    lng: number | null;
  }) => {
    if (!activeTrip) {
      const nextItem: TripItineraryItem = {
        id: `sitin-${Date.now()}`,
        trip_id: 'solo',
        day_number: data.dayNumber,
        time_slot: data.timeSlot,
        title: data.title,
        notes: data.notes,
        location_name: data.locationName,
        lat: data.lat,
        lng: data.lng,
        is_done: 0,
        created_by: user.name
      };
      setSoloPlanner((prev) => {
        const next = [...prev.itinerary, nextItem];
        saveSoloPlannerData(user.id, next, prev.packing);
        return { ...prev, itinerary: next };
      });
      return;
    }
    try {
      const res = await api.post(`/trips/${activeTrip.id}/itinerary`, { ...data, createdBy: user.name });
      if (Array.isArray(res.data?.itinerary)) setTripItinerary(res.data.itinerary);
      if (Array.isArray(res.data?.packing)) setTripPacking(res.data.packing);
    } catch {}
  };

  const handleToggleItinerary = async (itemId: string) => {
    if (!activeTrip) {
      setSoloPlanner((prev) => {
        const next = prev.itinerary.map((it) => (it.id === itemId ? { ...it, is_done: it.is_done ? 0 : 1 } : it));
        saveSoloPlannerData(user.id, next, prev.packing);
        return { ...prev, itinerary: next };
      });
      return;
    }
    try {
      const res = await api.post(`/trips/${activeTrip.id}/itinerary/${itemId}/toggle`);
      if (Array.isArray(res.data?.itinerary)) setTripItinerary(res.data.itinerary);
    } catch {}
  };

  const handleDeleteItinerary = async (itemId: string) => {
    if (!activeTrip) {
      setSoloPlanner((prev) => {
        const next = prev.itinerary.filter((it) => it.id !== itemId);
        saveSoloPlannerData(user.id, next, prev.packing);
        return { ...prev, itinerary: next };
      });
      return;
    }
    try {
      const res = await api.delete(`/trips/${activeTrip.id}/itinerary/${itemId}`);
      if (Array.isArray(res.data?.itinerary)) setTripItinerary(res.data.itinerary);
    } catch {}
  };

  const handleAddPacking = async (data: { itemName: string; category: string; assignedTo: string }) => {
    if (!activeTrip) {
      const nextPack: TripPackingItem = {
        id: `spack-${Date.now()}`,
        trip_id: 'solo',
        item_name: data.itemName,
        category: data.category,
        assigned_to: data.assignedTo,
        is_checked: 0,
        created_by: user.name
      };
      setSoloPlanner((prev) => {
        const next = [nextPack, ...prev.packing];
        saveSoloPlannerData(user.id, prev.itinerary, next);
        return { ...prev, packing: next };
      });
      return;
    }
    try {
      const res = await api.post(`/trips/${activeTrip.id}/packing`, { ...data, createdBy: user.name });
      if (Array.isArray(res.data?.packing)) setTripPacking(res.data.packing);
    } catch {}
  };

  const handleTogglePacking = async (itemId: string) => {
    if (!activeTrip) {
      setSoloPlanner((prev) => {
        const next = prev.packing.map((p) => (p.id === itemId ? { ...p, is_checked: p.is_checked ? 0 : 1 } : p));
        saveSoloPlannerData(user.id, prev.itinerary, next);
        return { ...prev, packing: next };
      });
      return;
    }
    try {
      const res = await api.post(`/trips/${activeTrip.id}/packing/${itemId}/toggle`);
      if (Array.isArray(res.data?.packing)) setTripPacking(res.data.packing);
    } catch {}
  };

  const handleDeletePacking = async (itemId: string) => {
    if (!activeTrip) {
      setSoloPlanner((prev) => {
        const next = prev.packing.filter((p) => p.id !== itemId);
        saveSoloPlannerData(user.id, prev.itinerary, next);
        return { ...prev, packing: next };
      });
      return;
    }
    try {
      const res = await api.delete(`/trips/${activeTrip.id}/packing/${itemId}`);
      if (Array.isArray(res.data?.packing)) setTripPacking(res.data.packing);
    } catch {}
  };

  const handleAddStop = async (stopData: any) => {
    if (!activeTrip) {
      const fallbackStop: TripStop = {
        id: 'stop-' + Date.now(),
        trip_id: 'local',
        stop_order: stops.length + 1,
        name: stopData.name,
        category: stopData.category || 'attraction',
        lat: stopData.lat || 12.6167,
        lng: stopData.lng || 80.1917,
        address: stopData.address,
        scheduled_time: stopData.scheduledTime || '12:00 PM',
        notes: stopData.notes
      };
      setStops((prev) => [...prev, fallbackStop]);
      return;
    }
    try {
      const res = await api.post(`/trips/${activeTrip.id}/stops`, stopData);
      if (res.data?.stops) setStops(res.data.stops);
    } catch {}
  };

  const personalSplitSummary = useMemo(() => {
    const expList = personalExpState.expenses;
    const total = expList.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const bMap: Record<string, { userId: string; name: string; paid: number; owed: number; net: number }> = {};

    expList.forEach((e: any) => {
      if (!bMap[e.payer_id]) {
        bMap[e.payer_id] = { userId: e.payer_id, name: e.payer_name, paid: 0, owed: 0, net: 0 };
      }
      bMap[e.payer_id].paid += Number(e.amount || 0);
      const pts: { id: string; name: string }[] =
        Array.isArray(e.participants) && e.participants.length > 0
          ? e.participants
          : [{ id: e.payer_id, name: e.payer_name }];
      const share = Number(e.amount || 0) / Math.max(1, pts.length);
      pts.forEach((p) => {
        if (!bMap[p.id]) bMap[p.id] = { userId: p.id, name: p.name, paid: 0, owed: 0, net: 0 };
        bMap[p.id].owed += share;
      });
    });

    (personalExpState.settlements || []).forEach((st: any) => {
      if (!bMap[st.fromUserId]) bMap[st.fromUserId] = { userId: st.fromUserId, name: st.from, paid: 0, owed: 0, net: 0 };
      if (!bMap[st.toUserId]) bMap[st.toUserId] = { userId: st.toUserId, name: st.to, paid: 0, owed: 0, net: 0 };
      bMap[st.fromUserId].paid += Number(st.amount || 0);
      bMap[st.toUserId].paid -= Number(st.amount || 0);
    });

    Object.values(bMap).forEach((b) => {
      b.net = Math.round((b.paid - b.owed) * 100) / 100;
    });

    const debtors = Object.values(bMap).filter((b) => b.net < -0.01).map((b) => ({ ...b, net: Math.abs(b.net) }));
    const creditors = Object.values(bMap).filter((b) => b.net > 0.01).map((b) => ({ ...b }));
    const list: Settlement[] = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(debtors[i].net, creditors[j].net);
      list.push({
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
    return { total, settlements: list };
  }, [personalExpState]);

  const handleAddExpense = async (expData: any) => {
    if (!activeTrip) {
      const newPersonal: any = {
        id: 'pexp-' + Date.now(),
        trip_id: 'personal',
        payer_id: expData.payerId,
        payer_name: expData.payerName,
        amount: parseFloat(expData.amount),
        category: expData.category,
        description: expData.description,
        receipt_data: expData.receiptData || undefined,
        participants: expData.participants || [{ id: user.id, name: user.name }],
        created_at: new Date().toISOString()
      };
      setPersonalExpState((prev) => {
        const nextExp = [newPersonal, ...prev.expenses];
        savePersonalExpenses(user.id, nextExp, prev.settlements);
        return { ...prev, expenses: nextExp };
      });
      return;
    }
    try {
      await api.post('/expenses/add', {
        tripId: activeTrip.id,
        payerId: expData.payerId,
        payerName: expData.payerName,
        amount: parseFloat(expData.amount),
        category: expData.category,
        description: expData.description,
        receiptData: expData.receiptData || ''
      });
      await refreshExpenses(activeTrip.id);
    } catch {
      const newExp: Expense = {
        id: 'exp-' + Date.now(),
        trip_id: activeTrip.id,
        payer_id: expData.payerId,
        payer_name: expData.payerName,
        amount: parseFloat(expData.amount),
        category: expData.category,
        description: expData.description,
        receipt_data: expData.receiptData || undefined,
        created_at: new Date().toISOString()
      };
      const updatedExpenses = [newExp, ...expenses];
      setExpenses(updatedExpenses);
      const summary = computeExpenseSummary(updatedExpenses, groupMembers);
      setTotalExpense(summary.totalExpense);
      setSettlements(summary.settlements);
      updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, expenses: updatedExpenses }));
    }
  };

  const handleSettleExpense = async (s: Settlement) => {
    if (!activeTrip) {
      setPersonalExpState((prev) => {
        const nextSettle = [...(prev.settlements || []), s];
        savePersonalExpenses(user.id, prev.expenses, nextSettle);
        return { ...prev, settlements: nextSettle };
      });
      return;
    }
    try {
      await api.post('/expenses/settle', {
        tripId: activeTrip.id,
        fromUserId: s.fromUserId,
        fromName: s.from,
        toUserId: s.toUserId,
        toName: s.to,
        amount: s.amount
      });
      await refreshExpenses(activeTrip.id);
    } catch {
      setSettlements((prev) => prev.filter((item) => !(item.fromUserId === s.fromUserId && item.toUserId === s.toUserId)));
    }
  };

  const handleSendMessage = (
    text: string,
    attachment?: { type: string; data: any },
    replyTo?: { id: string; sender_name: string; text: string; attachment_type?: string } | null
  ) => {
    if (!activeTrip) {
      alert('Please create or join a group trip first to use group chat.');
      return;
    }

    const localMsg: Message = {
      id: 'msg-' + Date.now(),
      trip_id: activeTrip.id,
      sender_id: user.id,
      sender_name: user.name,
      text,
      attachment_type: attachment?.type,
      attachment_data: attachment?.data,
      reply_to: replyTo || null,
      created_at: new Date().toISOString()
    };
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('send-message', {
        tripId: activeTrip.id,
        senderId: user.id,
        senderName: user.name,
        text,
        attachmentType: attachment?.type,
        attachmentData: attachment?.data,
        replyTo: replyTo || null
      });
    } else {
      setMessages((prev) => {
        const next = [...prev, localMsg];
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
        return next;
      });
    }
  };

  const handleEditMessage = (messageId: string, newText: string) => {
    if (!activeTrip || !newText.trim()) return;
    const cleanText = newText.trim();
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('edit-message', {
        tripId: activeTrip.id,
        messageId,
        senderId: user.id,
        newText: cleanText
      });
    }
    setMessages((prev) => {
      const next = prev.map((m) =>
        m.id === messageId ? { ...m, text: cleanText, edited_at: new Date().toISOString() } : m
      );
      updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
      return next;
    });
  };

  const handleDeleteMessageForEveryone = (messageId: string) => {
    if (!activeTrip) return;
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('delete-message-everyone', {
        tripId: activeTrip.id,
        messageId,
        senderId: user.id
      });
    }
    setMessages((prev) => {
      const next = prev.map((m) =>
        m.id === messageId
          ? {
              ...m,
              text: 'This message was deleted',
              is_deleted: 1,
              attachment_type: undefined,
              attachment_data: null,
              is_pinned: 0,
              pinned_by: null
            }
          : m
      );
      updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
      return next;
    });
  };

  const handleTogglePinMessage = (messageId: string, pinned: boolean) => {
    if (!activeTrip) return;
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('pin-message', {
        tripId: activeTrip.id,
        messageId,
        userName: user.name,
        pinned
      });
    }
    setMessages((prev) => {
      const next = prev.map((m) => {
        if (pinned) {
          return m.id === messageId
            ? { ...m, is_pinned: 1, pinned_by: user.name }
            : { ...m, is_pinned: 0, pinned_by: null };
        }
        return m.id === messageId ? { ...m, is_pinned: 0, pinned_by: null } : m;
      });
      updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, messages: next }));
      return next;
    });
  };

  const handleCreatePoll = async (question: string, options: string[]) => {
    if (!activeTrip) {
      alert('Please create or join a trip first to launch a poll.');
      return;
    }
    try {
      const res = await api.post(`/trips/${activeTrip.id}/polls`, {
        creatorId: user.id,
        creatorName: user.name,
        question,
        options
      });
      if (res.data?.poll) {
        setPolls((prev) => (prev.some((p) => p.id === res.data.poll.id) ? prev : [res.data.poll, ...prev]));
        return;
      }
      throw new Error('SERVER_NOT_CONFIGURED');
    } catch {
      const localPoll: Poll = {
        id: 'poll-' + Date.now(),
        trip_id: activeTrip.id,
        creator_id: user.id,
        creator_name: user.name,
        question,
        options,
        is_active: 1,
        responses: []
      };
      setPolls((prev) => {
        const next = [localPoll, ...prev];
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, polls: next }));
        return next;
      });
    }
  };

  const handleVotePoll = (pollId: string, optionIndex: number) => {
    if (!activeTrip) return;
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('vote-poll', {
        pollId,
        tripId: activeTrip.id,
        userId: user.id,
        optionIndex
      });
    } else {
      setPolls((prev) => {
        const next = prev.map((p) => {
          if (p.id !== pollId) return p;
          const responses = [...(p.responses || [])];
          const existing = responses.find((r) => r.option_index === optionIndex);
          if (existing) {
            existing.count += 1;
          } else {
            responses.push({ option_index: optionIndex, count: 1 });
          }
          return { ...p, responses };
        });
        updateLocalTripBundle(activeTrip.id, (b) => ({ ...b, polls: next }));
        return next;
      });
    }
  };

  const handleTriggerSOS = async () => {
    const lat = userLocation?.lat || 13.0827;
    const lng = userLocation?.lng || 80.2707;
    if (activeTrip && user) {
      const socket = getSocket();
      socket.emit('trigger-sos', {
        tripId: activeTrip.id,
        userId: user.id,
        userName: user.name,
        lat,
        lng
      });
    }
    return api.post('/sos/trigger', {
      tripId: activeTrip?.id,
      userId: user?.id,
      userName: user?.name,
      lat,
      lng
    });
  };

  const handleAddContact = async (c: { name: string; phone: string; relationship: string }) => {
    if (!user) return;
    try {
      const res = await api.post('/sos/contacts', { userId: user.id, ...c });
      setEmergencyContacts((prev) => [...prev, { id: res.data?.id || 'ec-' + Date.now(), ...c }]);
    } catch {
      setEmergencyContacts((prev) => [...prev, { id: 'ec-' + Date.now(), ...c }]);
    }
  };

  const handleChangeConvoyLimit = (km: number) => {
    setConvoyLimitKm(km);
    try {
      localStorage.setItem('tripsync_convoy_limit_km', String(km));
    } catch {}
    if (km <= 0) setConvoyAlert(null);
  };

  const handleSendPitStop = async (type: PitStopType) => {
    if (!activeTrip || !user) return;
    let loc = userLocation;
    if (!loc) {
      try {
        const fix = await getAccurateCurrentLocation();
        loc = { lat: fix.lat, lng: fix.lng };
        setUserLocation(loc);
      } catch {
        alert('Turn on GPS first to send a pit-stop alert with your location.');
        return;
      }
    }
    const label =
      type === 'fuel'
        ? '⛽ Low Fuel'
        : type === 'food'
          ? '🍽️ Food Break'
          : type === 'breakdown'
            ? '🔧 Breakdown'
            : '🚻 Restroom';
    const localAlert: PitStopAlert = {
      id: `pit-${Date.now()}`,
      tripId: activeTrip.id,
      userId: user.id,
      userName: user.name,
      type,
      lat: loc.lat,
      lng: loc.lng,
      timestamp: new Date().toISOString()
    };
    setActivePitStop(localAlert);
    const socket = getSocket();
    socket.emit('pitstop-alert', {
      tripId: activeTrip.id,
      userId: user.id,
      userName: user.name,
      type,
      lat: loc.lat,
      lng: loc.lng
    });
    pushNotification('pitstop', 'You', `Sent ${label} alert to group`);
  };

  const handleClearPitStop = () => {
    if (activeTrip && activePitStop) {
      getSocket().emit('pitstop-clear', { tripId: activeTrip.id, alertId: activePitStop.id });
    }
    setActivePitStop(null);
  };

  const handleLocateOnMap = (lat: number, lng: number) => {
    setMapFocusTarget({ lat, lng, seq: Date.now() });
    setActiveTab('map');
  };

  const handleRouteToPitStop = (alert: PitStopAlert) => {
    setMapStopRequest({
      name: `${alert.userName} (${alert.type})`,
      lat: alert.lat,
      lng: alert.lng,
      seq: Date.now()
    });
    setActiveTab('map');
  };

  const handleShareSelectedRoute = useCallback(
    (route: MemberSelectedRoute | null) => {
      if (!activeTrip?.id) return;
      setGroupMembers((prev) =>
        prev.map((m) => (m.id === user.id ? { ...m, selected_route: route } : m))
      );
      const socket = getSocket();
      socket.emit('member-route-update', {
        tripId: activeTrip.id,
        userId: user.id,
        coords: route?.coords || null,
        travelMode: route?.travelMode,
        distanceKm: route?.distanceKm,
        durationMins: route?.durationMins
      });
    },
    [activeTrip?.id, user.id]
  );

  const handleViewTripRoute = (trip: Trip) => {
    const destination = {
      lat: trip.dest_lat || 11.9416,
      lng: trip.dest_lng || 79.8083,
      name: trip.destination || trip.name
    };
    const origin = userLocation
      ? null
      : trip.start_lat != null && trip.start_lng != null
        ? { lat: trip.start_lat, lng: trip.start_lng, name: trip.start_location || 'Start' }
        : null;
    setMapDirectionsRequest({
      origin,
      destination,
      seq: Date.now(),
      isGroupTrip: true
    });
    setActiveTab('map');
  };

  return (
    <div
      className="h-full w-full overflow-hidden bg-slate-950 text-slate-100 font-sans flex flex-col"
      style={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      {/* Top Header App Bar (hidden during Map Directions / Navigation & Create Trip Pin Picker) */}
      {!(activeTab === 'map' && isMapDirectionsActive) && !(activeTab === 'group' && isGroupPinPickerOpen) && (
        <Navbar
          user={user}
          activeTrip={activeTrip}
          isOnline={isOnline}
          batteryLevel={batteryLevel}
          notifications={notifications}
          onClearNotifications={() => setNotifications([])}
          onMarkNotificationsRead={() =>
            setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })))
          }
          onOpenPreferences={() => {
            if (activeTab !== 'profile') setPreviousTab(activeTab);
            setActiveTab('profile');
          }}
          onOpenFriends={() => {
            if (activeTab === 'friends') {
              setActiveTab(previousTab === 'friends' ? 'map' : previousTab);
            } else {
              if (activeTab !== 'profile') setPreviousTab(activeTab);
              setActiveTab('friends');
            }
          }}
          friendRequestCount={incomingFriendRequests.length}
          onlineFriendCount={friends.filter((f) => f.theyShareWithMe && f.isOnline).length}
          isFriendsActive={activeTab === 'friends'}
        />
      )}

      {/* Desktop Top Tab Navigation (hidden during live Map navigation) */}
      {!(activeTab === 'map' && isMapNavigating) && (
        <NavigationTabs
          variant="top"
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          unreadMessagesCount={messages.length}
        />
      )}

      {/* Live Group Member Activity Notification Toast */}
      {activeToast && (
        <div className="shrink-0 bg-slate-900/95 border-b border-indigo-500/40 px-3 py-2 text-xs flex items-center justify-between gap-2 shadow-lg">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                activeToast.type === 'joined'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : activeToast.type === 'left' || activeToast.type === 'convoy'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    : activeToast.type === 'arrived'
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                      : activeToast.type === 'pitstop'
                        ? 'bg-amber-500/25 text-amber-200 border border-amber-400/50'
                        : activeToast.type === 'missed_call'
                          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                          : activeToast.type === 'friend'
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                            : activeToast.type === 'zone'
                              ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50'
                              : activeToast.type === 'online'
                                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              }`}
            >
              {activeToast.type}
            </span>
            <span className="text-slate-100 font-semibold truncate">{activeToast.message}</span>
          </div>
          <button
            onClick={() => setActiveToast(null)}
            className="text-slate-400 hover:text-white text-xs px-1.5 shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* Live Group SOS Alert Banner */}
      {sosBanner && (
        <div className="shrink-0 bg-rose-600 text-white px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 shadow-lg">
          <span className="truncate">
            🚨 SOS from {sosBanner.userName} ({sosBanner.lat.toFixed(4)}, {sosBanner.lng.toFixed(4)})
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => handleLocateOnMap(sosBanner.lat, sosBanner.lng)}
              className="px-2.5 py-1 bg-white text-rose-700 rounded-lg font-extrabold"
            >
              Locate
            </button>
            <button onClick={() => setSosBanner(null)} className="px-2 py-1 bg-rose-800 rounded-lg">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Emergency Missed Check-In Alert from Accepted Friend */}
      {incomingFriendSafetyAlert && (
        <div className="shrink-0 bg-rose-700 text-white px-3 py-2.5 text-xs font-bold flex items-center justify-between gap-2 shadow-xl animate-pulse">
          <span className="truncate">
            🚨 SAFETY ALERT: {incomingFriendSafetyAlert.userName} missed Safe-Ride check-in!
            {incomingFriendSafetyAlert.destinationName ? ` (${incomingFriendSafetyAlert.destinationName})` : ''}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {incomingFriendSafetyAlert.lat != null && incomingFriendSafetyAlert.lng != null && (
              <button
                type="button"
                onClick={() => {
                  handleLocateOnMap(incomingFriendSafetyAlert.lat!, incomingFriendSafetyAlert.lng!);
                }}
                className="px-2.5 py-1 bg-white text-rose-800 rounded-lg font-extrabold"
              >
                Locate
              </button>
            )}
            <button
              type="button"
              onClick={() => setIncomingFriendSafetyAlert(null)}
              className="px-2 py-1 bg-rose-900 rounded-lg"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Live Group Convoy Separation Alert Banner */}
      {activeTrip && convoyAlert && (
        <div className="shrink-0 bg-amber-600 text-white px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 shadow-lg">
          <span className="truncate">
            ⚠️ Convoy Alert: {convoyAlert.member.name} is {convoyAlert.distKm.toFixed(1)} km away
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {convoyAlert.member.lat != null && convoyAlert.member.lng != null && (
              <button
                onClick={() => handleLocateOnMap(convoyAlert.member.lat!, convoyAlert.member.lng!)}
                className="px-2.5 py-1 bg-white text-amber-800 rounded-lg font-extrabold"
              >
                Locate
              </button>
            )}
            <button
              onClick={() => handleStartCall(convoyAlert.member, 'voice')}
              className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-extrabold"
            >
              Call
            </button>
            <button
              onClick={() => {
                convoyDismissedRef.current.set(convoyAlert.member.id, Date.now());
                setConvoyAlert(null);
              }}
              className="px-2 py-1 bg-amber-800 rounded-lg"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Live Group Pit-Stop Alert Banner */}
      {activeTrip && activePitStop && (
        <div className="shrink-0 bg-indigo-700 text-white px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 shadow-lg">
          <span className="truncate">
            {activePitStop.type === 'fuel'
              ? '⛽ Low Fuel'
              : activePitStop.type === 'food'
                ? '🍽️ Food Break'
                : activePitStop.type === 'breakdown'
                  ? '🔧 Breakdown'
                  : '🚻 Restroom'}{' '}
            — {activePitStop.userName}
            {userLocation
              ? ` (${getDistanceKm(userLocation.lat, userLocation.lng, activePitStop.lat, activePitStop.lng).toFixed(1)} km)`
              : ''}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => handleRouteToPitStop(activePitStop)}
              className="px-2.5 py-1 bg-amber-400 text-slate-950 rounded-lg font-extrabold"
            >
              Route
            </button>
            <button
              onClick={() => handleLocateOnMap(activePitStop.lat, activePitStop.lng)}
              className="px-2.5 py-1 bg-white text-indigo-800 rounded-lg font-extrabold"
            >
              Locate
            </button>
            <button onClick={handleClearPitStop} className="px-2 py-1 bg-indigo-900 rounded-lg">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Dynamic Main View Switcher */}
      <main
        className={`flex-1 min-h-0 relative ${
          (activeTab === 'map' || activeTab === 'chat') && !showAnalyticsModal
            ? 'overflow-hidden flex flex-col'
            : 'overflow-y-auto'
        }`}
        style={{ flex: '1 1 0%', minHeight: 0, position: 'relative' }}
      >
        <div
          className="absolute inset-0"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            display: activeTab === 'map' && !showAnalyticsModal ? 'block' : 'none'
          }}
        >
          <MapView
            isVisible={activeTab === 'map'}
            onDirectionsModeChange={setIsMapDirectionsActive}
            onNavigationModeChange={setIsMapNavigating}
            onActivityStatusChange={setFriendActivity}
            hasActiveLiveShare={Boolean(activeLiveShare)}
            onOpenLiveShare={() => setIsLiveShareModalOpen(true)}
            safeCheckIn={safeCheckIn}
            onOpenSafeRide={() => setIsSafeRideModalOpen(true)}
            onRideRecorded={handleRideRecorded}
            onNavMetricsChange={handleNavMetricsChange}
            onOpenChat={() => setActiveTab('chat')}
            onCallMember={handleStartCall}
            userLocation={userLocation}
            userAccuracy={userAccuracy}
            userSpeed={userSpeed}
            userHeading={userHeading}
            batteryLevel={batteryLevel}
            currentUser={user}
            defaultAvoidTolls={preferences.avoid_tolls}
            hasActiveTrip={!!activeTrip}
            isKeyboardOpen={isKeyboardOpen}
            groupMembers={groupMembers}
            liveFriends={friends}
            locationAlarms={locationAlarms}
            friendZones={friendZones}
            places={places}
            stops={stops}
            meetingPointSuggestion={activeMeetingPoint}
            activePitStop={activePitStop}
            externalFocusTarget={mapFocusTarget}
            externalStopRequest={mapStopRequest}
            externalDirectionsRequest={mapDirectionsRequest}
            onSendPitStop={handleSendPitStop}
            onShareSelectedRoute={handleShareSelectedRoute}
            onOpenAlarmModal={(target) => setAlarmModalState({ open: true, target: target ?? null })}
            onSelectPlaceToNavigate={() => {}}
            onUpdateUserLocation={(loc) => setUserLocation(loc)}
            onAddStop={handleAddStop}
            onAcceptMeetingPoint={(mp) => setActiveMeetingPoint(mp)}
          />
        </div>

        {showAnalyticsModal && (
          <TripAnalyticsModal activeTrip={activeTrip} onClose={() => setShowAnalyticsModal(false)} />
        )}

        {!showAnalyticsModal && activeTab === 'group' && (
          <GroupDashboard
            activeTrip={activeTrip}
            userTrips={userTrips}
            tripHistory={tripHistory}
            members={groupMembers}
            currentUserId={user.id}
            meetingPoints={meetingPoints.length > 0 ? meetingPoints : activeMeetingPoint ? [activeMeetingPoint] : []}
            userLocation={userLocation}
            convoyLimitKm={convoyLimitKm}
            onChangeConvoyLimit={handleChangeConvoyLimit}
            activePitStop={activePitStop}
            onSendPitStop={handleSendPitStop}
            onClearPitStop={handleClearPitStop}
            onLocateMember={(lat, lng) => handleLocateOnMap(lat, lng)}
            onViewTripRoute={handleViewTripRoute}
            onPinPickerOpenChange={setIsGroupPinPickerOpen}
            onCreateTrip={handleCreateTrip}
            onJoinTrip={handleJoinTrip}
            onScannedInvite={parseInviteFromUrl}
            onSelectTrip={loadTripDetails}
            onDeleteTrip={handleDeleteTrip}
            onLeaveTrip={handleLeaveTrip}
            onFinishTrip={handleFinishTrip}
            onDeleteHistory={handleDeleteHistory}
            onStartTripAgain={handleStartTripAgain}
            onRefreshTrip={() => {
              if (activeTrip) loadTripDetails(activeTrip.id);
            }}
            onCallMember={handleStartCall}
            onAcceptMeetingPoint={(mp) => {
              setActiveMeetingPoint(mp);
              setActiveTab('map');
            }}
            onFindMeetingPoints={handleFindMeetingPoints}
            onOpenAnalytics={() => setShowAnalyticsModal(true)}
            hasActiveLiveShare={Boolean(activeLiveShare)}
            onOpenLiveShare={() => setIsLiveShareModalOpen(true)}
            itineraryCount={activeTrip ? tripItinerary.length : soloPlanner.itinerary.length}
            packingDoneCount={(activeTrip ? tripPacking : soloPlanner.packing).filter((p) => Boolean(p.is_checked)).length}
            packingTotalCount={(activeTrip ? tripPacking : soloPlanner.packing).length}
            onOpenPlanner={() => setIsPlannerOpen(true)}
            onOpenPassport={() => setIsPassportOpen(true)}
            onOpenSOS={() => {
              setPreviousTab('group');
              setActiveTab('sos');
            }}
          />
        )}

        {!showAnalyticsModal && activeTab === 'ai' && (
          <AIAssistantModal
            assistantName={preferences.voice_name || 'Nexus'}
            activeTrip={activeTrip}
            chatHistory={aiChatHistory}
            onChatHistoryChange={setAiChatHistory}
            onSendQuery={handleAIQuery}
            onExecuteAction={handleExecuteAIAction}
          />
        )}

        {!showAnalyticsModal && activeTab === 'expenses' && (
          <ExpenseManager
            expenses={activeTrip ? expenses : personalExpState.expenses}
            settlements={activeTrip ? settlements : personalSplitSummary.settlements}
            totalExpense={activeTrip ? totalExpense : personalSplitSummary.total}
            members={groupMembers}
            friends={friends}
            hasActiveTrip={Boolean(activeTrip)}
            currentUser={user}
            garageAlertCount={garageAlertCount}
            onOpenGarage={() => setShowGarageModal(true)}
            onSaveMyUpiId={handleSaveMyUpiId}
            onAddExpense={handleAddExpense}
            onSettle={handleSettleExpense}
          />
        )}

        {!showAnalyticsModal && activeTab === 'chat' && (
          <GroupChat
            activeTrip={activeTrip}
            members={groupMembers}
            messages={messages}
            polls={polls}
            currentUser={user}
            onSendMessage={handleSendMessage}
            onEditMessage={handleEditMessage}
            onDeleteMessageForEveryone={handleDeleteMessageForEveryone}
            onTogglePinMessage={handleTogglePinMessage}
            onCreatePoll={handleCreatePoll}
            onVotePoll={handleVotePoll}
            onCallMember={handleStartCall}
            onFinishTrip={handleFinishTrip}
            onLeaveTrip={handleLeaveTrip}
            onDeleteTrip={handleDeleteTrip}
            onOpenGroupTab={() => setActiveTab('group')}
          />
        )}

        {!showAnalyticsModal && activeTab === 'sos' && (
          <SOSModule
            userLocation={userLocation}
            emergencyContacts={emergencyContacts}
            places={places}
            safeCheckIn={safeCheckIn}
            onOpenSafeRide={() => setIsSafeRideModalOpen(true)}
            onTriggerSOS={handleTriggerSOS}
            onAddContact={handleAddContact}
            onNavigateToHospital={(lat, lng) => {
              setUserLocation({ lat, lng });
              setActiveTab('map');
            }}
          />
        )}

        {!showAnalyticsModal && activeTab === 'friends' && (
          <FriendsPage
            currentUser={user}
            friends={friends}
            incomingRequests={incomingFriendRequests}
            outgoingRequests={outgoingFriendRequests}
            friendZones={friendZones}
            userLocation={userLocation}
            pendingCodePrefill={pendingFriendCodePrefill}
            onConsumeCodePrefill={() => setPendingFriendCodePrefill(null)}
            onSendRequest={handleSendFriendRequest}
            onRespondRequest={handleRespondFriendRequest}
            onToggleShare={handleToggleFriendShare}
            onRemoveFriend={handleRemoveFriend}
            onLocateFriend={handleLocateFriend}
            onCallFriend={handleCallFriend}
            onAddFriendZone={handleAddFriendZone}
            onToggleFriendZone={handleToggleFriendZone}
            onDeleteFriendZone={handleDeleteFriendZone}
            onLocateZone={handleLocateZone}
            hasActiveLiveShare={Boolean(activeLiveShare)}
            onOpenLiveShare={() => setIsLiveShareModalOpen(true)}
            onBackToMap={() => setActiveTab(previousTab === 'friends' ? 'map' : previousTab)}
          />
        )}

        {!showAnalyticsModal && activeTab === 'profile' && (
          <ProfilePage
            user={user}
            preferences={preferences}
            garageAlertCount={garageAlertCount}
            onOpenGarage={() => setShowGarageModal(true)}
            passportStats={passportStats}
            onOpenPassport={() => setIsPassportOpen(true)}
            onSaveProfile={handleSaveProfileAndPreferences}
            onBack={() => setActiveTab(previousTab === 'profile' ? 'map' : previousTab)}
          />
        )}
      </main>

      {/* Mobile Bottom Native Tab Bar (hidden when soft keyboard is open or during live Map navigation) */}
      {!isKeyboardOpen && !(activeTab === 'map' && isMapNavigating) && (
        <NavigationTabs
          variant="bottom"
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          unreadMessagesCount={messages.length}
        />
      )}

      {showExitHint && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[1200] px-4 py-2 rounded-full bg-slate-900/95 border border-slate-700 text-slate-100 text-xs font-semibold shadow-2xl pointer-events-none">
          Press back again to exit TripSync
        </div>
      )}

      {/* Global Modals */}
      <LocationAlarmModal
        isOpen={alarmModalState.open}
        targetPlace={alarmModalState.target}
        alarms={locationAlarms}
        userLocation={userLocation}
        onAddAlarm={handleAddAlarm}
        onToggleAlarm={handleToggleAlarm}
        onDeleteAlarm={handleDeleteAlarm}
        onClose={() => setAlarmModalState({ open: false, target: null })}
      />

      <LiveShareModal
        isOpen={isLiveShareModalOpen}
        activeShare={activeLiveShare}
        riderName={user.name}
        destinationName={friendActivity.destinationName || activeTrip?.destination || undefined}
        isGenerating={isGeneratingLiveShare}
        onStartShare={handleStartLiveShare}
        onStopShare={handleStopLiveShare}
        onClose={() => setIsLiveShareModalOpen(false)}
      />

      <TripPlannerModal
        isOpen={isPlannerOpen}
        tripTitle={activeTrip ? activeTrip.name : 'Solo Trip Planner & Packing'}
        members={groupMembers}
        itinerary={activeTrip ? tripItinerary : soloPlanner.itinerary}
        packing={activeTrip ? tripPacking : soloPlanner.packing}
        userLocation={userLocation}
        onAddItinerary={handleAddItinerary}
        onToggleItinerary={handleToggleItinerary}
        onDeleteItinerary={handleDeleteItinerary}
        onAddPacking={handleAddPacking}
        onTogglePacking={handleTogglePacking}
        onDeletePacking={handleDeletePacking}
        onLocatePoint={(lat, lng) => handleLocateOnMap(lat, lng)}
        onClose={() => setIsPlannerOpen(false)}
      />

      <TravelPassportModal
        isOpen={isPassportOpen}
        userName={user.name}
        rideLogs={rideLogs}
        tripHistory={tripHistory}
        onDeleteRideLog={(id) => setRideLogs(deleteRideLog(user.id, id))}
        onClose={() => setIsPassportOpen(false)}
      />

      <GarageModal
        isOpen={showGarageModal}
        userId={user.id}
        onVehiclesChanged={(vs) => setGarageAlertCount(countUrgentReminders(vs))}
        onClose={() => setShowGarageModal(false)}
      />

      <SafeRideModal
        isOpen={isSafeRideModalOpen}
        activeSession={safeCheckIn}
        friendsCount={friends.length}
        contactsCount={emergencyContacts.length}
        emergencyContacts={emergencyContacts}
        navEtaMins={navMetricsRef.current?.etaMins ?? null}
        destinationName={friendActivity.destinationName || activeTrip?.destination || undefined}
        isSubmitting={isSubmittingSafeRide}
        onStartTimer={handleStartSafeRideTimer}
        onCheckInSafe={handleSafeCheckInConfirm}
        onTriggerEmergencyNow={handleEscalateSafeCheckIn}
        onClose={() => setIsSafeRideModalOpen(false)}
      />

      {/* Full-Screen "Are You Safe?" Check-In Prompt */}
      {safePromptGraceLeftSec !== null && (
        <div className="fixed inset-0 z-[1350] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-gradient-to-b from-emerald-600/25 via-slate-900 to-rose-950/40 border-2 border-emerald-400 rounded-3xl p-6 text-center shadow-2xl space-y-4">
            <div className="w-20 h-20 rounded-full bg-emerald-500 text-slate-950 mx-auto flex items-center justify-center animate-bounce shadow-xl shadow-emerald-500/40">
              <ShieldCheck className="w-10 h-10" />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-black uppercase tracking-widest text-emerald-300">
                Safe-Ride Check-In Time
              </span>
              <h3 className="text-2xl font-black text-white">Are You Safe?</h3>
              <p className="text-sm font-bold text-amber-300">
                Auto-alert fires in <span className="text-rose-400 font-mono text-lg">{safePromptGraceLeftSec}s</span>
              </p>
              <p className="text-xs text-slate-300">
                Press &ldquo;I&apos;m Safe&rdquo; now or emergency alerts with live GPS will be sent to your friends &amp; SOS contacts.
              </p>
            </div>
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleSafeCheckInConfirm()}
                className="w-full py-3.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-base shadow-xl active:scale-95 transition-all"
              >
                Yes, I&apos;m Safe • Arrived
              </button>
              <button
                type="button"
                onClick={() => handleSafeCheckInConfirm(safeCheckIn?.durationMinutes || 15)}
                className="w-full py-3 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs shadow-lg active:scale-95 transition-all"
              >
                I&apos;m Safe • Extend +{safeCheckIn?.durationMinutes || 15} Min
              </button>
              <button
                type="button"
                onClick={handleEscalateSafeCheckIn}
                className="w-full py-2.5 rounded-full bg-rose-600/30 hover:bg-rose-600/50 border border-rose-400/50 text-rose-200 font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Send Help Alert Immediately</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto-Alert Dispatched + Quick SMS Confirmation Modal */}
      {sentSafeAlertInfo && (
        <div className="fixed inset-0 z-[1360] bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border-2 border-rose-500 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 rounded-full bg-rose-600 text-white mx-auto flex items-center justify-center animate-pulse">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-white">Emergency Alert Sent</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Your live GPS location &amp; SOS alert were dispatched to your TripSync Friends and group trip.
            </p>
            {emergencyContacts.length > 0 && (
              <a
                href={sentSafeAlertInfo.smsUrl}
                className="w-full py-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg"
              >
                Send SMS to Emergency Contacts ({emergencyContacts.length})
              </a>
            )}
            <button
              type="button"
              onClick={() => setSentSafeAlertInfo(null)}
              className="w-full py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Full-Screen Ringing Travel Wake-Up Alarm Overlay */}
      {ringingAlarm && (
        <div className="fixed inset-0 z-[1300] bg-slate-950/92 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-gradient-to-b from-amber-500/20 via-slate-900 to-slate-950 border-2 border-amber-400 rounded-3xl p-6 text-center shadow-[0_24px_80px_rgba(245,158,11,0.45)] space-y-4">
            <div className="w-20 h-20 rounded-full bg-amber-500 text-slate-950 mx-auto flex items-center justify-center animate-bounce shadow-xl shadow-amber-500/40">
              <BellRing className="w-10 h-10" />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-black uppercase tracking-widest text-amber-300">
                Location Alarm Triggered
              </span>
              <h3 className="text-xl font-black text-white leading-snug">
                Approaching {ringingAlarm.alarm.name}
              </h3>
              <p className="text-sm font-bold text-cyan-300">
                {ringingAlarm.distM < 1000
                  ? `${ringingAlarm.distM} m away`
                  : `${(ringingAlarm.distM / 1000).toFixed(1)} km away`}{' '}
                (Set for {formatRadiusLabel(ringingAlarm.alarm.radiusM)})
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismissRingingAlarm}
              className="w-full py-3.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-base shadow-xl transition-all active:scale-95"
            >
              I&apos;m Awake • Dismiss Alarm
            </button>
          </div>
        </div>
      )}

      <CallModal
        call={activeCall}
        localStream={localCallStream}
        remoteStream={remoteCallStream}
        onAccept={handleAcceptCall}
        onRejectOrEnd={handleRejectOrEndCall}
      />

      {/* Accept Group Trip Invite Modal (Deep Link / QR Scan) */}
      {pendingInvite && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-indigo-500/50 rounded-2xl p-6 w-full max-w-sm space-y-4 shadow-2xl text-center">
            <span className="inline-block px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 text-[11px] font-bold border border-indigo-500/30">
              GROUP TRIP INVITE
            </span>
            <h3 className="text-xl font-black text-white">
              {pendingInvite.name || 'Accept Group Trip?'}
            </h3>
            {(pendingInvite.start || pendingInvite.dest) && (
              <p className="text-xs text-slate-300">
                {pendingInvite.start || 'Start'} ➔{' '}
                <strong className="text-emerald-400">{pendingInvite.dest || 'Destination'}</strong>
              </p>
            )}
            <div className="bg-slate-800 border border-slate-700 rounded-xl py-2 px-4 inline-block">
              <span className="text-[10px] text-slate-400 block">TRIP CODE</span>
              <span className="font-mono text-base font-black text-indigo-400">{pendingInvite.code}</span>
            </div>
            {!Capacitor.isNativePlatform() && (
              <a
                href={(() => {
                  const p = new URLSearchParams({ code: pendingInvite.code });
                  if (pendingInvite.name) p.set('name', pendingInvite.name);
                  if (pendingInvite.start) p.set('start', pendingInvite.start);
                  if (pendingInvite.dest) p.set('dest', pendingInvite.dest);
                  if (pendingInvite.dlat) p.set('dlat', String(pendingInvite.dlat));
                  if (pendingInvite.dlng) p.set('dlng', String(pendingInvite.dlng));
                  return /android/i.test(navigator.userAgent)
                    ? `intent://join?${p.toString()}#Intent;scheme=tripsync;package=com.tripsync.app;end`
                    : `tripsync://join?${p.toString()}`;
                })()}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg flex items-center justify-center gap-1.5"
              >
                Open in TripSync App
              </a>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => setPendingInvite(null)}
                className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Decline
              </button>
              <button
                onClick={handleAcceptInvite}
                className="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-lg"
              >
                Accept Group Trip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

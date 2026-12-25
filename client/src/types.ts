export interface User {
  id: string;
  name: string;
  email: string;
  avatar: string;
  friend_code?: string;
  upi_id?: string;
  age?: number | null;
  gender?: string;
}

export interface UserPreferences {
  user_id?: string;
  travel_mode: 'driving' | 'two_wheeler' | 'walking' | 'transit' | 'cycling';
  avoid_tolls: boolean;
  avoid_highways: boolean;
  budget_tier: 'budget' | 'medium' | 'luxury';
  dietary_preference: 'all' | 'vegetarian' | 'non_vegetarian' | 'vegan';
  stay_preference: 'hotel' | 'resort' | 'hostel' | 'villa';
  voice_name: string;
  units: 'km' | 'mi';
}

export interface Trip {
  id: string;
  name: string;
  start_location: string;
  start_lat: number;
  start_lng: number;
  destination: string;
  dest_lat: number;
  dest_lng: number;
  date_time: string;
  description?: string;
  trip_type: string;
  max_members: number;
  trip_code: string;
  owner_id: string;
  status: string;
}

export interface MemberSelectedRoute {
  coords: [number, number][];
  travelMode?: string;
  distanceKm?: number;
  durationMins?: number;
  updatedAt?: string;
}

export interface TripMember {
  id: string;
  name: string;
  avatar: string;
  age?: number | null;
  gender?: string;
  role: 'admin' | 'member';
  joined_at?: string;
  lat?: number;
  lng?: number;
  speed?: number;
  battery_level?: number;
  is_online?: boolean;
  sharing_active?: boolean;
  last_updated?: string;
  upi_id?: string;
  selected_route?: MemberSelectedRoute | null;
}

export interface TripStop {
  id: string;
  trip_id: string;
  stop_order: number;
  name: string;
  category: string;
  lat: number;
  lng: number;
  address?: string;
  scheduled_time?: string;
  notes?: string;
}

export interface Place {
  id: string;
  name: string;
  category: string;
  subcategory?: string;
  lat: number;
  lng: number;
  address?: string;
  rating: number;
  price_level: number;
  opening_hours?: string;
  phone?: string;
  amenities: string[];
  distanceKm?: number;
}

export interface MeetingPoint {
  id: string;
  name: string;
  category: string;
  lat: number;
  lng: number;
  rating: number;
  amenities: string[];
  totalDetourMins: number;
  avgDetourMins: number;
  score: number;
  rationale: string[];
  memberBreakdown: {
    name: string;
    distToMeetingPointKm: number;
    timeToMeetingPointMins: number;
    detourMins: number;
  }[];
}

export interface MessageReply {
  id: string;
  sender_name: string;
  text: string;
  attachment_type?: string;
}

export interface Message {
  id: string;
  trip_id: string;
  sender_id: string;
  sender_name: string;
  text: string;
  attachment_type?: string;
  attachment_data?: any;
  reply_to?: MessageReply | null;
  edited_at?: string | null;
  is_deleted?: number | boolean;
  is_pinned?: number | boolean;
  pinned_by?: string | null;
  created_at: string;
}

export interface Poll {
  id: string;
  trip_id: string;
  creator_id: string;
  creator_name: string;
  question: string;
  options: string[];
  is_active: number;
  responses?: { option_index: number; count: number }[];
}

export interface Expense {
  id: string;
  trip_id: string;
  payer_id: string;
  payer_name: string;
  amount: number;
  category: string;
  description?: string;
  receipt_data?: string;
  created_at: string;
}

export interface Settlement {
  from: string;
  fromUserId: string;
  to: string;
  toUserId: string;
  toUpiId?: string;
  amount: number;
}

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  relationship: string;
}

export interface AIResponse {
  intent: string;
  response: string;
  action: string;
  data: any;
}

export interface AIChatMessage {
  sender: 'user' | 'ai';
  text: string;
  action?: string;
  data?: any;
}

export type PitStopType = 'fuel' | 'food' | 'breakdown' | 'restroom';

export interface PitStopAlert {
  id: string;
  tripId: string;
  userId: string;
  userName: string;
  type: PitStopType;
  lat: number;
  lng: number;
  timestamp: string;
}

export interface GroupNotification {
  id: string;
  type: 'joined' | 'left' | 'online' | 'offline' | 'missed_call' | 'arrived' | 'pitstop' | 'convoy' | 'friend' | 'zone' | 'safety';
  userName: string;
  message: string;
  timestamp: string;
  read: boolean;
}

export interface LocationAlarm {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusM: number; // e.g. 500, 1000, 2000, 5000
  enabled: boolean;
  triggered: boolean;
  createdAt: string;
}

export interface FriendZone {
  id: string;
  name: string; // e.g. Home, College, Office
  friendId: string | 'all'; // 'all' = any accepted friend, or specific friendId
  lat: number;
  lng: number;
  radiusM: number; // e.g. 150, 300, 500, 1000
  triggerOn: 'enter' | 'exit' | 'both';
  enabled: boolean;
  createdAt: string;
}

export interface FriendActivityState {
  activityMode: 'idle' | 'travel' | 'group_trip';
  destinationName: string;
  destLat: number | null;
  destLng: number | null;
  tripName: string;
}

export interface LiveFriend {
  linkId: string;
  friendId: string;
  name: string;
  avatar: string;
  friendCode: string;
  theyShareWithMe: boolean;
  iShareWithThem: boolean;
  lat: number | null;
  lng: number | null;
  speed: number;
  batteryLevel: number;
  isOnline: boolean;
  activityMode: 'idle' | 'travel' | 'group_trip' | 'paused';
  destinationName: string;
  destLat: number | null;
  destLng: number | null;
  tripName: string;
  lastUpdated: string | null;
}

export interface FriendRequestItem {
  requestId: string;
  userId: string;
  name: string;
  avatar: string;
  friendCode: string;
  createdAt?: string;
}

export interface TripHistoryItem {
  id: string;
  user_id: string;
  trip_id: string;
  trip_name: string;
  trip_code: string;
  trip_type: string;
  start_location: string;
  start_lat?: number | null;
  start_lng?: number | null;
  destination: string;
  dest_lat?: number | null;
  dest_lng?: number | null;
  date_time?: string;
  description?: string;
  user_role: 'admin' | 'member';
  distance_km: number;
  member_count: number;
  members: { id: string; name: string; avatar?: string; role: string }[];
  stops: TripStop[];
  expenses: Expense[];
  total_expense: number;
  messages_count: number;
  created_at?: string;
  finished_at: string;
}

export interface ParkedVehicleSpot {
  id: string;
  lat: number;
  lng: number;
  vehicleType: 'car' | 'bike' | 'other';
  label: string;
  floorNote: string;
  photoDataUrl?: string;
  parkedAt: string;
}

export interface BreadcrumbPoint {
  lat: number;
  lng: number;
  ts: number;
}

export interface BreadcrumbTrailState {
  id: string;
  name: string;
  isRecording: boolean;
  isReturning: boolean;
  startedAt: string;
  points: BreadcrumbPoint[];
}

export type RoadAlertType = 'accident' | 'police' | 'traffic' | 'waterlogging' | 'closed';

export interface RoadAlert {
  id: string;
  type: RoadAlertType;
  lat: number;
  lng: number;
  reporterId: string;
  reporterName: string;
  note: string;
  upvotes: number;
  clearedVotes: number;
  createdAt: string;
  expiresAt: string;
}

export interface GarageVehicle {
  id: string;
  name: string;
  vehicleKind: 'bike' | 'car' | 'ev';
  fuelType: 'petrol' | 'diesel' | 'ev';
  plateNo?: string;
  odometerKm: number;
  insuranceDue?: string;
  pucDue?: string;
  nextServiceKm?: number;
  nextServiceDate?: string;
  createdAt: string;
}

export interface FuelLogEntry {
  id: string;
  vehicleId: string;
  odometerKm: number;
  litresOrKwh: number;
  costRs: number;
  fullTank: boolean;
  date: string;
  note?: string;
}

export interface SafeCheckInSession {
  id: string;
  durationMinutes: number;
  mode: 'timer' | 'arrival';
  checkInAt: number; // Epoch ms when "I'm Safe" check-in prompt rings
  graceSeconds: number;
  destinationName?: string;
  startedAt: number;
}

export interface SafeCheckInAlertEvent {
  sosId?: string;
  checkinId?: string;
  userId: string;
  userName: string;
  destinationName?: string;
  lat: number | null;
  lng: number | null;
  batteryLevel?: number;
  missedAt: string;
}

export type CommuteSlotKey = 'home' | 'work' | 'college';

export interface CommutePlace {
  slot: CommuteSlotKey;
  label: string;
  name: string;
  lat: number;
  lng: number;
}

export interface TripItineraryItem {
  id: string;
  trip_id: string;
  day_number: number;
  time_slot?: string;
  title: string;
  notes?: string;
  location_name?: string;
  lat?: number | null;
  lng?: number | null;
  is_done: number | boolean;
  created_by?: string;
}

export interface TripPackingItem {
  id: string;
  trip_id: string;
  item_name: string;
  category?: string;
  assigned_to?: string;
  is_checked: number | boolean;
  created_by?: string;
}

export interface RideLogRecord {
  id: string;
  kind: 'solo' | 'group' | 'commute';
  destinationName: string;
  cityTag: string;
  travelMode: string;
  distanceKm: number;
  durationMins: number;
  avgSpeedKmh: number;
  topSpeedKmh: number;
  startedAt: string;
  endedAt: string;
}

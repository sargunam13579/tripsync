const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dbDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const dbPath = path.join(dbDir, 'tripsync.db');
const db = new Database(dbPath);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      avatar TEXT,
      age INTEGER,
      gender TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY,
      travel_mode TEXT DEFAULT 'driving',
      avoid_tolls INTEGER DEFAULT 0,
      avoid_highways INTEGER DEFAULT 0,
      budget_tier TEXT DEFAULT 'medium',
      dietary_preference TEXT DEFAULT 'all',
      stay_preference TEXT DEFAULT 'hotel',
      voice_name TEXT DEFAULT 'Nexus',
      units TEXT DEFAULT 'km',
      language TEXT DEFAULT 'en',
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trips (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      start_location TEXT,
      start_lat REAL,
      start_lng REAL,
      destination TEXT NOT NULL,
      dest_lat REAL,
      dest_lng REAL,
      date_time TEXT,
      description TEXT,
      trip_type TEXT DEFAULT 'road_trip',
      max_members INTEGER DEFAULT 10,
      trip_code TEXT UNIQUE NOT NULL,
      owner_id TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(owner_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS trip_members (
      trip_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (trip_id, user_id),
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS location_sessions (
      trip_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      lat REAL,
      lng REAL,
      speed REAL DEFAULT 0,
      battery_level REAL DEFAULT 100,
      is_online INTEGER DEFAULT 1,
      sharing_active INTEGER DEFAULT 1,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (trip_id, user_id),
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trip_stops (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      stop_order INTEGER NOT NULL,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'attraction',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      address TEXT,
      scheduled_time TEXT,
      notes TEXT,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trip_itinerary_items (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      day_number INTEGER NOT NULL DEFAULT 1,
      time_slot TEXT DEFAULT '',
      title TEXT NOT NULL,
      notes TEXT DEFAULT '',
      location_name TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      is_done INTEGER DEFAULT 0,
      created_by TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trip_packing_items (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      item_name TEXT NOT NULL,
      category TEXT DEFAULT 'Essentials',
      assigned_to TEXT DEFAULT '',
      is_checked INTEGER DEFAULT 0,
      created_by TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS places (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      address TEXT,
      rating REAL DEFAULT 4.5,
      price_level INTEGER DEFAULT 2,
      opening_hours TEXT DEFAULT '09:00 - 22:00',
      phone TEXT,
      photos TEXT,
      amenities TEXT
    );

    CREATE TABLE IF NOT EXISTS place_reviews (
      id TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      rating REAL NOT NULL,
      comment TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS saved_places (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      place_id TEXT NOT NULL,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_place_pins (
      user_id TEXT NOT NULL,
      place_id TEXT NOT NULL,
      name TEXT NOT NULL,
      address TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      category TEXT DEFAULT 'place',
      is_saved INTEGER DEFAULT 0,
      custom_label TEXT DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, place_id)
    );

    CREATE TABLE IF NOT EXISTS place_updates (
      id TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS place_photos (
      id TEXT PRIMARY KEY,
      place_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      image_data TEXT NOT NULL,
      caption TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      text TEXT NOT NULL,
      attachment_type TEXT,
      attachment_data TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      creator_id TEXT NOT NULL,
      creator_name TEXT NOT NULL,
      question TEXT NOT NULL,
      options TEXT NOT NULL,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS poll_responses (
      poll_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      option_index INTEGER NOT NULL,
      PRIMARY KEY (poll_id, user_id),
      FOREIGN KEY(poll_id) REFERENCES polls(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      payer_id TEXT NOT NULL,
      payer_name TEXT NOT NULL,
      amount REAL NOT NULL,
      category TEXT DEFAULT 'food',
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expense_shares (
      expense_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      share_amount REAL NOT NULL,
      PRIMARY KEY (expense_id, user_id),
      FOREIGN KEY(expense_id) REFERENCES expenses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settlements (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      from_user_id TEXT NOT NULL,
      from_name TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      to_name TEXT NOT NULL,
      amount REAL NOT NULL,
      settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(trip_id) REFERENCES trips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS emergency_contacts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      relationship TEXT,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sos_events (
      id TEXT PRIMARY KEY,
      trip_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      status TEXT DEFAULT 'active',
      triggered_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS trip_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      trip_id TEXT NOT NULL,
      trip_name TEXT NOT NULL,
      trip_code TEXT NOT NULL,
      trip_type TEXT DEFAULT 'road_trip',
      start_location TEXT,
      start_lat REAL,
      start_lng REAL,
      destination TEXT NOT NULL,
      dest_lat REAL,
      dest_lng REAL,
      date_time TEXT,
      description TEXT,
      user_role TEXT DEFAULT 'member',
      distance_km REAL DEFAULT 0,
      member_count INTEGER DEFAULT 1,
      members_json TEXT DEFAULT '[]',
      stops_json TEXT DEFAULT '[]',
      expenses_json TEXT DEFAULT '[]',
      total_expense REAL DEFAULT 0,
      messages_count INTEGER DEFAULT 0,
      created_at TEXT,
      finished_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS friend_links (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      requester_share INTEGER NOT NULL DEFAULT 1,
      recipient_share INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(requester_id, recipient_id)
    );

    CREATE TABLE IF NOT EXISTS user_live_status (
      user_id TEXT PRIMARY KEY,
      lat REAL,
      lng REAL,
      speed REAL DEFAULT 0,
      battery_level REAL DEFAULT 100,
      is_online INTEGER DEFAULT 0,
      activity_mode TEXT DEFAULT 'idle',
      destination_name TEXT DEFAULT '',
      dest_lat REAL,
      dest_lng REAL,
      trip_name TEXT DEFAULT '',
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS live_share_links (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_avatar TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      speed REAL DEFAULT 0,
      battery_level REAL DEFAULT 100,
      heading REAL,
      destination_name TEXT DEFAULT '',
      dest_lat REAL,
      dest_lng REAL,
      eta_mins REAL,
      distance_km REAL,
      route_json TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS road_alerts (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      reporter_id TEXT NOT NULL,
      reporter_name TEXT DEFAULT 'Rider',
      note TEXT DEFAULT '',
      upvotes INTEGER DEFAULT 1,
      cleared_votes INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL
    );

    CREATE TABLE IF NOT EXISTS safe_checkins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      trip_id TEXT DEFAULT '',
      mode TEXT DEFAULT 'timer',
      duration_mins INTEGER DEFAULT 15,
      destination_name TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      speed REAL DEFAULT 0,
      battery_level REAL DEFAULT 100,
      status TEXT NOT NULL DEFAULT 'active',
      due_at DATETIME NOT NULL,
      alerted_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_updated DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_trip_code ON trips(trip_code);
    CREATE INDEX IF NOT EXISTS idx_friend_links_req ON friend_links(requester_id, status);
    CREATE INDEX IF NOT EXISTS idx_friend_links_rec ON friend_links(recipient_id, status);
    CREATE INDEX IF NOT EXISTS idx_live_share_user ON live_share_links(user_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_road_alerts_active ON road_alerts(expires_at, lat, lng);
    CREATE INDEX IF NOT EXISTS idx_safe_checkins_active ON safe_checkins(status, due_at);
    CREATE INDEX IF NOT EXISTS idx_messages_trip ON messages(trip_id);
    CREATE INDEX IF NOT EXISTS idx_stops_trip ON trip_stops(trip_id);
    CREATE INDEX IF NOT EXISTS idx_itinerary_trip ON trip_itinerary_items(trip_id, day_number);
    CREATE INDEX IF NOT EXISTS idx_packing_trip ON trip_packing_items(trip_id);
    CREATE INDEX IF NOT EXISTS idx_trip_history_user ON trip_history(user_id, finished_at);
    CREATE INDEX IF NOT EXISTS idx_places_lat_lng ON places(lat, lng);
    CREATE INDEX IF NOT EXISTS idx_places_name_lower ON places(name);
    CREATE INDEX IF NOT EXISTS idx_user_place_pins_user ON user_place_pins(user_id);
    CREATE INDEX IF NOT EXISTS idx_place_updates_place ON place_updates(place_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_place_photos_place ON place_photos(place_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_place_reviews_place ON place_reviews(place_id, created_at);
  `);
}

initSchema();

// Safe column migrations for existing databases
try { db.exec('ALTER TABLE users ADD COLUMN age INTEGER'); } catch {}
try { db.exec("ALTER TABLE users ADD COLUMN gender TEXT DEFAULT ''"); } catch {}
try { db.exec("ALTER TABLE place_reviews ADD COLUMN user_name TEXT DEFAULT 'Traveler'"); } catch {}
try { db.exec('ALTER TABLE messages ADD COLUMN edited_at TEXT'); } catch {}
try { db.exec('ALTER TABLE messages ADD COLUMN is_deleted INTEGER DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE messages ADD COLUMN reply_to_json TEXT'); } catch {}
try { db.exec('ALTER TABLE messages ADD COLUMN is_pinned INTEGER DEFAULT 0'); } catch {}
try { db.exec('ALTER TABLE messages ADD COLUMN pinned_by TEXT'); } catch {}
try { db.exec('ALTER TABLE location_sessions ADD COLUMN route_json TEXT'); } catch {}
try { db.exec('ALTER TABLE location_sessions ADD COLUMN route_updated_at TEXT'); } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN friend_code TEXT'); } catch {}
try { db.exec("ALTER TABLE users ADD COLUMN upi_id TEXT DEFAULT ''"); } catch {}
try { db.exec("ALTER TABLE expenses ADD COLUMN receipt_data TEXT DEFAULT ''"); } catch {}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_users_friend_code ON users(friend_code)'); } catch {}

function deriveDeterministicFriendCode(userId) {
  let h = 2166136261;
  const s = String(userId || 'tripsync');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const code = (h >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `TS-${code}`;
}

db.normalizeFriendCode = function normalizeFriendCode(raw) {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (!clean) return '';
  if (clean.startsWith('TS-')) return clean;
  if (clean.startsWith('TS') && clean.length >= 6) return `TS-${clean.slice(2)}`;
  return `TS-${clean}`;
};

db.ensureGuestUser = function ensureGuestUser(userId, userName, userAvatar, userAge, userGender, friendCode, upiId) {
  if (!userId) return;
  const cleanName = (userName && String(userName).trim()) || 'Traveler';
  const safeEmail = `${String(userId).replace(/[^a-zA-Z0-9._-]/g, '_')}@guest.tripsync.app`;
  const avatarUrl =
    userAvatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanName)}`;
  const parsedAge = userAge !== undefined && userAge !== null && userAge !== '' ? parseInt(userAge, 10) : null;
  const cleanAge = Number.isFinite(parsedAge) && parsedAge > 0 ? parsedAge : null;
  const cleanGender = userGender ? String(userGender).trim() : '';
  const cleanCode = db.normalizeFriendCode(friendCode) || deriveDeterministicFriendCode(userId);
  const cleanUpi = upiId !== undefined && upiId !== null ? String(upiId).trim() : undefined;

  const existingUser = db.prepare('SELECT id, name, avatar, age, gender, friend_code, upi_id FROM users WHERE id = ?').get(userId);
  if (!existingUser) {
    db.prepare(
      'INSERT OR IGNORE INTO users (id, name, email, password_hash, avatar, age, gender, friend_code, upi_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(userId, cleanName, safeEmail, 'guest-no-auth', avatarUrl, cleanAge, cleanGender, cleanCode, cleanUpi || '');
  } else {
    const nextName = userName && String(userName).trim() ? cleanName : existingUser.name;
    const nextAvatar = userAvatar ? userAvatar : existingUser.avatar;
    const nextAge = cleanAge !== null ? cleanAge : existingUser.age;
    const nextGender = userGender !== undefined ? cleanGender : existingUser.gender;
    const nextCode = db.normalizeFriendCode(friendCode) || existingUser.friend_code || cleanCode;
    const nextUpi = cleanUpi !== undefined ? cleanUpi : (existingUser.upi_id || '');
    if (
      nextName !== existingUser.name ||
      nextAvatar !== existingUser.avatar ||
      nextAge !== existingUser.age ||
      nextGender !== existingUser.gender ||
      nextCode !== existingUser.friend_code ||
      nextUpi !== (existingUser.upi_id || '')
    ) {
      db.prepare('UPDATE users SET name = ?, avatar = ?, age = ?, gender = ?, friend_code = ?, upi_id = ? WHERE id = ?')
        .run(nextName, nextAvatar, nextAge, nextGender, nextCode, nextUpi, userId);
    }
  }
};

module.exports = db;

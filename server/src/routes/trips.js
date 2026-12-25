const express = require('express');
const db = require('../database/db');
const { optimizeStopOrder } = require('../services/meetingPointAlgorithm');

const router = express.Router();

// Generate unique 6-character alphanumeric trip code (A-Z, 0-9 only)
function generateTripCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function getTripMembers(tripId, io = null) {
  const rows = db.prepare(`
    SELECT tm.role, tm.joined_at, u.id, u.name, u.avatar, u.age, u.gender, u.upi_id, ls.lat, ls.lng, ls.speed, ls.battery_level, ls.is_online, ls.sharing_active, ls.last_updated, ls.route_json, ls.route_updated_at
    FROM trip_members tm
    JOIN users u ON tm.user_id = u.id
    LEFT JOIN location_sessions ls ON (ls.trip_id = tm.trip_id AND ls.user_id = u.id)
    WHERE tm.trip_id = ?
    ORDER BY CASE WHEN tm.role = 'admin' THEN 0 ELSE 1 END, tm.joined_at ASC, tm.rowid ASC
  `).all(tripId);

  return rows.map((m) => {
    let selectedRoute = null;
    if (m.route_json) {
      try {
        const parsed = JSON.parse(m.route_json);
        if (parsed && Array.isArray(parsed.coords) && parsed.coords.length >= 2) {
          selectedRoute = parsed;
        }
      } catch {}
    }
    const { route_json: _ignored, route_updated_at: _ignoredAt, ...rest } = m;
    const isLive = io ? Boolean(io.sockets.adapter.rooms.get(`user-${m.id}`)?.size > 0) : m.is_online;
    return { ...rest, is_online: isLive ? 1 : 0, selected_route: selectedRoute };
  });
}

function upsertMemberLocation(tripId, userId, lat, lng, batteryLevel) {
  const hasCoords =
    lat !== null && lat !== undefined && lng !== null && lng !== undefined &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  const cleanLat = hasCoords ? Number(lat) : null;
  const cleanLng = hasCoords ? Number(lng) : null;
  const hasBat = batteryLevel !== null && batteryLevel !== undefined && Number.isFinite(Number(batteryLevel));
  const cleanBat = hasBat ? Math.round(Number(batteryLevel)) : null;

  db.prepare(`
    INSERT INTO location_sessions (trip_id, user_id, lat, lng, speed, battery_level, is_online, sharing_active, last_updated)
    VALUES (?, ?, ?, ?, 0, ?, 1, 1, CURRENT_TIMESTAMP)
    ON CONFLICT(trip_id, user_id) DO UPDATE SET
      lat = COALESCE(excluded.lat, location_sessions.lat),
      lng = COALESCE(excluded.lng, location_sessions.lng),
      battery_level = COALESCE(excluded.battery_level, location_sessions.battery_level),
      is_online = 1,
      last_updated = CURRENT_TIMESTAMP
  `).run(tripId, userId, cleanLat, cleanLng, cleanBat);
}

function getUserActiveTrip(userId) {
  return db.prepare(`
    SELECT t.id, t.name, t.trip_code
    FROM trip_members tm
    JOIN trips t ON t.id = tm.trip_id
    WHERE tm.user_id = ?
    ORDER BY tm.joined_at DESC
    LIMIT 1
  `).get(userId);
}

function haversineDistanceKm(lat1, lng1, lat2, lng2) {
  const nums = [lat1, lng1, lat2, lng2].map(Number);
  if (!nums.every(Number.isFinite)) return 0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(nums[2] - nums[0]);
  const dLng = toRad(nums[3] - nums[1]);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(nums[0])) * Math.cos(toRad(nums[2])) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function leaveTripAndTransferAdmin(tripId, userId, userName, io) {
  const u = db.prepare('SELECT name FROM users WHERE id = ?').get(userId);
  const leaverName = (userName && String(userName).trim()) || u?.name || 'Member';
  const leavingMember = db
    .prepare('SELECT role FROM trip_members WHERE trip_id = ? AND user_id = ?')
    .get(tripId, userId);

  db.prepare('DELETE FROM trip_members WHERE trip_id = ? AND user_id = ?').run(tripId, userId);
  db.prepare('DELETE FROM location_sessions WHERE trip_id = ? AND user_id = ?').run(tripId, userId);

  const remaining = db
    .prepare('SELECT user_id, role FROM trip_members WHERE trip_id = ? ORDER BY joined_at ASC, rowid ASC')
    .all(tripId);

  let nextAdminUserId = null;
  if (remaining.length === 0) {
    db.prepare('DELETE FROM trips WHERE id = ?').run(tripId);
  } else {
    const hasAdmin = remaining.some((m) => m.role === 'admin');
    if (leavingMember?.role === 'admin' || !hasAdmin) {
      nextAdminUserId = remaining[0].user_id;
      db.prepare('UPDATE trip_members SET role = ? WHERE trip_id = ? AND user_id = ?').run(
        'admin',
        tripId,
        nextAdminUserId
      );
      db.prepare('UPDATE trips SET owner_id = ? WHERE id = ?').run(nextAdminUserId, tripId);
    }
  }

  if (io) {
    io.to(`trip-${tripId}`).emit('member-left', {
      userId,
      userName: leaverName,
      nextAdminUserId,
      timestamp: new Date()
    });
  }

  return { leaverName, nextAdminUserId };
}

function formatHistoryRow(row) {
  let members = [];
  let stops = [];
  let expenses = [];
  try { members = JSON.parse(row.members_json || '[]'); } catch {}
  try { stops = JSON.parse(row.stops_json || '[]'); } catch {}
  try { expenses = JSON.parse(row.expenses_json || '[]'); } catch {}
  return {
    id: row.id,
    user_id: row.user_id,
    trip_id: row.trip_id,
    trip_name: row.trip_name,
    trip_code: row.trip_code,
    trip_type: row.trip_type,
    start_location: row.start_location,
    start_lat: row.start_lat,
    start_lng: row.start_lng,
    destination: row.destination,
    dest_lat: row.dest_lat,
    dest_lng: row.dest_lng,
    date_time: row.date_time,
    description: row.description,
    user_role: row.user_role,
    distance_km: row.distance_km || 0,
    member_count: row.member_count || members.length || 1,
    members,
    stops,
    expenses,
    total_expense: row.total_expense || 0,
    messages_count: row.messages_count || 0,
    created_at: row.created_at,
    finished_at: row.finished_at
  };
}

// Create a new Trip
router.post('/create', (req, res) => {
  try {
    const {
      name,
      startLocation,
      startLat,
      startLng,
      destination,
      destLat,
      destLng,
      dateTime,
      description,
      tripType,
      maxMembers,
      userId,
      userName,
      userAvatar,
      userAge,
      userGender,
      userLat,
      userLng,
      batteryLevel
    } = req.body;
    if (!name || !destination || !userId) {
      return res.status(400).json({ error: 'Name, destination, and userId are required.' });
    }

    db.ensureGuestUser(userId, userName, userAvatar, userAge, userGender);

    const activeMembership = getUserActiveTrip(userId);
    if (activeMembership) {
      return res.status(409).json({
        error: `You are already in an active group trip ("${activeMembership.name}"). Finish or leave your current trip before creating a new one.`
      });
    }

    const tripId = 'trip-' + Date.now();
    const tripCode = generateTripCode();
    const sLat = startLat || 13.0827;
    const sLng = startLng || 80.2707;

    db.prepare(`
      INSERT INTO trips (id, name, start_location, start_lat, start_lng, destination, dest_lat, dest_lng, date_time, description, trip_type, max_members, trip_code, owner_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(tripId, name, startLocation || 'Chennai', sLat, sLng, destination, destLat || 11.9416, destLng || 79.8083, dateTime || new Date().toISOString(), description || '', tripType || 'road_trip', maxMembers || 10, tripCode, userId);

    // Add creator as Admin member + real location session (no fake coords/battery if unknown)
    db.prepare('INSERT INTO trip_members (trip_id, user_id, role) VALUES (?, ?, ?)').run(tripId, userId, 'admin');
    upsertMemberLocation(tripId, userId, userLat, userLng, batteryLevel);

    const createdTrip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    const members = getTripMembers(tripId, req.app.get('io'));
    res.json({
      success: true,
      trip: createdTrip,
      members
    });
  } catch (err) {
    console.error('Create trip error:', err);
    res.status(500).json({ error: 'Failed to create trip.' });
  }
});

// Join Trip by Trip Code
router.post('/join', (req, res) => {
  try {
    const { tripCode, userId, userName, userAvatar, userAge, userGender, lat, lng, batteryLevel, fallbackTrip } = req.body;
    if (!tripCode || !userId) {
      return res.status(400).json({ error: 'Trip code and userId are required.' });
    }

    const cleanCode = tripCode.trim().toUpperCase();
    db.ensureGuestUser(userId, userName, userAvatar, userAge, userGender);

    const activeMembership = getUserActiveTrip(userId);
    if (activeMembership && activeMembership.trip_code !== cleanCode) {
      return res.status(409).json({
        error: `You are already in an active group trip ("${activeMembership.name}"). Finish or leave your current trip before joining another one.`
      });
    }

    let trip = db.prepare('SELECT * FROM trips WHERE trip_code = ?').get(cleanCode);
    if (!trip && fallbackTrip && fallbackTrip.name && fallbackTrip.destination) {
      const tripId = 'trip-' + Date.now();
      db.prepare(`
        INSERT INTO trips (id, name, start_location, start_lat, start_lng, destination, dest_lat, dest_lng, date_time, description, trip_type, max_members, trip_code, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        tripId,
        fallbackTrip.name,
        fallbackTrip.startLocation || 'Start',
        fallbackTrip.startLat || 13.0827,
        fallbackTrip.startLng || 80.2707,
        fallbackTrip.destination,
        fallbackTrip.destLat || 11.9416,
        fallbackTrip.destLng || 79.8083,
        new Date().toISOString(),
        '',
        'road_trip',
        10,
        cleanCode,
        userId
      );
      trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    }

    if (!trip) {
      return res.status(404).json({ error: 'Invalid trip code. Please check and try again.' });
    }

    // Check existing member
    const existing = db.prepare('SELECT * FROM trip_members WHERE trip_id = ? AND user_id = ?').get(trip.id, userId);
    if (!existing) {
      db.prepare('INSERT INTO trip_members (trip_id, user_id, role) VALUES (?, ?, ?)').run(trip.id, userId, 'member');
    }

    upsertMemberLocation(trip.id, userId, lat, lng, batteryLevel);

    const io = req.app.get('io');
    const members = getTripMembers(trip.id, io);
    if (io && !existing) {
      io.to(`trip-${trip.id}`).emit('member-joined', {
        userId,
        userName: userName || 'Traveler',
        timestamp: new Date()
      });
    }

    res.json({ success: true, trip, members });
  } catch (err) {
    console.error('Join trip error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Ensure a local/cached trip exists on Render SQLite and merge members by trip_code
router.post('/sync', (req, res) => {
  try {
    const {
      trip: clientTrip,
      userId,
      userName,
      userAvatar,
      userAge,
      userGender,
      lat,
      lng,
      batteryLevel,
      cachedMembers
    } = req.body;
    if (!clientTrip?.trip_code || !clientTrip?.name || !clientTrip?.destination || !userId) {
      return res.status(400).json({ error: 'Trip data and userId are required.' });
    }

    const cleanCode = String(clientTrip.trip_code).trim().toUpperCase();
    db.ensureGuestUser(userId, userName, userAvatar, userAge, userGender);

    const activeMembership = getUserActiveTrip(userId);
    if (activeMembership && activeMembership.id !== clientTrip.id && activeMembership.trip_code !== cleanCode) {
      return res.status(409).json({
        error: `You are already in an active group trip ("${activeMembership.name}").`
      });
    }

    let trip = db.prepare('SELECT * FROM trips WHERE id = ? OR trip_code = ?').get(clientTrip.id || '', cleanCode);
    const wasRecreated = !trip;
    if (!trip) {
      const tripId = clientTrip.id || 'trip-' + Date.now();
      const canonicalOwnerId = clientTrip.owner_id || userId;
      if (canonicalOwnerId !== userId) {
        const cachedAdmin = Array.isArray(cachedMembers)
          ? cachedMembers.find((m) => m.id === canonicalOwnerId)
          : null;
        db.ensureGuestUser(
          canonicalOwnerId,
          cachedAdmin?.name || 'Admin',
          cachedAdmin?.avatar,
          cachedAdmin?.age,
          cachedAdmin?.gender
        );
      }
      db.prepare(`
        INSERT INTO trips (id, name, start_location, start_lat, start_lng, destination, dest_lat, dest_lng, date_time, description, trip_type, max_members, trip_code, owner_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        tripId,
        clientTrip.name,
        clientTrip.start_location || 'Start',
        clientTrip.start_lat || 13.0827,
        clientTrip.start_lng || 80.2707,
        clientTrip.destination,
        clientTrip.dest_lat || 11.9416,
        clientTrip.dest_lng || 79.8083,
        clientTrip.date_time || new Date().toISOString(),
        clientTrip.description || '',
        clientTrip.trip_type || 'road_trip',
        clientTrip.max_members || 10,
        cleanCode,
        canonicalOwnerId
      );
      trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    }

    if (wasRecreated && Array.isArray(cachedMembers)) {
      for (const cm of cachedMembers) {
        if (!cm?.id || cm.id === userId) continue;
        db.ensureGuestUser(cm.id, cm.name, cm.avatar, cm.age, cm.gender);
        const roleToKeep = cm.role === 'admin' || cm.id === trip.owner_id ? 'admin' : 'member';
        db.prepare('INSERT OR IGNORE INTO trip_members (trip_id, user_id, role) VALUES (?, ?, ?)').run(
          trip.id,
          cm.id,
          roleToKeep
        );
      }
    }

    const desiredRole = clientTrip.owner_id === userId || trip.owner_id === userId ? 'admin' : 'member';
    const existing = db.prepare('SELECT * FROM trip_members WHERE trip_id = ? AND user_id = ?').get(trip.id, userId);
    if (!existing) {
      db.prepare('INSERT INTO trip_members (trip_id, user_id, role) VALUES (?, ?, ?)').run(trip.id, userId, desiredRole);
    } else if (desiredRole === 'admin' && existing.role !== 'admin') {
      db.prepare('UPDATE trip_members SET role = ? WHERE trip_id = ? AND user_id = ?').run('admin', trip.id, userId);
    }

    upsertMemberLocation(trip.id, userId, lat, lng, batteryLevel);

    const io = req.app.get('io');
    const members = getTripMembers(trip.id, io);
    if (io && !existing) {
      io.to(`trip-${trip.id}`).emit('member-joined', {
        userId,
        userName: userName || 'Traveler',
        timestamp: new Date()
      });
    }

    res.json({ success: true, trip, members });
  } catch (err) {
    console.error('Sync trip error:', err);
    res.status(500).json({ error: err.message });
  }
});

// List all trips a user belongs to
router.get('/user/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    const trips = db.prepare(`
      SELECT t.*, tm.role,
        (SELECT COUNT(*) FROM trip_members WHERE trip_id = t.id) as member_count
      FROM trips t
      JOIN trip_members tm ON tm.trip_id = t.id
      WHERE tm.user_id = ?
      ORDER BY t.created_at DESC
    `).all(userId);

    res.json({ trips });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// List finished trip history for a user
router.get('/history/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    const rows = db.prepare(`
      SELECT *
      FROM trip_history
      WHERE user_id = ?
      ORDER BY finished_at DESC, rowid DESC
    `).all(userId);

    res.json({ history: rows.map(formatHistoryRow) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Trip Details & Members & Stops
router.get('/:tripId', (req, res) => {
  try {
    const { tripId } = req.params;
    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const members = getTripMembers(tripId, req.app.get('io'));

    const stops = db.prepare('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    const messages = db.prepare('SELECT * FROM messages WHERE trip_id = ? ORDER BY created_at ASC LIMIT 100').all(tripId);
    const polls = db.prepare('SELECT * FROM polls WHERE trip_id = ? ORDER BY created_at DESC').all(tripId);
    const pollCountsStmt = db.prepare('SELECT option_index, COUNT(*) as count FROM poll_responses WHERE poll_id = ? GROUP BY option_index');
    const expenses = db.prepare('SELECT * FROM expenses WHERE trip_id = ? ORDER BY created_at DESC').all(tripId);
    const itinerary = db
      .prepare('SELECT * FROM trip_itinerary_items WHERE trip_id = ? ORDER BY day_number ASC, time_slot ASC, created_at ASC')
      .all(tripId);
    const packing = db
      .prepare('SELECT * FROM trip_packing_items WHERE trip_id = ? ORDER BY is_checked ASC, created_at DESC')
      .all(tripId);

    res.json({
      trip,
      members,
      stops,
      itinerary,
      packing,
      messages: messages.map(m => ({
        ...m,
        attachment_data: m.attachment_data ? JSON.parse(m.attachment_data) : null,
        reply_to: m.reply_to_json ? JSON.parse(m.reply_to_json) : null
      })),
      polls: polls.map(p => ({
        ...p,
        options: JSON.parse(p.options || '[]'),
        responses: pollCountsStmt.all(p.id)
      })),
      expenses
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Trip Stop
router.post('/:tripId/stops', (req, res) => {
  try {
    const { tripId } = req.params;
    const { name, category, lat, lng, address, scheduledTime, notes } = req.body;

    const maxOrderRes = db.prepare('SELECT MAX(stop_order) as maxOrder FROM trip_stops WHERE trip_id = ?').get(tripId);
    const nextOrder = (maxOrderRes.maxOrder || 0) + 1;
    const stopId = 'stop-' + Date.now();

    db.prepare(`
      INSERT INTO trip_stops (id, trip_id, stop_order, name, category, lat, lng, address, scheduled_time, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(stopId, tripId, nextOrder, name, category || 'attraction', lat, lng, address || '', scheduledTime || '', notes || '');

    const stops = db.prepare('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    res.json({ success: true, stops });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Finish a Trip for this member: save full trip snapshot to Trip History, then leave trip
router.post('/:tripId/finish', (req, res) => {
  try {
    const { tripId } = req.params;
    const { userId, userName } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required.' });

    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const io = req.app.get('io');
    const members = getTripMembers(tripId, io);
    const membership = db
      .prepare('SELECT role FROM trip_members WHERE trip_id = ? AND user_id = ?')
      .get(tripId, userId);
    const userRole = membership?.role || (trip.owner_id === userId ? 'admin' : 'member');

    const stops = db.prepare('SELECT id, stop_order, name, category, address, scheduled_time, notes FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    const expenses = db.prepare('SELECT id, payer_id, payer_name, amount, category, description, created_at FROM expenses WHERE trip_id = ? ORDER BY created_at DESC').all(tripId);
    const totalExpense = Math.round(expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0) * 100) / 100;
    const messagesCount = 0;
    const distanceKm = haversineDistanceKm(trip.start_lat, trip.start_lng, trip.dest_lat, trip.dest_lng);

    const memberSnapshots = members.map((m) => ({
      id: m.id,
      name: m.name,
      avatar: m.avatar,
      role: m.role
    }));

    const historyId = `hist-${tripId}-${userId}-${Date.now()}`;
    const finishedAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO trip_history (
        id, user_id, trip_id, trip_name, trip_code, trip_type,
        start_location, start_lat, start_lng, destination, dest_lat, dest_lng,
        date_time, description, user_role, distance_km, member_count,
        members_json, stops_json, expenses_json, total_expense, messages_count,
        created_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      historyId,
      userId,
      trip.id,
      trip.name,
      trip.trip_code,
      trip.trip_type || 'road_trip',
      trip.start_location || 'Start',
      trip.start_lat ?? null,
      trip.start_lng ?? null,
      trip.destination,
      trip.dest_lat ?? null,
      trip.dest_lng ?? null,
      trip.date_time || trip.created_at || finishedAt,
      trip.description || '',
      userRole,
      distanceKm,
      Math.max(1, memberSnapshots.length),
      JSON.stringify(memberSnapshots),
      JSON.stringify(stops),
      JSON.stringify(expenses),
      totalExpense,
      messagesCount,
      trip.created_at || trip.date_time || finishedAt,
      finishedAt
    );

    const inserted = db.prepare('SELECT * FROM trip_history WHERE id = ?').get(historyId);
    const { nextAdminUserId } = leaveTripAndTransferAdmin(tripId, userId, userName, io);

    res.json({
      success: true,
      historyEntry: formatHistoryRow(inserted),
      nextAdminUserId
    });
  } catch (err) {
    console.error('Finish trip error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Leave a Trip (promotes earliest joined member to admin if admin leaves)
router.post('/:tripId/leave', (req, res) => {
  try {
    const { tripId } = req.params;
    const { userId, userName } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required.' });

    const { nextAdminUserId } = leaveTripAndTransferAdmin(tripId, userId, userName, req.app.get('io'));
    res.json({ success: true, nextAdminUserId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a saved Trip History entry for a user (must be registered BEFORE DELETE /:tripId)
router.delete('/history/:userId/:historyId', (req, res) => {
  try {
    const { userId, historyId } = req.params;
    db.prepare('DELETE FROM trip_history WHERE id = ? AND user_id = ?').run(historyId, userId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a Trip (Admin only when userId provided)
router.delete('/:tripId', (req, res) => {
  try {
    const { tripId } = req.params;
    const userId = req.query.userId || req.body?.userId;
    if (userId) {
      const trip = db.prepare('SELECT owner_id FROM trips WHERE id = ?').get(tripId);
      if (!trip) return res.status(404).json({ error: 'Trip not found.' });
      const member = db
        .prepare('SELECT role FROM trip_members WHERE trip_id = ? AND user_id = ?')
        .get(tripId, userId);
      const isAdmin = member ? member.role === 'admin' : trip.owner_id === userId;
      if (!isAdmin) {
        return res.status(403).json({ error: 'Only the group admin can delete this group.' });
      }
    }
    db.prepare('DELETE FROM trips WHERE id = ?').run(tripId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete Trip Stop
router.delete('/:tripId/stops/:stopId', (req, res) => {
  try {
    const { tripId, stopId } = req.params;
    db.prepare('DELETE FROM trip_stops WHERE id = ? AND trip_id = ?').run(stopId, tripId);
    const remaining = db.prepare('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    const updateStmt = db.prepare('UPDATE trip_stops SET stop_order = ? WHERE id = ?');
    remaining.forEach((s, idx) => updateStmt.run(idx + 1, s.id));
    const stops = db.prepare('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    res.json({ success: true, stops });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create Poll inside Trip
router.post('/:tripId/polls', (req, res) => {
  try {
    const { tripId } = req.params;
    const { creatorId, creatorName, question, options } = req.body;
    if (!question || !Array.isArray(options) || options.length < 2) {
      return res.status(400).json({ error: 'Question and at least 2 options are required.' });
    }

    const pollId = 'poll-' + Date.now();
    db.prepare(`
      INSERT INTO polls (id, trip_id, creator_id, creator_name, question, options, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run(pollId, tripId, creatorId || 'usr-unknown', creatorName || 'Member', question, JSON.stringify(options));

    const poll = {
      id: pollId,
      trip_id: tripId,
      creator_id: creatorId || 'usr-unknown',
      creator_name: creatorName || 'Member',
      question,
      options,
      is_active: 1,
      responses: []
    };

    const io = req.app.get('io');
    if (io) {
      io.to(`trip-${tripId}`).emit('poll-created', poll);
    }

    res.json({ success: true, poll });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Optimize Stop Order (TSP)
router.post('/:tripId/optimize-stops', (req, res) => {
  try {
    const { tripId } = req.params;
    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const currentStops = db.prepare('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    const startLoc = { lat: trip.start_lat || 13.0827, lng: trip.start_lng || 80.2707 };

    const optimized = optimizeStopOrder(startLoc, currentStops);

    // Update stop_order in DB
    const updateStmt = db.prepare('UPDATE trip_stops SET stop_order = ? WHERE id = ?');
    optimized.forEach(stop => {
      updateStmt.run(stop.stop_order, stop.id);
    });

    res.json({ success: true, stops: optimized });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Helper to fetch & broadcast multi-day planner + shared packing checklist
function getPlannerPayload(tripId) {
  const itinerary = db
    .prepare('SELECT * FROM trip_itinerary_items WHERE trip_id = ? ORDER BY day_number ASC, time_slot ASC, created_at ASC')
    .all(tripId);
  const packing = db
    .prepare('SELECT * FROM trip_packing_items WHERE trip_id = ? ORDER BY is_checked ASC, created_at DESC')
    .all(tripId);
  return { itinerary, packing };
}

function broadcastPlanner(req, tripId) {
  const payload = getPlannerPayload(tripId);
  const io = req.app.get('io');
  if (io) {
    io.to(`trip-${tripId}`).emit('planner-updated', { tripId, ...payload });
  }
  return payload;
}

// Get Itinerary & Shared Packing Checklist
router.get('/:tripId/planner', (req, res) => {
  try {
    const payload = getPlannerPayload(req.params.tripId);
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Multi-Day Itinerary Item
router.post('/:tripId/itinerary', (req, res) => {
  try {
    const { tripId } = req.params;
    const { dayNumber = 1, timeSlot = '', title, notes = '', locationName = '', lat = null, lng = null, createdBy = '' } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'Title is required.' });
    }
    const id = 'itin-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    db.prepare(
      `
      INSERT INTO trip_itinerary_items (id, trip_id, day_number, time_slot, title, notes, location_name, lat, lng, is_done, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `
    ).run(
      id,
      tripId,
      Math.max(1, parseInt(dayNumber, 10) || 1),
      String(timeSlot || '').trim(),
      String(title).trim(),
      String(notes || '').trim(),
      String(locationName || '').trim(),
      lat != null && Number.isFinite(Number(lat)) ? Number(lat) : null,
      lng != null && Number.isFinite(Number(lng)) ? Number(lng) : null,
      String(createdBy || '').trim()
    );
    const payload = broadcastPlanner(req, tripId);
    res.json({ success: true, id, ...payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:tripId/itinerary/:itemId/toggle', (req, res) => {
  try {
    const { tripId, itemId } = req.params;
    const existing = db.prepare('SELECT is_done FROM trip_itinerary_items WHERE id = ? AND trip_id = ?').get(itemId, tripId);
    if (!existing) return res.status(404).json({ error: 'Item not found.' });
    db.prepare('UPDATE trip_itinerary_items SET is_done = ? WHERE id = ? AND trip_id = ?').run(existing.is_done ? 0 : 1, itemId, tripId);
    const payload = broadcastPlanner(req, tripId);
    res.json({ success: true, ...payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:tripId/itinerary/:itemId', (req, res) => {
  try {
    const { tripId, itemId } = req.params;
    db.prepare('DELETE FROM trip_itinerary_items WHERE id = ? AND trip_id = ?').run(itemId, tripId);
    const payload = broadcastPlanner(req, tripId);
    res.json({ success: true, ...payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add Shared Packing Item
router.post('/:tripId/packing', (req, res) => {
  try {
    const { tripId } = req.params;
    const { itemName, category = 'Essentials', assignedTo = '', createdBy = '' } = req.body || {};
    if (!itemName || !String(itemName).trim()) {
      return res.status(400).json({ error: 'Item name is required.' });
    }
    const id = 'pack-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    db.prepare(
      `
      INSERT INTO trip_packing_items (id, trip_id, item_name, category, assigned_to, is_checked, created_by)
      VALUES (?, ?, ?, ?, ?, 0, ?)
      `
    ).run(id, tripId, String(itemName).trim(), String(category || 'Essentials').trim(), String(assignedTo || '').trim(), String(createdBy || '').trim());
    const payload = broadcastPlanner(req, tripId);
    res.json({ success: true, id, ...payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:tripId/packing/:itemId/toggle', (req, res) => {
  try {
    const { tripId, itemId } = req.params;
    const existing = db.prepare('SELECT is_checked FROM trip_packing_items WHERE id = ? AND trip_id = ?').get(itemId, tripId);
    if (!existing) return res.status(404).json({ error: 'Item not found.' });
    db.prepare('UPDATE trip_packing_items SET is_checked = ? WHERE id = ? AND trip_id = ?').run(existing.is_checked ? 0 : 1, itemId, tripId);
    const payload = broadcastPlanner(req, tripId);
    res.json({ success: true, ...payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:tripId/packing/:itemId', (req, res) => {
  try {
    const { tripId, itemId } = req.params;
    db.prepare('DELETE FROM trip_packing_items WHERE id = ? AND trip_id = ?').run(itemId, tripId);
    const payload = broadcastPlanner(req, tripId);
    res.json({ success: true, ...payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

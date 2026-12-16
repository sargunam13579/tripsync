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
    SELECT tm.role, u.id, u.name, u.avatar, u.age, u.gender, ls.lat, ls.lng, ls.speed, ls.battery_level, ls.is_online, ls.sharing_active, ls.last_updated
    FROM trip_members tm
    JOIN users u ON tm.user_id = u.id
    LEFT JOIN location_sessions ls ON (ls.trip_id = tm.trip_id AND ls.user_id = u.id)
    WHERE tm.trip_id = ?
    ORDER BY CASE WHEN tm.role = 'admin' THEN 0 ELSE 1 END, tm.joined_at ASC, tm.rowid ASC
  `).all(tripId);

  if (!io) return rows;
  return rows.map((m) => {
    const liveRoom = io.sockets.adapter.rooms.get(`user-${m.id}`);
    const isLive = Boolean(liveRoom && liveRoom.size > 0);
    return { ...m, is_online: isLive ? 1 : 0 };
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

    res.json({
      trip,
      members,
      stops,
      messages: messages.map(m => ({
        ...m,
        attachment_data: m.attachment_data ? JSON.parse(m.attachment_data) : null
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

// Leave a Trip (promotes earliest joined member to admin if admin leaves)
router.post('/:tripId/leave', (req, res) => {
  try {
    const { tripId } = req.params;
    const { userId, userName } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required.' });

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

    const io = req.app.get('io');
    if (io) {
      io.to(`trip-${tripId}`).emit('member-left', {
        userId,
        userName: leaverName,
        nextAdminUserId,
        timestamp: new Date()
      });
    }

    res.json({ success: true, nextAdminUserId });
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

module.exports = router;

const express = require('express');
const db = require('../database/db');
const { getDistanceKm } = require('../services/meetingPointAlgorithm');
const { getAllAcceptedFriendIds } = require('../services/friendsService');

const router = express.Router();

function dispatchMissedCheckInAlert(io, row) {
  if (!row || !io) return;
  const lat = row.lat != null ? Number(row.lat) : null;
  const lng = row.lng != null ? Number(row.lng) : null;
  const sosId = 'chk-sos-' + Date.now();

  try {
    db.prepare(
      `
      INSERT INTO sos_events (id, trip_id, user_id, user_name, lat, lng, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
      `
    ).run(
      sosId,
      row.trip_id || 'safe-checkin',
      row.user_id,
      row.user_name || 'Rider',
      lat != null ? lat : 13.0827,
      lng != null ? lng : 80.2707
    );
  } catch {}

  const payload = {
    checkinId: row.id,
    sosId,
    userId: row.user_id,
    userName: row.user_name || 'Rider',
    destinationName: row.destination_name || '',
    lat,
    lng,
    speed: row.speed != null ? Number(row.speed) : 0,
    batteryLevel: row.battery_level != null ? Number(row.battery_level) : 100,
    missedAt: new Date().toISOString()
  };

  // Notify ALL accepted friends immediately
  try {
    const friendIds = getAllAcceptedFriendIds(row.user_id);
    for (const fid of friendIds) {
      io.to(`user-${fid}`).emit('safe-checkin-alert', payload);
    }
  } catch {}

  // Notify active group trip members too
  if (row.trip_id) {
    io.to(`trip-${row.trip_id}`).emit('safe-checkin-alert', payload);
    io.to(`trip-${row.trip_id}`).emit('sos-alert-received', {
      sosId,
      userId: row.user_id,
      userName: `${row.user_name || 'Rider'} (Missed Check-In!)`,
      lat,
      lng,
      timestamp: new Date()
    });
  }

  // Also notify rider's own device session that auto-alert fired
  io.to(`user-${row.user_id}`).emit('safe-checkin-alert-sent', payload);
}

// Dead-man's-switch sweep: fires server-side alert if rider neither checks in nor cancels by due_at
function startSafeCheckInMonitor(io) {
  setInterval(() => {
    try {
      const nowIso = new Date().toISOString();
      const overdueRows = db
        .prepare("SELECT * FROM safe_checkins WHERE status = 'active' AND due_at <= ?")
        .all(nowIso);

      for (const row of overdueRows) {
        db.prepare(
          "UPDATE safe_checkins SET status = 'alerted', alerted_at = ?, last_updated = ? WHERE id = ?"
        ).run(nowIso, nowIso, row.id);
        dispatchMissedCheckInAlert(io, row);
      }
    } catch {}
  }, 10000);
}

function updateSafeCheckInLocationForUser(data) {
  const { userId, lat, lng, speed, batteryLevel } = data || {};
  if (!userId) return;
  const hasCoords =
    lat != null &&
    lng != null &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng)) &&
    !(Number(lat) === 0 && Number(lng) === 0);

  try {
    db.prepare(
      `
      UPDATE safe_checkins SET
        lat = COALESCE(?, lat),
        lng = COALESCE(?, lng),
        speed = ?,
        battery_level = ?,
        last_updated = ?
      WHERE user_id = ? AND status = 'active'
      `
    ).run(
      hasCoords ? Number(lat) : null,
      hasCoords ? Number(lng) : null,
      Number.isFinite(Number(speed)) ? Number(speed) : 0,
      Number.isFinite(Number(batteryLevel)) ? Number(batteryLevel) : 100,
      new Date().toISOString(),
      userId
    );
  } catch {}
}

// Trigger Emergency SOS
router.post('/trigger', (req, res) => {
  try {
    const { tripId, userId, userName, lat, lng } = req.body;
    const sosId = 'sos-' + Date.now();

    db.prepare(`
      INSERT INTO sos_events (id, trip_id, user_id, user_name, lat, lng, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
    `).run(sosId, tripId || 'global', userId || 'anonymous', userName || 'Group Member', lat || 13.0827, lng || 80.2707);

    // Notify accepted friends as well when explicit SOS triggers
    const io = req.app.get('io');
    if (io && userId) {
      const friendIds = getAllAcceptedFriendIds(userId);
      for (const fid of friendIds) {
        io.to(`user-${fid}`).emit('safe-checkin-alert', {
          sosId,
          userId,
          userName: userName || 'Friend',
          destinationName: 'Emergency SOS Pressed',
          lat: lat || null,
          lng: lng || null,
          missedAt: new Date().toISOString()
        });
      }
    }

    const places = db.prepare("SELECT * FROM places WHERE category = 'essential'").all();
    const userLat = lat || 13.0827;
    const userLng = lng || 80.2707;

    const nearbyHospitals = places.map(p => ({
      ...p,
      distanceKm: Math.round(getDistanceKm(userLat, userLng, p.lat, p.lng) * 10) / 10
    })).sort((a, b) => a.distanceKm - b.distanceKm);

    res.json({
      success: true,
      sosId,
      message: 'Emergency SOS alert broadcasted!',
      nearestFacilities: nearbyHospitals.slice(0, 3)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Start Safe-Ride Night Check-In Timer
router.post('/checkin/start', (req, res) => {
  try {
    const {
      userId,
      userName,
      tripId,
      mode,
      durationMinutes,
      graceSeconds = 60,
      destinationName,
      lat,
      lng,
      batteryLevel
    } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required.' });

    db.ensureGuestUser(userId, userName);
    db.prepare("UPDATE safe_checkins SET status = 'cancelled', last_updated = ? WHERE user_id = ? AND status = 'active'")
      .run(new Date().toISOString(), userId);

    const id = 'chk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    const mins = Math.max(1, Math.min(480, Number(durationMinutes) || 15));
    const graceMs = Math.max(15000, Math.min(180000, Number(graceSeconds || 60) * 1000));
    const now = Date.now();
    // Server deadline includes client grace window so server never alerts prematurely before "I'm Safe" prompt finishes
    const dueAt = new Date(now + mins * 60000 + graceMs).toISOString();
    const nowIso = new Date(now).toISOString();

    db.prepare(
      `
      INSERT INTO safe_checkins (
        id, user_id, user_name, trip_id, mode, duration_mins, destination_name,
        lat, lng, speed, battery_level, status, due_at, created_at, last_updated
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?, ?, ?)
      `
    ).run(
      id,
      userId,
      String(userName || 'Rider').trim(),
      tripId || '',
      mode || 'timer',
      mins,
      String(destinationName || '').trim(),
      lat != null && Number.isFinite(Number(lat)) ? Number(lat) : null,
      lng != null && Number.isFinite(Number(lng)) ? Number(lng) : null,
      Number.isFinite(Number(batteryLevel)) ? Number(batteryLevel) : 100,
      dueAt,
      nowIso,
      nowIso
    );

    res.json({
      checkin: {
        id,
        durationMinutes: mins,
        dueAt,
        checkInAt: new Date(now + mins * 60000).toISOString(),
        status: 'active'
      }
    });
  } catch (err) {
    console.error('Start safe check-in error:', err);
    res.status(500).json({ error: 'Failed to start Safe-Ride timer.' });
  }
});

// Check in "I'm Safe" (extends timer by durationMinutes or stops cleanly)
router.post('/checkin/safe', (req, res) => {
  try {
    const { userId, checkinId, extendMinutes, graceSeconds = 60, lat, lng } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required.' });

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    if (extendMinutes && Number(extendMinutes) > 0) {
      const mins = Math.max(1, Math.min(480, Number(extendMinutes)));
      const graceMs = Math.max(15000, Math.min(180000, Number(graceSeconds || 60) * 1000));
      const nextDueAt = new Date(now + mins * 60000 + graceMs).toISOString();
      if (checkinId) {
        db.prepare(
          "UPDATE safe_checkins SET duration_mins = ?, due_at = ?, lat = COALESCE(?, lat), lng = COALESCE(?, lng), status = 'active', last_updated = ? WHERE id = ? AND user_id = ?"
        ).run(
          mins,
          nextDueAt,
          lat != null ? Number(lat) : null,
          lng != null ? Number(lng) : null,
          nowIso,
          checkinId,
          userId
        );
      } else {
        db.prepare(
          "UPDATE safe_checkins SET duration_mins = ?, due_at = ?, status = 'active', last_updated = ? WHERE user_id = ? AND status = 'active'"
        ).run(mins, nextDueAt, nowIso, userId);
      }
      return res.json({
        status: 'extended',
        dueAt: nextDueAt,
        checkInAt: new Date(now + mins * 60000).toISOString()
      });
    }

    if (checkinId) {
      db.prepare("UPDATE safe_checkins SET status = 'safe', last_updated = ? WHERE id = ? AND user_id = ?")
        .run(nowIso, checkinId, userId);
    } else {
      db.prepare("UPDATE safe_checkins SET status = 'safe', last_updated = ? WHERE user_id = ? AND status = 'active'")
        .run(nowIso, userId);
    }
    res.json({ status: 'safe' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update check-in status.' });
  }
});

// Immediately fire missed-check-in alert (when client grace countdown reaches 0)
router.post('/checkin/escalate', (req, res) => {
  try {
    const { userId, checkinId, lat, lng } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required.' });
    const nowIso = new Date().toISOString();
    const row = checkinId
      ? db.prepare('SELECT * FROM safe_checkins WHERE id = ? AND user_id = ?').get(checkinId, userId)
      : db.prepare("SELECT * FROM safe_checkins WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(userId);

    if (!row) {
      return res.json({ escalated: false });
    }
    if (row.status === 'alerted') {
      return res.json({ escalated: true, alreadySent: true });
    }

    const updatedRow = {
      ...row,
      lat: lat != null && Number.isFinite(Number(lat)) ? Number(lat) : row.lat,
      lng: lng != null && Number.isFinite(Number(lng)) ? Number(lng) : row.lng
    };

    db.prepare(
      "UPDATE safe_checkins SET status = 'alerted', lat = ?, lng = ?, alerted_at = ?, last_updated = ? WHERE id = ?"
    ).run(updatedRow.lat, updatedRow.lng, nowIso, nowIso, row.id);

    const io = req.app.get('io');
    dispatchMissedCheckInAlert(io, updatedRow);
    res.json({ escalated: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Manage Emergency Contacts
router.get('/contacts/:userId', (req, res) => {
  try {
    const contacts = db.prepare('SELECT * FROM emergency_contacts WHERE user_id = ?').all(req.params.userId);
    res.json({ contacts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/contacts', (req, res) => {
  try {
    const { userId, userName, name, phone, relationship } = req.body;
    const id = 'emc-' + Date.now();

    db.ensureGuestUser(userId, userName);

    db.prepare('INSERT INTO emergency_contacts (id, user_id, name, phone, relationship) VALUES (?, ?, ?, ?, ?)')
      .run(id, userId, name, phone, relationship || 'Family');

    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.startSafeCheckInMonitor = startSafeCheckInMonitor;
module.exports.updateSafeCheckInLocationForUser = updateSafeCheckInLocationForUser;

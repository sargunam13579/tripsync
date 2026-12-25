const express = require('express');
const db = require('../database/db');
const {
  sampleRouteCoords,
  generateShareToken,
  formatSharePayload
} = require('../services/liveShareService');

const router = express.Router();

// Start / generate temporary Live Browser Tracking Link
router.post('/start', (req, res) => {
  try {
    const {
      userId,
      userName,
      userAvatar,
      lat,
      lng,
      speed,
      batteryLevel,
      heading,
      destinationName,
      destLat,
      destLng,
      etaMins,
      distanceKm,
      routeCoords,
      durationMinutes
    } = req.body || {};

    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    const io = req.app.get('io');
    const oldRows = db
      .prepare('SELECT token, user_name FROM live_share_links WHERE user_id = ? AND is_active = 1')
      .all(userId);
    if (oldRows.length > 0) {
      db.prepare('UPDATE live_share_links SET is_active = 0 WHERE user_id = ? AND is_active = 1').run(userId);
      if (io) {
        oldRows.forEach((r) => {
          io.to(`track-${r.token}`).emit('live-track-ended', {
            token: r.token,
            userName: r.user_name,
            reason: 'replaced'
          });
        });
      }
    }

    let token = generateShareToken();
    for (let i = 0; i < 5; i++) {
      const dup = db.prepare('SELECT token FROM live_share_links WHERE token = ?').get(token);
      if (!dup) break;
      token = generateShareToken();
    }

    const mins = Math.max(15, Math.min(720, Number(durationMinutes) || 240));
    const expiresAt = new Date(Date.now() + mins * 60000).toISOString();
    const sampledRoute = sampleRouteCoords(routeCoords, 120);
    const routeJson = sampledRoute ? JSON.stringify(sampledRoute) : null;
    const nowIso = new Date().toISOString();

    db.prepare(
      `
      INSERT INTO live_share_links (
        token, user_id, user_name, user_avatar, lat, lng, speed, battery_level, heading,
        destination_name, dest_lat, dest_lng, eta_mins, distance_km, route_json,
        is_active, expires_at, created_at, last_updated
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `
    ).run(
      token,
      userId,
      String(userName || 'Traveler').trim(),
      userAvatar || '',
      lat != null && Number.isFinite(Number(lat)) ? Number(lat) : null,
      lng != null && Number.isFinite(Number(lng)) ? Number(lng) : null,
      Number.isFinite(Number(speed)) ? Number(speed) : 0,
      Number.isFinite(Number(batteryLevel)) ? Number(batteryLevel) : 100,
      heading != null && Number.isFinite(Number(heading)) ? Number(heading) : null,
      String(destinationName || '').trim(),
      destLat != null && Number.isFinite(Number(destLat)) ? Number(destLat) : null,
      destLng != null && Number.isFinite(Number(destLng)) ? Number(destLng) : null,
      etaMins != null && Number.isFinite(Number(etaMins)) ? Number(etaMins) : null,
      distanceKm != null && Number.isFinite(Number(distanceKm)) ? Number(distanceKm) : null,
      routeJson,
      expiresAt,
      nowIso,
      nowIso
    );

    res.json({
      token,
      path: `/track/${token}`,
      expiresAt
    });
  } catch (err) {
    console.error('Start live share error:', err);
    res.status(500).json({ error: 'Failed to create live tracking link.' });
  }
});

// Stop & auto-expire live tracking link immediately
router.post('/stop', (req, res) => {
  try {
    const { userId, token } = req.body || {};
    if (!userId && !token) {
      return res.status(400).json({ error: 'userId or token required.' });
    }

    const rows = token
      ? db.prepare('SELECT token, user_name FROM live_share_links WHERE token = ? AND is_active = 1').all(token)
      : db.prepare('SELECT token, user_name FROM live_share_links WHERE user_id = ? AND is_active = 1').all(userId);

    if (token) {
      db.prepare('UPDATE live_share_links SET is_active = 0, last_updated = CURRENT_TIMESTAMP WHERE token = ?').run(token);
    } else {
      db.prepare('UPDATE live_share_links SET is_active = 0, last_updated = CURRENT_TIMESTAMP WHERE user_id = ?').run(userId);
    }

    const io = req.app.get('io');
    if (io) {
      rows.forEach((r) => {
        io.to(`track-${r.token}`).emit('live-track-ended', {
          token: r.token,
          userName: r.user_name || 'Traveler',
          reason: 'stopped'
        });
      });
    }

    res.json({ stopped: true });
  } catch (err) {
    console.error('Stop live share error:', err);
    res.status(500).json({ error: 'Failed to stop live tracking link.' });
  }
});

// Public JSON status snapshot for browser tracker polling fallback
router.get('/:token', (req, res) => {
  try {
    const cleanToken = String(req.params.token || '').trim().toUpperCase();
    const row = db.prepare('SELECT * FROM live_share_links WHERE token = ?').get(cleanToken);
    if (!row) {
      return res.status(404).json({ active: false, expired: true, error: 'Tracking link not found.' });
    }
    res.json(formatSharePayload(row));
  } catch (err) {
    res.status(500).json({ active: false, error: 'Unable to load tracking link.' });
  }
});

module.exports = router;

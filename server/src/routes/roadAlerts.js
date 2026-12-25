const express = require('express');
const db = require('../database/db');

const router = express.Router();

const ALERT_TTL_MINUTES = {
  traffic: 45,
  police: 90,
  accident: 120,
  waterlogging: 360,
  closed: 480
};

function normalizeAlertRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    lat: Number(row.lat),
    lng: Number(row.lng),
    reporterId: row.reporter_id,
    reporterName: row.reporter_name || 'Rider',
    note: row.note || '',
    upvotes: Number(row.upvotes || 1),
    clearedVotes: Number(row.cleared_votes || 0),
    createdAt: row.created_at,
    expiresAt: row.expires_at
  };
}

function purgeExpiredAlerts() {
  try {
    db.prepare('DELETE FROM road_alerts WHERE expires_at <= ?').run(new Date().toISOString());
  } catch {}
}

// Fetch active crowdsourced road alerts
router.get('/', (req, res) => {
  try {
    purgeExpiredAlerts();
    const { lat, lng, radiusKm } = req.query || {};
    const nowIso = new Date().toISOString();
    const rows = db
      .prepare('SELECT * FROM road_alerts WHERE expires_at > ? ORDER BY created_at DESC LIMIT 180')
      .all(nowIso);

    const centerLat = lat != null ? Number(lat) : null;
    const centerLng = lng != null ? Number(lng) : null;
    const maxRadius = radiusKm != null && Number.isFinite(Number(radiusKm)) ? Number(radiusKm) : null;

    let alerts = rows.map(normalizeAlertRow).filter(Boolean);
    if (
      centerLat != null &&
      centerLng != null &&
      Number.isFinite(centerLat) &&
      Number.isFinite(centerLng) &&
      maxRadius != null
    ) {
      const degPad = maxRadius / 111;
      alerts = alerts.filter(
        (a) => Math.abs(a.lat - centerLat) <= degPad * 1.4 && Math.abs(a.lng - centerLng) <= degPad * 1.4
      );
    }

    res.json({ alerts });
  } catch (err) {
    console.error('Get road alerts error:', err);
    res.status(500).json({ error: 'Failed to load road alerts.' });
  }
});

// Report a live road alert (Accident, Police, Heavy Traffic, Waterlogging, Road Closed)
router.post('/', (req, res) => {
  try {
    purgeExpiredAlerts();
    const { type, lat, lng, reporterId, reporterName, note } = req.body || {};
    const cleanType = String(type || '').trim().toLowerCase();
    if (!ALERT_TTL_MINUTES[cleanType]) {
      return res.status(400).json({ error: 'Invalid alert type.' });
    }
    const numLat = Number(lat);
    const numLng = Number(lng);
    if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) {
      return res.status(400).json({ error: 'Valid GPS coordinates required.' });
    }

    const id = `rd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ALERT_TTL_MINUTES[cleanType] * 60000).toISOString();
    const createdAt = now.toISOString();
    const cleanReporterId = String(reporterId || 'rider').trim();
    const cleanReporterName = String(reporterName || 'Rider').trim().slice(0, 40) || 'Rider';
    const cleanNote = String(note || '').trim().slice(0, 120);

    db.prepare(
      `
      INSERT INTO road_alerts (
        id, type, lat, lng, reporter_id, reporter_name, note, upvotes, cleared_votes, created_at, expires_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
      `
    ).run(id, cleanType, numLat, numLng, cleanReporterId, cleanReporterName, cleanNote, createdAt, expiresAt);

    const row = db.prepare('SELECT * FROM road_alerts WHERE id = ?').get(id);
    const alertObj = normalizeAlertRow(row);

    const io = req.app.get('io');
    if (io && alertObj) {
      io.emit('road-alert-created', alertObj);
    }

    res.status(201).json({ alert: alertObj });
  } catch (err) {
    console.error('Create road alert error:', err);
    res.status(500).json({ error: 'Failed to publish road alert.' });
  }
});

// Upvote ("Still there") or Clear ("Road clear now") an alert
router.post('/:id/vote', (req, res) => {
  try {
    purgeExpiredAlerts();
    const alertId = String(req.params.id || '').trim();
    const { action, userId } = req.body || {};
    const existing = db.prepare('SELECT * FROM road_alerts WHERE id = ?').get(alertId);
    if (!existing) {
      return res.status(404).json({ removed: true, id: alertId });
    }

    const io = req.app.get('io');

    if (action === 'clear') {
      const nextCleared = Number(existing.cleared_votes || 0) + 1;
      const isReporterClearing = userId && existing.reporter_id === userId;
      if (isReporterClearing || nextCleared >= 2) {
        db.prepare('DELETE FROM road_alerts WHERE id = ?').run(alertId);
        if (io) io.emit('road-alert-removed', { id: alertId });
        return res.json({ removed: true, id: alertId });
      }
      db.prepare('UPDATE road_alerts SET cleared_votes = ? WHERE id = ?').run(nextCleared, alertId);
      const updated = normalizeAlertRow(db.prepare('SELECT * FROM road_alerts WHERE id = ?').get(alertId));
      if (io && updated) io.emit('road-alert-updated', updated);
      return res.json({ removed: false, alert: updated });
    }

    // Confirm / upvote still present (+15m lifetime, capped at 8h)
    const nextUpvotes = Number(existing.upvotes || 1) + 1;
    const baseExp = Math.max(Date.now(), new Date(existing.expires_at).getTime());
    const maxExp = Date.now() + 8 * 60 * 60000;
    const nextExp = new Date(Math.min(maxExp, baseExp + 15 * 60000)).toISOString();

    db.prepare('UPDATE road_alerts SET upvotes = ?, expires_at = ? WHERE id = ?').run(nextUpvotes, nextExp, alertId);
    const updated = normalizeAlertRow(db.prepare('SELECT * FROM road_alerts WHERE id = ?').get(alertId));
    if (io && updated) io.emit('road-alert-updated', updated);
    return res.json({ removed: false, alert: updated });
  } catch (err) {
    console.error('Vote road alert error:', err);
    res.status(500).json({ error: 'Failed to update road alert.' });
  }
});

module.exports = router;

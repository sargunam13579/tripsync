const express = require('express');
const db = require('../database/db');
const { getDistanceKm } = require('../services/meetingPointAlgorithm');

const router = express.Router();

// Trigger Emergency SOS
router.post('/trigger', (req, res) => {
  try {
    const { tripId, userId, userName, lat, lng } = req.body;
    const sosId = 'sos-' + Date.now();

    db.prepare(`
      INSERT INTO sos_events (id, trip_id, user_id, user_name, lat, lng, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
    `).run(sosId, tripId || 'global', userId || 'anonymous', userName || 'Group Member', lat || 13.0827, lng || 80.2707);

    // Fetch nearest emergency facilities (hospitals & police)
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
      message: 'Emergency SOS alert broadcasted to your trip group!',
      nearestFacilities: nearbyHospitals.slice(0, 3)
    });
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

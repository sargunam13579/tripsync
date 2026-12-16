const express = require('express');
const { processAIQueryAsync } = require('../services/aiEngine');
const db = require('../database/db');

const router = express.Router();

router.post('/query', async (req, res) => {
  try {
    const { query, tripId, userId, currentLocation, history } = req.body;
    if (!query) return res.status(400).json({ error: 'Query text required.' });

    let trip = null;
    let members = [];
    if (tripId) {
      trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
      members = db.prepare(`
        SELECT u.id as userId, u.name, ls.lat, ls.lng
        FROM trip_members tm
        JOIN users u ON tm.user_id = u.id
        LEFT JOIN location_sessions ls ON ls.user_id = u.id AND ls.trip_id = tm.trip_id
        WHERE tm.trip_id = ?
      `).all(tripId);
    }

    let userPreferences = {};
    if (userId) {
      userPreferences = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(userId) || {};
    }

    const context = {
      trip,
      members,
      currentLocation,
      userPreferences,
      history: Array.isArray(history) ? history : []
    };

    const aiResult = await processAIQueryAsync(query, context);
    res.json(aiResult);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

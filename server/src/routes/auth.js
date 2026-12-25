const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../database/db');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'tripsync_super_secret_key_2026';

// Ensure default demo user exists in DB so 1-click demo login & foreign keys always work
async function ensureDemoUser() {
  const existing = db.prepare('SELECT id FROM users WHERE id = ?').get('usr-alex');
  if (!existing) {
    const hash = await bcrypt.hash('demo1234', 10);
    db.prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, avatar) VALUES (?, ?, ?, ?, ?)')
      .run('usr-alex', 'Alex Rover', 'alex@tripsync.io', hash, 'https://api.dicebear.com/7.x/avataaars/svg?seed=AlexRover');
    db.prepare('INSERT OR IGNORE INTO user_preferences (user_id) VALUES (?)').run('usr-alex');
  }
}
ensureDemoUser().catch(() => {});

// Instant Demo User Login
router.post('/demo', async (req, res) => {
  try {
    await ensureDemoUser();
    const user = db.prepare('SELECT id, name, email, avatar FROM users WHERE id = ?').get('usr-alex');
    const preferences = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.id);
    const token = jwt.sign({ userId: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user, preferences: preferences || {} });
  } catch (err) {
    res.status(500).json({ error: 'Failed to sign in demo user.' });
  }
});

// Register User
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
    if (existing) {
      return res.status(400).json({ error: 'Email already registered.' });
    }

    const userId = 'usr-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4);
    const hash = await bcrypt.hash(password, 10);
    const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(name)}`;

    db.prepare('INSERT INTO users (id, name, email, password_hash, avatar) VALUES (?, ?, ?, ?, ?)')
      .run(userId, name, email.toLowerCase(), hash, avatar);

    // Initialize default preferences
    db.prepare('INSERT INTO user_preferences (user_id) VALUES (?)').run(userId);

    const token = jwt.sign({ userId, name, email }, JWT_SECRET, { expiresIn: '7d' });
    res.json({
      token,
      user: { id: userId, name, email, avatar }
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Internal server error during registration.' });
  }
});

// Login User
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const preferences = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.id);
    const token = jwt.sign({ userId: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, avatar: user.avatar },
      preferences: preferences || {}
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error during login.' });
  }
});

// Get current authenticated user from JWT
router.get('/me', (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'Authentication token required.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT id, name, email, avatar FROM users WHERE id = ?').get(decoded.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const preferences = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?').get(user.id);
    res.json({ user, preferences: preferences || {} });
  } catch (err) {
    res.status(401).json({ error: 'Invalid or expired token.' });
  }
});

// Update Preferences & Profile
router.put('/preferences', (req, res) => {
  try {
    const { userId, userName, userAvatar, age, gender, upiId, travelMode, avoidTolls, avoidHighways, budgetTier, dietaryPreference, stayPreference, voiceName, units } = req.body;
    if (!userId) return res.status(400).json({ error: 'User ID required.' });

    db.ensureGuestUser(userId, userName, userAvatar, age, gender, undefined, upiId);

    db.prepare(`
      INSERT INTO user_preferences (user_id, travel_mode, avoid_tolls, avoid_highways, budget_tier, dietary_preference, stay_preference, voice_name, units)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        travel_mode = excluded.travel_mode,
        avoid_tolls = excluded.avoid_tolls,
        avoid_highways = excluded.avoid_highways,
        budget_tier = excluded.budget_tier,
        dietary_preference = excluded.dietary_preference,
        stay_preference = excluded.stay_preference,
        voice_name = excluded.voice_name,
        units = excluded.units
    `).run(userId, travelMode || 'driving', avoidTolls ? 1 : 0, avoidHighways ? 1 : 0, budgetTier || 'medium', dietaryPreference || 'all', stayPreference || 'hotel', voiceName || 'Nexus', units || 'km');

    res.json({ success: true, message: 'Preferences updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

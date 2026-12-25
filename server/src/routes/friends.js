const express = require('express');
const db = require('../database/db');
const { getFriendsPayloadForUser } = require('../services/friendsService');

const router = express.Router();

// Register / refresh current user's name, avatar, and permanent Friend Code
router.post('/register', (req, res) => {
  try {
    const { userId, userName, userAvatar, friendCode } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }
    db.ensureGuestUser(userId, userName, userAvatar, null, undefined, friendCode);
    const userRow = db.prepare('SELECT id, name, avatar, friend_code FROM users WHERE id = ?').get(userId);
    res.json({ user: userRow, friendCode: userRow?.friend_code || '' });
  } catch (err) {
    console.error('Register friend code error:', err);
    res.status(500).json({ error: 'Failed to register friend code.' });
  }
});

// Get accepted friends + incoming/outgoing pending requests
router.get('/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    const { name, avatar, friendCode } = req.query;
    if (name || avatar || friendCode) {
      db.ensureGuestUser(userId, name, avatar, null, undefined, friendCode);
    }
    const payload = getFriendsPayloadForUser(userId);
    res.json(payload);
  } catch (err) {
    console.error('Get friends error:', err);
    res.status(500).json({ error: 'Failed to load friends.' });
  }
});

// Send Friend Request using Friend Code (e.g. TS-7K3M9Q)
router.post('/request', (req, res) => {
  try {
    const { fromUserId, fromName, fromAvatar, fromFriendCode, targetFriendCode } = req.body || {};
    const normalizedTarget = db.normalizeFriendCode(targetFriendCode);
    if (!fromUserId || !normalizedTarget) {
      return res.status(400).json({ error: 'Valid Friend Code is required.' });
    }

    db.ensureGuestUser(fromUserId, fromName, fromAvatar, null, undefined, fromFriendCode);
    const senderRow = db.prepare('SELECT id, name, avatar, friend_code FROM users WHERE id = ?').get(fromUserId);
    const targetRow = db
      .prepare('SELECT id, name, avatar, friend_code FROM users WHERE UPPER(friend_code) = ?')
      .get(normalizedTarget);

    if (!targetRow) {
      return res.status(404).json({
        error: `Friend code "${normalizedTarget}" not found. Ask your friend to open TripSync once.`
      });
    }
    if (targetRow.id === fromUserId) {
      return res.status(400).json({ error: 'You cannot send a friend request to yourself.' });
    }

    const existing = db
      .prepare(
        'SELECT * FROM friend_links WHERE (requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?)'
      )
      .get(fromUserId, targetRow.id, targetRow.id, fromUserId);

    const io = req.app.get('io');

    if (existing) {
      if (existing.status === 'accepted') {
        return res.json({
          status: 'already_friends',
          ...getFriendsPayloadForUser(fromUserId)
        });
      }

      // If recipient already sent a pending request to sender, auto-accept
      if (existing.requester_id === targetRow.id && existing.recipient_id === fromUserId) {
        db.prepare(
          "UPDATE friend_links SET status = 'accepted', requester_share = 1, recipient_share = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).run(existing.id);

        if (io) {
          io.to(`user-${targetRow.id}`).emit('friend-request-accepted', {
            byUserId: fromUserId,
            byName: senderRow?.name || fromName || 'Friend'
          });
          io.to(`user-${fromUserId}`).emit('friend-request-accepted', {
            byUserId: targetRow.id,
            byName: targetRow.name
          });
        }
        return res.json({ status: 'accepted', ...getFriendsPayloadForUser(fromUserId) });
      }

      // Re-notify pending outgoing request
      if (io) {
        io.to(`user-${targetRow.id}`).emit('friend-request-received', {
          requestId: existing.id,
          userId: fromUserId,
          name: senderRow?.name || fromName || 'Traveler',
          avatar: senderRow?.avatar || fromAvatar || '',
          friendCode: senderRow?.friend_code || ''
        });
      }
      return res.json({ status: 'pending', ...getFriendsPayloadForUser(fromUserId) });
    }

    const linkId = 'fr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    db.prepare(
      'INSERT INTO friend_links (id, requester_id, recipient_id, status, requester_share, recipient_share) VALUES (?, ?, ?, ?, 1, 1)'
    ).run(linkId, fromUserId, targetRow.id, 'pending');

    if (io) {
      io.to(`user-${targetRow.id}`).emit('friend-request-received', {
        requestId: linkId,
        userId: fromUserId,
        name: senderRow?.name || fromName || 'Traveler',
        avatar: senderRow?.avatar || fromAvatar || '',
        friendCode: senderRow?.friend_code || ''
      });
    }

    res.json({ status: 'pending', ...getFriendsPayloadForUser(fromUserId) });
  } catch (err) {
    console.error('Send friend request error:', err);
    res.status(500).json({ error: 'Failed to send friend request.' });
  }
});

// Accept or Decline incoming Friend Request
router.post('/respond', (req, res) => {
  try {
    const { requestId, userId, action } = req.body || {};
    if (!requestId || !userId || !['accept', 'decline'].includes(action)) {
      return res.status(400).json({ error: 'requestId, userId, and valid action are required.' });
    }

    const link = db.prepare('SELECT * FROM friend_links WHERE id = ?').get(requestId);
    if (!link) {
      return res.status(404).json({ error: 'Friend request not found.' });
    }
    if (link.recipient_id !== userId) {
      return res.status(403).json({ error: 'Not authorized to respond to this request.' });
    }

    const io = req.app.get('io');
    const responder = db.prepare('SELECT id, name FROM users WHERE id = ?').get(userId);

    if (action === 'accept') {
      db.prepare(
        "UPDATE friend_links SET status = 'accepted', requester_share = 1, recipient_share = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(requestId);

      if (io) {
        io.to(`user-${link.requester_id}`).emit('friend-request-accepted', {
          byUserId: userId,
          byName: responder?.name || 'Friend'
        });
        io.to(`user-${userId}`).emit('friend-request-accepted', {
          byUserId: link.requester_id
        });
      }
    } else {
      db.prepare('DELETE FROM friend_links WHERE id = ?').run(requestId);
      if (io) {
        io.to(`user-${link.requester_id}`).emit('friend-removed', { friendId: userId });
      }
    }

    res.json(getFriendsPayloadForUser(userId));
  } catch (err) {
    console.error('Respond friend request error:', err);
    res.status(500).json({ error: 'Failed to respond to friend request.' });
  }
});

// Pause or resume sharing MY live location with a specific friend
router.post('/toggle-share', (req, res) => {
  try {
    const { userId, friendId, share } = req.body || {};
    if (!userId || !friendId || typeof share !== 'boolean') {
      return res.status(400).json({ error: 'userId, friendId, and boolean share are required.' });
    }

    const link = db
      .prepare(
        "SELECT * FROM friend_links WHERE status = 'accepted' AND ((requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?))"
      )
      .get(userId, friendId, friendId, userId);

    if (!link) {
      return res.status(404).json({ error: 'Friendship not found.' });
    }

    const val = share ? 1 : 0;
    if (link.requester_id === userId) {
      db.prepare('UPDATE friend_links SET requester_share = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(val, link.id);
    } else {
      db.prepare('UPDATE friend_links SET recipient_share = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(val, link.id);
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`user-${friendId}`).emit('friend-share-updated', {
        friendId: userId,
        theyShareWithMe: share
      });
    }

    res.json(getFriendsPayloadForUser(userId));
  } catch (err) {
    console.error('Toggle share error:', err);
    res.status(500).json({ error: 'Failed to update sharing setting.' });
  }
});

// Unfriend / Remove friend link permanently
router.delete('/:userId/:friendId', (req, res) => {
  try {
    const { userId, friendId } = req.params;
    db.prepare(
      'DELETE FROM friend_links WHERE (requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?)'
    ).run(userId, friendId, friendId, userId);

    const io = req.app.get('io');
    if (io) {
      io.to(`user-${friendId}`).emit('friend-removed', { friendId: userId });
      io.to(`user-${userId}`).emit('friend-removed', { friendId });
    }

    res.json(getFriendsPayloadForUser(userId));
  } catch (err) {
    console.error('Delete friend error:', err);
    res.status(500).json({ error: 'Failed to remove friend.' });
  }
});

// Restore accepted friends cleanly if server DB reset (e.g. Render free tier restart)
router.post('/sync-backup', (req, res) => {
  try {
    const { userId, userName, userAvatar, friendCode, backupFriends } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    db.ensureGuestUser(userId, userName, userAvatar, null, undefined, friendCode);

    if (Array.isArray(backupFriends)) {
      for (const bf of backupFriends.slice(0, 50)) {
        if (!bf?.friendId || bf.friendId === userId) continue;
        db.ensureGuestUser(bf.friendId, bf.name, bf.avatar, null, undefined, bf.friendCode);
        const exists = db
          .prepare(
            'SELECT id FROM friend_links WHERE (requester_id = ? AND recipient_id = ?) OR (requester_id = ? AND recipient_id = ?)'
          )
          .get(userId, bf.friendId, bf.friendId, userId);
        if (!exists) {
          const linkId = bf.linkId || 'fr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
          db.prepare(
            'INSERT OR IGNORE INTO friend_links (id, requester_id, recipient_id, status, requester_share, recipient_share) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(
            linkId,
            userId,
            bf.friendId,
            'accepted',
            bf.iShareWithThem === false ? 0 : 1,
            bf.theyShareWithMe === false ? 0 : 1
          );
        }
      }
    }

    res.json(getFriendsPayloadForUser(userId));
  } catch (err) {
    console.error('Sync friends backup error:', err);
    res.status(500).json({ error: 'Failed to sync friends.' });
  }
});

module.exports = router;

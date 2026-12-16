const db = require('../database/db');

function setupSockets(io) {
  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id}`);

    // Register device user room so calls reach user on any screen
    socket.on('register-user', ({ userId, userName }) => {
      if (!userId) return;
      socket.userId = userId;
      if (userName) socket.userName = userName;
      socket.join(`user-${userId}`);
    });

    // Join a specific trip room
    socket.on('join-trip', ({ tripId, userId, userName }) => {
      if (!tripId || !userId) return;
      socket.join(`trip-${tripId}`);
      socket.join(`user-${userId}`);
      socket.tripId = tripId;
      socket.userId = userId;
      socket.userName = userName || 'Member';

      let shouldAnnounceOnline = false;
      try {
        const existingSession = db
          .prepare('SELECT is_online FROM location_sessions WHERE trip_id = ? AND user_id = ?')
          .get(tripId, userId);
        shouldAnnounceOnline = !existingSession || existingSession.is_online === 0;
        db.prepare(
          'UPDATE location_sessions SET is_online = 1, last_updated = CURRENT_TIMESTAMP WHERE trip_id = ? AND user_id = ?'
        ).run(tripId, userId);
      } catch (err) {}

      if (shouldAnnounceOnline) {
        io.to(`trip-${tripId}`).emit('member-online', {
          userId,
          userName: socket.userName,
          timestamp: new Date()
        });
      }
    });

    socket.on('leave-trip', ({ tripId, userId, userName }) => {
      if (!tripId || !userId) return;
      socket.leave(`trip-${tripId}`);
      io.to(`trip-${tripId}`).emit('member-left', {
        userId,
        userName: userName || 'Member',
        timestamp: new Date()
      });
    });

    socket.on('heartbeat', ({ tripId, userId, userName }) => {
      if (!tripId || !userId) return;
      socket.join(`trip-${tripId}`);
      socket.join(`user-${userId}`);
      socket.tripId = tripId;
      socket.userId = userId;
      if (userName) socket.userName = userName;
      try {
        db.prepare(
          'UPDATE location_sessions SET is_online = 1, last_updated = CURRENT_TIMESTAMP WHERE trip_id = ? AND user_id = ?'
        ).run(tripId, userId);
      } catch (err) {}
    });

    // 1-to-1 WebRTC Voice & Video Call Signaling
    socket.on('call-offer', (payload) => {
      const { toUserId, fromUserId } = payload || {};
      if (!toUserId || !fromUserId) return;
      const targetRoom = io.sockets.adapter.rooms.get(`user-${toUserId}`);
      if (!targetRoom || targetRoom.size === 0) {
        socket.emit('call-reject', { fromUserId: toUserId, reason: 'offline' });
        return;
      }
      io.to(`user-${toUserId}`).emit('call-offer', payload);
    });

    socket.on('call-answer', (payload) => {
      const { toUserId } = payload || {};
      if (!toUserId) return;
      io.to(`user-${toUserId}`).emit('call-answer', payload);
    });

    socket.on('call-ice-candidate', (payload) => {
      const { toUserId } = payload || {};
      if (!toUserId) return;
      io.to(`user-${toUserId}`).emit('call-ice-candidate', payload);
    });

    socket.on('call-reject', (payload) => {
      const { toUserId } = payload || {};
      if (!toUserId) return;
      io.to(`user-${toUserId}`).emit('call-reject', payload);
    });

    socket.on('call-end', (payload) => {
      const { toUserId } = payload || {};
      if (!toUserId) return;
      io.to(`user-${toUserId}`).emit('call-end', payload);
    });

    // Handle live location & battery update
    socket.on('location-update', (data) => {
      const { tripId, userId, lat, lng, speed, batteryLevel, sharingActive } = data;
      if (!tripId || !userId) return;

      try {
        // Upsert into location_sessions
        db.prepare(`
          INSERT INTO location_sessions (trip_id, user_id, lat, lng, speed, battery_level, is_online, sharing_active, last_updated)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(trip_id, user_id) DO UPDATE SET
            lat = excluded.lat,
            lng = excluded.lng,
            speed = excluded.speed,
            battery_level = excluded.battery_level,
            is_online = 1,
            sharing_active = excluded.sharing_active,
            last_updated = CURRENT_TIMESTAMP
        `).run(tripId, userId, lat, lng, speed || 0, batteryLevel || 100, sharingActive !== undefined ? (sharingActive ? 1 : 0) : 1);

        // Broadcast to group room if sharing is active
        if (sharingActive !== false) {
          io.to(`trip-${tripId}`).emit('location-broadcast', {
            userId,
            lat,
            lng,
            speed,
            batteryLevel,
            lastUpdated: new Date()
          });
        }
      } catch (err) {
        console.error('Location update error:', err);
      }
    });

    // Handle real-time chat message
    socket.on('send-message', (data) => {
      const { tripId, senderId, senderName, text, attachmentType, attachmentData } = data;
      if (!tripId || !text) return;

      const messageId = 'msg-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4);
      try {
        db.prepare(`
          INSERT INTO messages (id, trip_id, sender_id, sender_name, text, attachment_type, attachment_data)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(messageId, tripId, senderId, senderName, text, attachmentType || null, attachmentData ? JSON.stringify(attachmentData) : null);

        const savedMsg = {
          id: messageId,
          trip_id: tripId,
          sender_id: senderId,
          sender_name: senderName,
          text,
          attachment_type: attachmentType,
          attachment_data: attachmentData,
          created_at: new Date()
        };

        io.to(`trip-${tripId}`).emit('new-message', savedMsg);
      } catch (err) {
        console.error('Chat error:', err);
      }
    });

    // Handle live poll creation & voting
    socket.on('vote-poll', ({ pollId, tripId, userId, optionIndex }) => {
      try {
        db.prepare(`
          INSERT INTO poll_responses (poll_id, user_id, option_index)
          VALUES (?, ?, ?)
          ON CONFLICT(poll_id, user_id) DO UPDATE SET option_index = excluded.option_index
        `).run(pollId, userId, optionIndex);

        // Fetch updated counts
        const responses = db.prepare('SELECT option_index, COUNT(*) as count FROM poll_responses WHERE poll_id = ? GROUP BY option_index').all(pollId);

        io.to(`trip-${tripId}`).emit('poll-updated', {
          pollId,
          responses
        });
      } catch (err) {
        console.error('Poll vote error:', err);
      }
    });

    // Handle SOS broadcast
    socket.on('trigger-sos', ({ tripId, userId, userName, lat, lng }) => {
      const sosId = 'sos-' + Date.now();
      try {
        db.prepare(`
          INSERT INTO sos_events (id, trip_id, user_id, user_name, lat, lng, status)
          VALUES (?, ?, ?, ?, ?, ?, 'active')
        `).run(sosId, tripId, userId, userName, lat, lng);

        io.to(`trip-${tripId}`).emit('sos-alert-received', {
          sosId,
          userId,
          userName,
          lat,
          lng,
          timestamp: new Date()
        });
      } catch (err) {
        console.error('SOS socket error:', err);
      }
    });

    socket.on('disconnect', () => {
      if (socket.tripId && socket.userId) {
        try {
          db.prepare('UPDATE location_sessions SET is_online = 0 WHERE trip_id = ? AND user_id = ?').run(socket.tripId, socket.userId);
          let offlineName = socket.userName;
          if (!offlineName) {
            const u = db.prepare('SELECT name FROM users WHERE id = ?').get(socket.userId);
            offlineName = u?.name || 'Member';
          }
          io.to(`trip-${socket.tripId}`).emit('member-offline', {
            userId: socket.userId,
            userName: offlineName,
            lastSeen: new Date()
          });
        } catch (err) {}
      }
    });
  });
}

module.exports = setupSockets;

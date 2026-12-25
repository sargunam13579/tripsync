const db = require('../database/db');
const { getFriendIdsWhoCanSeeUser } = require('../services/friendsService');
const { updateActiveShareForUser } = require('../services/liveShareService');
const { updateSafeCheckInLocationForUser } = require('../routes/sos');

function setupSockets(io) {
  // Temporary 25s queue for calls to briefly disconnected/reconnecting members + missed call alerts
  const pendingCalls = new Map();
  const missedCalls = new Map();

  const deliverPendingForUser = (socket, userId) => {
    if (!userId) return;
    const pending = pendingCalls.get(userId);
    if (pending) {
      clearTimeout(pending.timer);
      pendingCalls.delete(userId);
      socket.emit('call-offer', pending.payload);
      if (Array.isArray(pending.iceCandidates)) {
        pending.iceCandidates.forEach((icePayload) => socket.emit('call-ice-candidate', icePayload));
      }
    }
    const missedList = missedCalls.get(userId);
    if (missedList && missedList.length > 0) {
      missedCalls.delete(userId);
      missedList.forEach((m) => socket.emit('missed-call', m));
    }
  };

  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id}`);

    // Register device user room so calls & live friend updates reach user on any screen
    socket.on('register-user', ({ userId, userName, userAvatar, friendCode }) => {
      if (!userId) return;
      socket.userId = userId;
      if (userName) socket.userName = userName;
      socket.join(`user-${userId}`);
      if (userName || friendCode) {
        try {
          db.ensureGuestUser(userId, userName, userAvatar, null, undefined, friendCode);
        } catch {}
      }
      deliverPendingForUser(socket, userId);
    });

    // Public browser viewer subscribes to a temporary live tracking token
    socket.on('watch-live-track', ({ token }) => {
      const cleanToken = String(token || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      if (!cleanToken) return;
      socket.join(`track-${cleanToken}`);
    });

    // Join a specific trip room
    socket.on('join-trip', ({ tripId, userId, userName }) => {
      if (!tripId || !userId) return;
      socket.join(`trip-${tripId}`);
      socket.join(`user-${userId}`);
      socket.tripId = tripId;
      socket.userId = userId;
      socket.userName = userName || 'Member';
      deliverPendingForUser(socket, userId);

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
      deliverPendingForUser(socket, userId);
      let becameOnline = false;
      try {
        const existingSession = db
          .prepare('SELECT is_online FROM location_sessions WHERE trip_id = ? AND user_id = ?')
          .get(tripId, userId);
        becameOnline = !existingSession || existingSession.is_online === 0;
        db.prepare(
          'UPDATE location_sessions SET is_online = 1, last_updated = CURRENT_TIMESTAMP WHERE trip_id = ? AND user_id = ?'
        ).run(tripId, userId);
      } catch (err) {}
      if (becameOnline) {
        io.to(`trip-${tripId}`).emit('member-online', {
          userId,
          userName: socket.userName || 'Member',
          timestamp: new Date()
        });
      }
    });

    // 1-to-1 WebRTC Voice & Video Call Signaling (with 25s pending delivery + missed call fallback)
    socket.on('call-offer', (payload) => {
      const { toUserId, fromUserId, fromUserName, callType } = payload || {};
      if (!toUserId || !fromUserId) return;
      const targetRoom = io.sockets.adapter.rooms.get(`user-${toUserId}`);
      if (!targetRoom || targetRoom.size === 0) {
        const existing = pendingCalls.get(toUserId);
        if (existing) clearTimeout(existing.timer);
        const timer = setTimeout(() => {
          pendingCalls.delete(toUserId);
          const list = missedCalls.get(toUserId) || [];
          list.push({
            fromUserId,
            fromUserName: fromUserName || 'Group Member',
            callType: callType || 'voice',
            timestamp: new Date().toISOString()
          });
          missedCalls.set(toUserId, list.slice(-10));
          io.to(`user-${fromUserId}`).emit('call-reject', { fromUserId: toUserId, reason: 'offline' });
        }, 25000);
        pendingCalls.set(toUserId, { payload, timer, iceCandidates: [] });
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
      const pending = pendingCalls.get(toUserId);
      if (pending && payload?.candidate) {
        pending.iceCandidates.push(payload);
        return;
      }
      io.to(`user-${toUserId}`).emit('call-ice-candidate', payload);
    });

    socket.on('call-reject', (payload) => {
      const { toUserId, fromUserId } = payload || {};
      if (fromUserId && pendingCalls.has(fromUserId)) {
        clearTimeout(pendingCalls.get(fromUserId).timer);
        pendingCalls.delete(fromUserId);
      }
      if (!toUserId) return;
      io.to(`user-${toUserId}`).emit('call-reject', payload);
    });

    socket.on('call-end', (payload) => {
      const { toUserId, fromUserId, fromUserName, callType } = payload || {};
      if (toUserId && pendingCalls.has(toUserId)) {
        const p = pendingCalls.get(toUserId);
        clearTimeout(p.timer);
        pendingCalls.delete(toUserId);
        const list = missedCalls.get(toUserId) || [];
        list.push({
          fromUserId,
          fromUserName: fromUserName || p.payload?.fromUserName || 'Group Member',
          callType: callType || p.payload?.callType || 'voice',
          timestamp: new Date().toISOString()
        });
        missedCalls.set(toUserId, list.slice(-10));
      }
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

    // Global App-Active live location & travel presence for Accepted Friends (idle / solo travel / group trip)
    socket.on('presence-location-update', (data) => {
      const {
        userId,
        userName,
        userAvatar,
        friendCode,
        lat,
        lng,
        speed,
        batteryLevel,
        activityMode,
        destinationName,
        destLat,
        destLng,
        tripName
      } = data || {};
      if (!userId) return;

      socket.userId = userId;
      if (userName) socket.userName = userName;
      socket.join(`user-${userId}`);

      try {
        db.ensureGuestUser(userId, userName, userAvatar, null, undefined, friendCode);

        const cleanMode = ['idle', 'travel', 'group_trip'].includes(activityMode) ? activityMode : 'idle';
        const hasCoords =
          lat != null &&
          lng != null &&
          Number.isFinite(Number(lat)) &&
          Number.isFinite(Number(lng)) &&
          !(Number(lat) === 0 && Number(lng) === 0);
        const nowIso = new Date().toISOString();

        db.prepare(
          `
          INSERT INTO user_live_status (
            user_id, lat, lng, speed, battery_level, is_online, activity_mode, destination_name, dest_lat, dest_lng, trip_name, last_updated
          )
          VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            lat = COALESCE(excluded.lat, user_live_status.lat),
            lng = COALESCE(excluded.lng, user_live_status.lng),
            speed = excluded.speed,
            battery_level = excluded.battery_level,
            is_online = 1,
            activity_mode = excluded.activity_mode,
            destination_name = excluded.destination_name,
            dest_lat = excluded.dest_lat,
            dest_lng = excluded.dest_lng,
            trip_name = excluded.trip_name,
            last_updated = excluded.last_updated
          `
        ).run(
          userId,
          hasCoords ? Number(lat) : null,
          hasCoords ? Number(lng) : null,
          Number.isFinite(Number(speed)) ? Number(speed) : 0,
          Number.isFinite(Number(batteryLevel)) ? Number(batteryLevel) : 100,
          cleanMode,
          String(destinationName || '').trim(),
          destLat != null && Number.isFinite(Number(destLat)) ? Number(destLat) : null,
          destLng != null && Number.isFinite(Number(destLng)) ? Number(destLng) : null,
          String(tripName || '').trim(),
          nowIso
        );

        const latest = db
          .prepare('SELECT lat, lng, speed, battery_level, activity_mode, destination_name, dest_lat, dest_lng, trip_name, last_updated FROM user_live_status WHERE user_id = ?')
          .get(userId);

        const friendIds = getFriendIdsWhoCanSeeUser(userId);
        if (friendIds.length > 0 && latest) {
          const payload = {
            friendId: userId,
            name: userName || undefined,
            avatar: userAvatar || undefined,
            lat: latest.lat,
            lng: latest.lng,
            speed: latest.speed ?? 0,
            batteryLevel: latest.battery_level ?? 100,
            isOnline: true,
            activityMode: latest.activity_mode || 'idle',
            destinationName: latest.destination_name || '',
            destLat: latest.dest_lat,
            destLng: latest.dest_lng,
            tripName: latest.trip_name || '',
            lastUpdated: latest.last_updated || nowIso
          };
          for (const fid of friendIds) {
            io.to(`user-${fid}`).emit('friend-live-update', payload);
          }
        }

        // Also update any active temporary browser tracking links for this user
        updateActiveShareForUser(io, data);
        // Sync last known location into active Safe-Ride Check-In safety timer
        updateSafeCheckInLocationForUser(data);
      } catch (err) {
        console.error('Presence update error:', err);
      }
    });

    // Handle live member selected route update (for Group Trip map view)
    socket.on('member-route-update', (data) => {
      const { tripId, userId, coords, travelMode, distanceKm, durationMins } = data || {};
      if (!tripId || !userId) return;

      let cleanRoute = null;
      if (Array.isArray(coords) && coords.length >= 2) {
        const maxPts = 120;
        const sampled = [];
        if (coords.length <= maxPts) {
          for (const pt of coords) {
            if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
              sampled.push([Math.round(Number(pt[0]) * 1e5) / 1e5, Math.round(Number(pt[1]) * 1e5) / 1e5]);
            }
          }
        } else {
          const step = (coords.length - 1) / (maxPts - 1);
          for (let i = 0; i < maxPts; i++) {
            const pt = coords[Math.round(i * step)];
            if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
              sampled.push([Math.round(Number(pt[0]) * 1e5) / 1e5, Math.round(Number(pt[1]) * 1e5) / 1e5]);
            }
          }
        }
        if (sampled.length >= 2) {
          cleanRoute = {
            coords: sampled,
            travelMode: typeof travelMode === 'string' ? travelMode : 'driving',
            distanceKm: Number.isFinite(Number(distanceKm)) ? Number(distanceKm) : undefined,
            durationMins: Number.isFinite(Number(durationMins)) ? Math.round(Number(durationMins)) : undefined,
            updatedAt: new Date().toISOString()
          };
        }
      }

      try {
        const serialized = cleanRoute ? JSON.stringify(cleanRoute) : null;
        db.prepare(`
          INSERT INTO location_sessions (trip_id, user_id, is_online, sharing_active, route_json, route_updated_at, last_updated)
          VALUES (?, ?, 1, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON CONFLICT(trip_id, user_id) DO UPDATE SET
            route_json = excluded.route_json,
            route_updated_at = CURRENT_TIMESTAMP,
            is_online = 1
        `).run(tripId, userId, serialized);

        io.to(`trip-${tripId}`).emit('member-route-broadcast', {
          userId,
          selected_route: cleanRoute
        });
      } catch (err) {
        console.error('Member route update error:', err);
      }
    });

    // Handle real-time chat message
    socket.on('send-message', (data) => {
      const { tripId, senderId, senderName, text, attachmentType, attachmentData, replyTo } = data;
      if (!tripId || !text) return;

      const messageId = 'msg-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4);
      try {
        db.prepare(`
          INSERT INTO messages (id, trip_id, sender_id, sender_name, text, attachment_type, attachment_data, reply_to_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          messageId,
          tripId,
          senderId,
          senderName,
          text,
          attachmentType || null,
          attachmentData ? JSON.stringify(attachmentData) : null,
          replyTo ? JSON.stringify(replyTo) : null
        );

        const savedMsg = {
          id: messageId,
          trip_id: tripId,
          sender_id: senderId,
          sender_name: senderName,
          text,
          attachment_type: attachmentType,
          attachment_data: attachmentData,
          reply_to: replyTo || null,
          edited_at: null,
          is_deleted: 0,
          is_pinned: 0,
          pinned_by: null,
          created_at: new Date()
        };

        io.to(`trip-${tripId}`).emit('new-message', savedMsg);
      } catch (err) {
        console.error('Chat error:', err);
      }
    });

    // Edit own message
    socket.on('edit-message', ({ tripId, messageId, senderId, newText }) => {
      if (!tripId || !messageId || !senderId) return;
      const cleanText = String(newText || '').trim();
      if (!cleanText) return;
      try {
        const row = db.prepare('SELECT id, sender_id, is_deleted FROM messages WHERE id = ? AND trip_id = ?').get(messageId, tripId);
        if (!row || row.sender_id !== senderId || row.is_deleted) return;
        const editedAt = new Date().toISOString();
        db.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ? AND trip_id = ?')
          .run(cleanText, editedAt, messageId, tripId);
        io.to(`trip-${tripId}`).emit('message-edited', { messageId, text: cleanText, edited_at: editedAt });
      } catch (err) {
        console.error('Edit message error:', err);
      }
    });

    // Delete message for everyone (sender or trip admin)
    socket.on('delete-message-everyone', ({ tripId, messageId, senderId }) => {
      if (!tripId || !messageId || !senderId) return;
      try {
        const row = db.prepare('SELECT id, sender_id FROM messages WHERE id = ? AND trip_id = ?').get(messageId, tripId);
        if (!row) return;
        let allowed = row.sender_id === senderId;
        if (!allowed) {
          const member = db.prepare('SELECT role FROM trip_members WHERE trip_id = ? AND user_id = ?').get(tripId, senderId);
          allowed = Boolean(member && member.role === 'admin');
        }
        if (!allowed) return;
        db.prepare(
          "UPDATE messages SET text = 'This message was deleted', is_deleted = 1, attachment_type = NULL, attachment_data = NULL, is_pinned = 0, pinned_by = NULL WHERE id = ? AND trip_id = ?"
        ).run(messageId, tripId);
        io.to(`trip-${tripId}`).emit('message-deleted', { messageId });
      } catch (err) {
        console.error('Delete message error:', err);
      }
    });

    // Pin or unpin a message for everyone in the trip
    socket.on('pin-message', ({ tripId, messageId, userName, pinned }) => {
      if (!tripId || !messageId) return;
      try {
        if (pinned) {
          db.prepare('UPDATE messages SET is_pinned = 0, pinned_by = NULL WHERE trip_id = ?').run(tripId);
          db.prepare('UPDATE messages SET is_pinned = 1, pinned_by = ? WHERE id = ? AND trip_id = ?')
            .run(userName || 'Member', messageId, tripId);
          io.to(`trip-${tripId}`).emit('message-pinned', {
            messageId,
            is_pinned: 1,
            pinned_by: userName || 'Member'
          });
        } else {
          db.prepare('UPDATE messages SET is_pinned = 0, pinned_by = NULL WHERE id = ? AND trip_id = ?')
            .run(messageId, tripId);
          io.to(`trip-${tripId}`).emit('message-pinned', {
            messageId,
            is_pinned: 0,
            pinned_by: null
          });
        }
      } catch (err) {
        console.error('Pin message error:', err);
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

    // Handle one-tap Pit-Stop alert broadcast (fuel / food / breakdown / restroom)
    socket.on('pitstop-alert', ({ tripId, userId, userName, type, lat, lng }) => {
      if (!tripId || !userId || lat == null || lng == null) return;
      const alert = {
        id: 'pit-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        tripId,
        userId,
        userName: userName || 'Member',
        type: ['fuel', 'food', 'breakdown', 'restroom'].includes(type) ? type : 'food',
        lat,
        lng,
        timestamp: new Date().toISOString()
      };
      io.to(`trip-${tripId}`).emit('pitstop-alert-received', alert);
    });

    // Clear active Pit-Stop alert across group
    socket.on('pitstop-clear', ({ tripId, alertId }) => {
      if (!tripId || !alertId) return;
      io.to(`trip-${tripId}`).emit('pitstop-alert-cleared', { alertId });
    });

    socket.on('disconnect', () => {
      if (socket.userId) {
        // Only mark offline if user has NO other active sockets connected
        const remainingSockets = io.sockets.adapter.rooms.get(`user-${socket.userId}`);
        if (remainingSockets && remainingSockets.size > 0) {
          return;
        }
        try {
          if (socket.tripId) {
            db.prepare('UPDATE location_sessions SET is_online = 0 WHERE trip_id = ? AND user_id = ?').run(
              socket.tripId,
              socket.userId
            );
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
          } else {
            db.prepare('UPDATE location_sessions SET is_online = 0 WHERE user_id = ?').run(socket.userId);
          }

          const nowIso = new Date().toISOString();
          db.prepare(
            "UPDATE user_live_status SET is_online = 0, activity_mode = 'idle', last_updated = ? WHERE user_id = ?"
          ).run(nowIso, socket.userId);
          const friendIds = getFriendIdsWhoCanSeeUser(socket.userId);
          for (const fid of friendIds) {
            io.to(`user-${fid}`).emit('friend-live-offline', {
              friendId: socket.userId,
              lastUpdated: nowIso
            });
          }
        } catch (err) {}
      }
    });
  });
}

module.exports = setupSockets;

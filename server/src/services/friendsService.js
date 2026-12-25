const db = require('../database/db');

function getFriendsPayloadForUser(userId) {
  const rows = db
    .prepare(
      `
      SELECT
        fl.id AS link_id,
        fl.requester_id,
        fl.recipient_id,
        fl.status,
        fl.requester_share,
        fl.recipient_share,
        fl.created_at,
        u.id AS friend_id,
        u.name AS friend_name,
        u.avatar AS friend_avatar,
        u.friend_code AS friend_code,
        uls.lat,
        uls.lng,
        uls.speed,
        uls.battery_level,
        uls.is_online,
        uls.activity_mode,
        uls.destination_name,
        uls.dest_lat,
        uls.dest_lng,
        uls.trip_name,
        uls.last_updated
      FROM friend_links fl
      JOIN users u
        ON u.id = CASE WHEN fl.requester_id = ? THEN fl.recipient_id ELSE fl.requester_id END
      LEFT JOIN user_live_status uls
        ON uls.user_id = u.id
      WHERE fl.requester_id = ? OR fl.recipient_id = ?
      ORDER BY fl.updated_at DESC, u.name ASC
      `
    )
    .all(userId, userId, userId);

  const friends = [];
  const incomingRequests = [];
  const outgoingRequests = [];

  for (const r of rows) {
    const isRequester = r.requester_id === userId;
    if (r.status === 'accepted') {
      const theyShareWithMe = isRequester ? r.recipient_share === 1 : r.requester_share === 1;
      const iShareWithThem = isRequester ? r.requester_share === 1 : r.recipient_share === 1;

      friends.push({
        linkId: r.link_id,
        friendId: r.friend_id,
        name: r.friend_name || 'Friend',
        avatar: r.friend_avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(r.friend_name || 'Friend')}`,
        friendCode: r.friend_code || '',
        theyShareWithMe,
        iShareWithThem,
        lat: theyShareWithMe && r.lat != null ? Number(r.lat) : null,
        lng: theyShareWithMe && r.lng != null ? Number(r.lng) : null,
        speed: theyShareWithMe && r.speed != null ? Number(r.speed) : 0,
        batteryLevel: theyShareWithMe && r.battery_level != null ? Number(r.battery_level) : 100,
        isOnline: theyShareWithMe ? r.is_online === 1 : false,
        activityMode: theyShareWithMe ? r.activity_mode || 'idle' : 'paused',
        destinationName: theyShareWithMe ? r.destination_name || '' : '',
        destLat: theyShareWithMe && r.dest_lat != null ? Number(r.dest_lat) : null,
        destLng: theyShareWithMe && r.dest_lng != null ? Number(r.dest_lng) : null,
        tripName: theyShareWithMe ? r.trip_name || '' : '',
        lastUpdated: theyShareWithMe ? r.last_updated || null : null
      });
    } else if (r.status === 'pending') {
      const reqObj = {
        requestId: r.link_id,
        userId: r.friend_id,
        name: r.friend_name || 'Traveler',
        avatar: r.friend_avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(r.friend_name || 'Traveler')}`,
        friendCode: r.friend_code || '',
        createdAt: r.created_at
      };
      if (isRequester) {
        outgoingRequests.push(reqObj);
      } else {
        incomingRequests.push(reqObj);
      }
    }
  }

  return { friends, incomingRequests, outgoingRequests };
}

function getFriendIdsWhoCanSeeUser(senderId) {
  const rows = db
    .prepare(
      `
      SELECT requester_id, recipient_id, requester_share, recipient_share
      FROM friend_links
      WHERE status = 'accepted' AND (requester_id = ? OR recipient_id = ?)
      `
    )
    .all(senderId, senderId);

  const ids = [];
  for (const r of rows) {
    const isReq = r.requester_id === senderId;
    const shares = isReq ? r.requester_share === 1 : r.recipient_share === 1;
    if (shares) {
      ids.push(isReq ? r.recipient_id : r.requester_id);
    }
  }
  return ids;
}

function getAllAcceptedFriendIds(userId) {
  const rows = db
    .prepare(
      `
      SELECT requester_id, recipient_id
      FROM friend_links
      WHERE status = 'accepted' AND (requester_id = ? OR recipient_id = ?)
      `
    )
    .all(userId, userId);

  const ids = [];
  for (const r of rows) {
    ids.push(r.requester_id === userId ? r.recipient_id : r.requester_id);
  }
  return ids;
}

module.exports = {
  getFriendsPayloadForUser,
  getFriendIdsWhoCanSeeUser,
  getAllAcceptedFriendIds
};

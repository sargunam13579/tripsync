const db = require('../database/db');

function sampleRouteCoords(coords, maxPts = 120) {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const cleaned = [];
  if (coords.length <= maxPts) {
    for (const pt of coords) {
      if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
        cleaned.push([Math.round(Number(pt[0]) * 1e5) / 1e5, Math.round(Number(pt[1]) * 1e5) / 1e5]);
      }
    }
  } else {
    const step = (coords.length - 1) / (maxPts - 1);
    for (let i = 0; i < maxPts; i++) {
      const pt = coords[Math.round(i * step)];
      if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
        cleaned.push([Math.round(Number(pt[0]) * 1e5) / 1e5, Math.round(Number(pt[1]) * 1e5) / 1e5]);
      }
    }
  }
  return cleaned.length >= 2 ? cleaned : null;
}

function generateShareToken() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let t = '';
  for (let i = 0; i < 10; i++) {
    t += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return t;
}

function formatSharePayload(row) {
  if (!row) return null;
  const now = Date.now();
  const expTs = new Date(row.expires_at).getTime();
  const isExpired = !row.is_active || !Number.isFinite(expTs) || expTs <= now;
  if (isExpired) {
    if (row.is_active === 1) {
      try {
        db.prepare('UPDATE live_share_links SET is_active = 0 WHERE token = ?').run(row.token);
      } catch {}
    }
    return {
      active: false,
      expired: true,
      token: row.token,
      userName: row.user_name || 'Traveler',
      destinationName: row.destination_name || '',
      endedAt: row.last_updated || row.expires_at
    };
  }

  let routeCoords = null;
  if (row.route_json) {
    try {
      const parsed = JSON.parse(row.route_json);
      if (Array.isArray(parsed) && parsed.length >= 2) routeCoords = parsed;
    } catch {}
  }

  return {
    active: true,
    expired: false,
    token: row.token,
    userId: row.user_id,
    userName: row.user_name || 'Traveler',
    userAvatar: row.user_avatar || '',
    lat: row.lat != null ? Number(row.lat) : null,
    lng: row.lng != null ? Number(row.lng) : null,
    speed: row.speed != null ? Number(row.speed) : 0,
    batteryLevel: row.battery_level != null ? Number(row.battery_level) : 100,
    heading: row.heading != null ? Number(row.heading) : null,
    destinationName: row.destination_name || '',
    destLat: row.dest_lat != null ? Number(row.dest_lat) : null,
    destLng: row.dest_lng != null ? Number(row.dest_lng) : null,
    etaMins: row.eta_mins != null ? Number(row.eta_mins) : null,
    distanceKm: row.distance_km != null ? Number(row.distance_km) : null,
    routeCoords,
    expiresAt: row.expires_at,
    lastUpdated: row.last_updated
  };
}

function updateActiveShareForUser(io, data) {
  const {
    userId,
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
    routeCoords
  } = data || {};
  if (!userId) return;

  const activeRows = db
    .prepare('SELECT * FROM live_share_links WHERE user_id = ? AND is_active = 1')
    .all(userId);
  if (!activeRows || activeRows.length === 0) return;

  const nowIso = new Date().toISOString();
  const hasCoords =
    lat != null &&
    lng != null &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng)) &&
    !(Number(lat) === 0 && Number(lng) === 0);
  const sampledRoute = sampleRouteCoords(routeCoords, 120);
  const routeJson = sampledRoute ? JSON.stringify(sampledRoute) : null;

  for (const row of activeRows) {
    const expTs = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expTs) || expTs <= Date.now()) {
      db.prepare('UPDATE live_share_links SET is_active = 0 WHERE token = ?').run(row.token);
      if (io) {
        io.to(`track-${row.token}`).emit('live-track-ended', {
          token: row.token,
          userName: row.user_name || 'Traveler',
          reason: 'expired'
        });
      }
      continue;
    }

    db.prepare(
      `
      UPDATE live_share_links SET
        lat = COALESCE(?, lat),
        lng = COALESCE(?, lng),
        speed = ?,
        battery_level = ?,
        heading = COALESCE(?, heading),
        destination_name = COALESCE(?, destination_name),
        dest_lat = COALESCE(?, dest_lat),
        dest_lng = COALESCE(?, dest_lng),
        eta_mins = COALESCE(?, eta_mins),
        distance_km = COALESCE(?, distance_km),
        route_json = COALESCE(?, route_json),
        last_updated = ?
      WHERE token = ?
      `
    ).run(
      hasCoords ? Number(lat) : null,
      hasCoords ? Number(lng) : null,
      Number.isFinite(Number(speed)) ? Number(speed) : row.speed || 0,
      Number.isFinite(Number(batteryLevel)) ? Number(batteryLevel) : row.battery_level || 100,
      heading != null && Number.isFinite(Number(heading)) ? Number(heading) : null,
      destinationName ? String(destinationName).trim() : null,
      destLat != null && Number.isFinite(Number(destLat)) ? Number(destLat) : null,
      destLng != null && Number.isFinite(Number(destLng)) ? Number(destLng) : null,
      etaMins != null && Number.isFinite(Number(etaMins)) ? Number(etaMins) : null,
      distanceKm != null && Number.isFinite(Number(distanceKm)) ? Number(distanceKm) : null,
      routeJson,
      nowIso,
      row.token
    );

    if (io) {
      const updated = db.prepare('SELECT * FROM live_share_links WHERE token = ?').get(row.token);
      const payload = formatSharePayload(updated);
      if (payload) {
        io.to(`track-${row.token}`).emit('live-track-update', payload);
      }
    }
  }
}

function renderLiveTrackHtml(token) {
  const safeToken = String(token || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>TripSync Live Tracking</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    html, body { width: 100%; height: 100%; background: #020617; color: #f8fafc; overflow: hidden; }
    #app { display: flex; flex-direction: column; height: 100%; width: 100%; position: relative; }
    header {
      z-index: 500;
      background: rgba(15, 23, 42, 0.94);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid rgba(51, 65, 85, 0.8);
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .avatar { width: 42px; height: 42px; border-radius: 999px; border: 2px solid #22c55e; object-fit: cover; background: #0f172a; flex-shrink: 0; }
    .meta { min-width: 0; }
    .name-row { display: flex; align-items: center; gap: 6px; }
    .name { font-weight: 800; font-size: 15px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .live-pill { font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.45); letter-spacing: 0.05em; flex-shrink: 0; }
    .live-pill.ended { background: rgba(244, 63, 94, 0.2); color: #fda4af; border-color: rgba(251, 113, 133, 0.45); }
    .sub { font-size: 11.5px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
    .stats { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .speed-box { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 4px 10px; text-align: center; }
    .speed-val { font-size: 15px; font-weight: 900; color: #fbbf24; line-height: 1.1; }
    .speed-unit { font-size: 9px; font-weight: 700; color: #94a3b8; display: block; }
    #map { flex: 1; width: 100%; background: #0f172a; }
    .bottom-card {
      position: absolute; bottom: 14px; left: 12px; right: 12px; z-index: 500;
      max-width: 480px; margin: 0 auto;
      background: rgba(15, 23, 42, 0.95); backdrop-filter: blur(12px);
      border: 1px solid rgba(71, 85, 105, 0.85); border-radius: 20px;
      padding: 12px 14px; box-shadow: 0 18px 48px rgba(0, 0, 0, 0.65);
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .eta-main { font-size: 14px; font-weight: 800; color: #67e8f9; }
    .dest-sub { font-size: 11.5px; color: #cbd5e1; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
    .btn {
      padding: 8px 14px; border-radius: 999px; border: none; font-size: 12px; font-weight: 800; cursor: pointer;
      background: #4f46e5; color: #fff; text-decoration: none; white-space: nowrap; flex-shrink: 0;
    }
    #endedBanner {
      position: absolute; inset: 0; z-index: 900; background: rgba(2, 6, 23, 0.88);
      display: none; align-items: center; justify-content: center; padding: 20px;
    }
    .ended-box {
      max-width: 360px; width: 100%; background: #0f172a; border: 1px solid #334155;
      border-radius: 24px; padding: 24px; text-align: center; box-shadow: 0 24px 60px rgba(0,0,0,0.7);
    }
    .ended-box h2 { font-size: 18px; font-weight: 900; color: #fff; margin-bottom: 8px; }
    .ended-box p { font-size: 13px; color: #94a3b8; line-height: 1.5; }
  </style>
</head>
<body>
  <div id="app">
    <header>
      <div class="brand">
        <img id="riderAvatar" class="avatar" src="https://api.dicebear.com/7.x/avataaars/svg?seed=TripSync" alt="Rider" />
        <div class="meta">
          <div class="name-row">
            <span id="riderName" class="name">Loading live trip...</span>
            <span id="liveBadge" class="live-pill">LIVE</span>
          </div>
          <div id="riderSub" class="sub">Connecting to TripSync live radar...</div>
        </div>
      </div>
      <div class="stats">
        <div class="speed-box">
          <span id="speedVal" class="speed-val">0</span>
          <span class="speed-unit">km/h</span>
        </div>
      </div>
    </header>

    <div id="map"></div>

    <div id="bottomCard" class="bottom-card">
      <div style="min-width: 0; flex: 1;">
        <div id="etaMain" class="eta-main">Live location shared</div>
        <div id="destSub" class="dest-sub">Waiting for GPS update...</div>
      </div>
      <button id="followBtn" class="btn" type="button">Center</button>
    </div>

    <div id="endedBanner">
      <div class="ended-box">
        <h2 id="endedTitle">Live Tracking Ended</h2>
        <p id="endedDesc">This temporary TripSync tracking link has expired or the ride has finished safely.</p>
      </div>
    </div>
  </div>

  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script src="/socket.io/socket.io.js"></script>
  <script>
    const TOKEN = ${JSON.stringify(safeToken)};
    const map = L.map('map', { zoomControl: true }).setView([13.0827, 80.2707], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    let autoFollow = true;
    let riderMarker = null;
    let destMarker = null;
    let routeLine = null;
    let lastRiderPos = null;
    let isEnded = false;

    map.on('dragstart', () => { autoFollow = false; });

    document.getElementById('followBtn').addEventListener('click', () => {
      autoFollow = true;
      if (lastRiderPos) map.flyTo(lastRiderPos, Math.max(map.getZoom(), 15), { duration: 0.6 });
    });

    function createRiderIcon(avatarUrl, heading) {
      const cleanUrl = String(avatarUrl || '').replace(/["'<>\\]/g, '');
      const rot = typeof heading === 'number' && isFinite(heading) ? heading : 0;
      const showArrow = typeof heading === 'number' && isFinite(heading);
      return L.divIcon({
        className: 'rider-pin',
        html: '<div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">'
          + (showArrow ? '<div style="position:absolute;inset:-6px;transform:rotate(' + rot + 'deg);pointer-events:none;display:flex;justify-content:center;"><div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:11px solid #38bdf8;"></div></div>' : '')
          + '<img src="' + cleanUrl + '" style="width:36px;height:36px;border-radius:50%;border:3px solid #22c55e;background:#0f172a;object-fit:cover;box-shadow:0 4px 12px rgba(0,0,0,0.5);" />'
          + '</div>',
        iconSize: [44, 44],
        iconAnchor: [22, 22]
      });
    }

    function showEnded(title, msg) {
      isEnded = true;
      document.getElementById('liveBadge').textContent = 'ENDED';
      document.getElementById('liveBadge').classList.add('ended');
      document.getElementById('endedTitle').textContent = title || 'Live Tracking Ended';
      document.getElementById('endedDesc').textContent = msg || 'This temporary tracking link expired or the rider stopped sharing.';
      document.getElementById('endedBanner').style.display = 'flex';
    }

    function formatEtaText(data) {
      if (data.etaMins != null && data.distanceKm != null) {
        const mins = Math.max(1, Math.round(data.etaMins));
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        const durText = h > 0 ? (m > 0 ? h + ' hr ' + m + ' min' : h + ' hr') : mins + ' min';
        const dText = data.distanceKm < 1 ? Math.round(data.distanceKm * 1000) + ' m' : Number(data.distanceKm).toFixed(1) + ' km';
        return durText + ' (' + dText + ' left)';
      }
      if (data.destinationName) return 'Heading to destination';
      return 'Sharing live GPS location';
    }

    function applyState(data) {
      if (!data || !data.active) {
        showEnded('Live Share Ended', (data && data.userName ? data.userName + ' stopped sharing or arrived safely.' : 'This tracking link is no longer active.'));
        return;
      }

      document.getElementById('riderName').textContent = data.userName || 'Traveler';
      if (data.userAvatar) document.getElementById('riderAvatar').src = data.userAvatar;
      document.getElementById('speedVal').textContent = Math.max(0, Math.round(data.speed || 0));

      const updatedAgoSec = data.lastUpdated ? Math.max(0, Math.round((Date.now() - new Date(data.lastUpdated).getTime()) / 1000)) : 0;
      const agoLabel = updatedAgoSec < 10 ? 'just now' : updatedAgoSec < 60 ? updatedAgoSec + 's ago' : Math.round(updatedAgoSec / 60) + 'm ago';
      const batLabel = data.batteryLevel != null ? ' • Battery ' + Math.round(data.batteryLevel) + '%' : '';
      document.getElementById('riderSub').textContent = 'Updated ' + agoLabel + batLabel;

      document.getElementById('etaMain').textContent = formatEtaText(data);
      document.getElementById('destSub').textContent = data.destinationName ? 'To: ' + data.destinationName : 'TripSync Live Broadcast';

      if (data.lat != null && data.lng != null) {
        const pos = [data.lat, data.lng];
        const avatarSrc = data.userAvatar || ('https://api.dicebear.com/7.x/avataaars/svg?seed=' + encodeURIComponent(data.userName || 'Traveler'));
        if (!riderMarker) {
          riderMarker = L.marker(pos, { icon: createRiderIcon(avatarSrc, data.heading) }).addTo(map);
          map.setView(pos, 15);
        } else {
          riderMarker.setLatLng(pos);
          riderMarker.setIcon(createRiderIcon(avatarSrc, data.heading));
        }
        lastRiderPos = pos;
        if (autoFollow) map.panTo(pos, { animate: true });
      }

      if (data.destLat != null && data.destLng != null) {
        const dPos = [data.destLat, data.destLng];
        if (!destMarker) {
          destMarker = L.circleMarker(dPos, { radius: 8, color: '#ffffff', weight: 2, fillColor: '#10b981', fillOpacity: 1 }).addTo(map);
        } else {
          destMarker.setLatLng(dPos);
        }
      }

      if (Array.isArray(data.routeCoords) && data.routeCoords.length >= 2) {
        if (!routeLine) {
          routeLine = L.polyline(data.routeCoords, { color: '#38bdf8', weight: 5, opacity: 0.9 }).addTo(map);
        } else {
          routeLine.setLatLngs(data.routeCoords);
        }
      }
    }

    async function fetchSnapshot() {
      if (isEnded) return;
      try {
        const res = await fetch('/api/live-share/' + encodeURIComponent(TOKEN));
        const json = await res.json();
        applyState(json);
      } catch {}
    }

    fetchSnapshot();
    setInterval(fetchSnapshot, 4500);

    try {
      const socket = io();
      socket.on('connect', () => {
        socket.emit('watch-live-track', { token: TOKEN });
      });
      socket.on('live-track-update', applyState);
      socket.on('live-track-ended', (info) => {
        showEnded('Ride Ended Safely', (info && info.userName ? info.userName + ' stopped live sharing or arrived at destination.' : 'Live tracking ended.'));
      });
    } catch {}
  </script>
</body>
</html>`;
}

module.exports = {
  sampleRouteCoords,
  generateShareToken,
  formatSharePayload,
  updateActiveShareForUser,
  renderLiveTrackHtml
};

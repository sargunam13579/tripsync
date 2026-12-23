const { getDistanceKm } = require('./meetingPointAlgorithm');

const ROUTE_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ROUTE_CACHE = 120;
const routeCache = new Map();
const etaCache = new Map();

const UA = 'TripSyncApp/1.0 (https://tripsync-5z4z.onrender.com)';

function setBoundedCache(map, key, data, max = MAX_ROUTE_CACHE) {
  if (map.has(key)) map.delete(key);
  map.set(key, { ts: Date.now(), data });
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function getCached(map, key, ttlMs = ROUTE_CACHE_TTL_MS) {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts >= ttlMs) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.data;
}

/** Decode Valhalla precision-6 (1e6) encoded polyline into [lat, lng][] pairs. */
function decodePolyline6(encoded) {
  if (!encoded || typeof encoded !== 'string') return [];
  const coords = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = encoded.length;

  while (index < len) {
    let shift = 0;
    let result = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < len);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < len);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coords.push([lat / 1e6, lng / 1e6]);
  }
  return coords;
}

function mapValhallaManeuver(type) {
  const t = Number(type) || 0;
  switch (t) {
    case 1:
    case 2:
    case 3:
      return { maneuverType: 'depart', modifier: 'straight' };
    case 4:
    case 5:
    case 6:
      return { maneuverType: 'arrive', modifier: 'straight' };
    case 7:
    case 8:
      return { maneuverType: 'continue', modifier: 'straight' };
    case 9:
      return { maneuverType: 'turn', modifier: 'slight right' };
    case 10:
      return { maneuverType: 'turn', modifier: 'right' };
    case 11:
      return { maneuverType: 'turn', modifier: 'sharp right' };
    case 12:
    case 13:
      return { maneuverType: 'turn', modifier: 'uturn' };
    case 14:
      return { maneuverType: 'turn', modifier: 'sharp left' };
    case 15:
      return { maneuverType: 'turn', modifier: 'left' };
    case 16:
      return { maneuverType: 'turn', modifier: 'slight left' };
    case 18:
    case 20:
      return { maneuverType: 'fork', modifier: 'right' };
    case 19:
    case 21:
      return { maneuverType: 'fork', modifier: 'left' };
    case 22:
    case 23:
    case 24:
      return { maneuverType: 'merge', modifier: 'straight' };
    case 25:
    case 26:
    case 27:
      return { maneuverType: 'roundabout', modifier: 'right' };
    default:
      return { maneuverType: 'continue', modifier: 'straight' };
  }
}

function speedToColor(kmh, travelMode) {
  if (travelMode === 'walking') return '#0ea5e9';
  if (kmh >= 55) return '#3b82f6';
  if (kmh >= 35) return '#22c55e';
  if (kmh >= 18) return '#f59e0b';
  return '#ef4444';
}

function buildSpeedSegmentsFromValhalla(coords, maneuvers, travelMode) {
  if (coords.length < 2) return [];
  if (travelMode === 'walking') {
    return [{ positions: coords, color: '#0ea5e9' }];
  }
  const segments = [];
  for (const m of maneuvers) {
    const startIdx = Math.max(0, Math.min(coords.length - 1, Number(m.begin_shape_index) || 0));
    const endIdx = Math.max(startIdx, Math.min(coords.length - 1, Number(m.end_shape_index) || startIdx));
    if (endIdx <= startIdx) continue;
    const lenKm = Number(m.length) || 0;
    const timeSec = Math.max(1, Number(m.time) || 1);
    const kmh = (lenKm / timeSec) * 3600;
    const color = speedToColor(kmh, travelMode);
    const slice = coords.slice(startIdx, endIdx + 1);
    if (slice.length < 2) continue;
    const prev = segments[segments.length - 1];
    if (prev && prev.color === color) {
      prev.positions.push(...slice.slice(1));
    } else {
      segments.push({ positions: slice, color });
    }
  }
  return segments.length > 0 ? segments : [{ positions: coords, color: '#3b82f6' }];
}

function buildSpeedSegmentsFromOsrm(coords, legs, travelMode) {
  if (coords.length < 2) return [];
  if (travelMode === 'walking') {
    return [{ positions: coords, color: '#0ea5e9' }];
  }
  const speeds = [];
  if (Array.isArray(legs)) {
    for (const leg of legs) {
      if (Array.isArray(leg?.annotation?.speed)) {
        speeds.push(...leg.annotation.speed);
      }
    }
  }
  if (speeds.length === 0) {
    return [{ positions: coords, color: '#3b82f6' }];
  }
  const segments = [];
  let curColor = speedToColor((speeds[0] || 10) * 3.6, travelMode);
  let curPts = [coords[0]];
  const maxIdx = Math.min(coords.length - 1, speeds.length);
  for (let i = 1; i <= maxIdx; i++) {
    const color = speedToColor((speeds[i - 1] || 10) * 3.6, travelMode);
    if (color !== curColor && curPts.length >= 2) {
      segments.push({ positions: curPts, color: curColor });
      curPts = [coords[i - 1], coords[i]];
      curColor = color;
    } else {
      curPts.push(coords[i]);
    }
  }
  if (curPts.length >= 2) {
    segments.push({ positions: curPts, color: curColor });
  }
  return segments.length > 0 ? segments : [{ positions: coords, color: '#3b82f6' }];
}

function formatOsrmStep(step) {
  const m = step.maneuver || {};
  const type = m.type || 'continue';
  const mod = (m.modifier || '').replace(/_/g, ' ');
  const road = step.name || '';
  if (type === 'arrive') return road ? `Arrive at ${road}` : 'Arrive at your destination';
  if (type === 'depart') return road ? `Head on ${road}` : 'Depart';
  if (type === 'roundabout' || type === 'rotary') {
    const exit = m.exit ? `take exit ${m.exit}` : 'exit';
    return road ? `At roundabout, ${exit} onto ${road}` : `At roundabout, ${exit}`;
  }
  if (type === 'merge') return road ? `Merge ${mod} onto ${road}`.trim() : 'Merge';
  if (type === 'fork') return road ? `Keep ${mod} at fork onto ${road}`.trim() : `Keep ${mod} at fork`.trim();
  if (mod) return road ? `Turn ${mod} onto ${road}` : `Turn ${mod}`;
  return road ? `Continue on ${road}` : 'Continue straight';
}

function extractViaRoad(steps) {
  const distByRoad = new Map();
  for (const s of steps || []) {
    const r = String(s.roadName || '').trim();
    if (!r || r.length < 2) continue;
    distByRoad.set(r, (distByRoad.get(r) || 0) + (Number(s.distanceM) || 0));
  }
  let bestRoad = '';
  let bestDist = 0;
  for (const [road, dist] of distByRoad.entries()) {
    if (dist > bestDist) {
      bestDist = dist;
      bestRoad = road;
    }
  }
  return bestRoad.slice(0, 26);
}

/** Check if two routes share nearly identical path geometry so duplicate alternates are dropped. */
function areRoutesSimilar(a, b) {
  if (!a?.coords?.length || !b?.coords?.length) return false;
  const distRatio =
    Math.abs(a.distanceKm - b.distanceKm) / Math.max(0.5, Math.min(a.distanceKm, b.distanceKm));
  if (distRatio > 0.08) return false;

  const sampleFracs = [0.25, 0.5, 0.75];
  let maxGapKm = 0;
  for (const f of sampleFracs) {
    const pa = a.coords[Math.floor(f * (a.coords.length - 1))];
    const pb = b.coords[Math.floor(f * (b.coords.length - 1))];
    if (!pa || !pb) continue;
    const gap = getDistanceKm(pa[0], pa[1], pb[0], pb[1]);
    if (gap > maxGapKm) maxGapKm = gap;
  }
  const thresholdKm = Math.max(0.18, Math.min(a.distanceKm, b.distanceKm) * 0.035);
  return maxGapKm < thresholdKm;
}

function labelAndSortRoutes(rawRoutes, travelMode) {
  const deduped = [];
  const sorted = [...rawRoutes].sort((a, b) => a.durationMins - b.durationMins || a.distanceKm - b.distanceKm);
  for (const rt of sorted) {
    if (deduped.some((existing) => areRoutesSimilar(existing, rt))) continue;
    deduped.push(rt);
    if (deduped.length >= 3) break;
  }

  return deduped.map((rt, idx) => {
    let label;
    if (travelMode === 'transit' && rt.customLabel) {
      label = rt.customLabel;
    } else if (idx === 0) {
      label = rt.viaRoad ? `Fastest • ${rt.viaRoad}` : 'Fastest';
    } else {
      label = rt.viaRoad ? `via ${rt.viaRoad}` : `Alt ${idx + 1}`;
    }
    return {
      ...rt,
      index: idx,
      label
    };
  });
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      ...options,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        ...(options.headers || {})
      },
      signal: ctrl.signal
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchValhallaRoutes(waypoints, travelMode, avoidTolls, wantAlternates = true) {
  const costing =
    travelMode === 'walking' ? 'pedestrian' : travelMode === 'two_wheeler' ? 'motorcycle' : 'auto';
  const costing_options =
    costing === 'auto'
      ? { auto: { use_tolls: avoidTolls ? 0 : 1, use_highways: 1 } }
      : costing === 'motorcycle'
        ? { motorcycle: { use_tolls: 0.35, use_highways: 0.6, use_trails: 0.1 } }
        : { pedestrian: { walking_speed: 5.0, walkway_factor: 0.9 } };

  const body = {
    locations: waypoints.map((wp) => ({ lat: wp.lat, lon: wp.lng })),
    costing,
    costing_options,
    alternates: wantAlternates && waypoints.length === 2 ? 2 : 0,
    units: 'kilometers',
    directions_options: { language: 'en-US' }
  };

  const data = await fetchJsonWithTimeout(
    'https://valhalla1.openstreetmap.de/route',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    },
    8000
  );

  if (!data || !data.trip || !Array.isArray(data.trip.legs) || data.trip.legs.length === 0) {
    return [];
  }

  const trips = [data.trip];
  if (Array.isArray(data.alternates)) {
    for (const alt of data.alternates) {
      if (alt?.trip?.legs?.length) trips.push(alt.trip);
    }
  }

  const parsed = [];
  for (const trip of trips) {
    const coords = [];
    const steps = [];
    const rawManeuvers = [];

    for (const leg of trip.legs) {
      const legOffset = coords.length > 0 ? coords.length - 1 : 0;
      const legCoords = decodePolyline6(leg.shape);
      if (legCoords.length === 0) continue;
      if (coords.length === 0) {
        coords.push(...legCoords);
      } else {
        coords.push(...legCoords.slice(1));
      }

      if (Array.isArray(leg.maneuvers)) {
        for (const m of leg.maneuvers) {
          const bIdx = Math.min(coords.length - 1, legOffset + (Number(m.begin_shape_index) || 0));
          const eIdx = Math.min(coords.length - 1, legOffset + (Number(m.end_shape_index) || bIdx));
          const pt = coords[bIdx] || coords[0];
          const mapped = mapValhallaManeuver(m.type);
          const roadName = Array.isArray(m.street_names) && m.street_names.length > 0 ? m.street_names[0] : '';
          steps.push({
            instruction: String(m.instruction || 'Continue straight').trim(),
            roadName,
            maneuverType: mapped.maneuverType,
            modifier: mapped.modifier,
            lat: pt[0],
            lng: pt[1],
            distanceM: Math.round((Number(m.length) || 0) * 1000)
          });
          rawManeuvers.push({
            begin_shape_index: bIdx,
            end_shape_index: eIdx,
            length: Number(m.length) || 0,
            time: Number(m.time) || 1
          });
        }
      }
    }

    if (coords.length < 2) continue;
    const distanceKm = Math.round((Number(trip.summary?.length) || 0) * 10) / 10;
    const durationMins = Math.max(1, Math.round((Number(trip.summary?.time) || 60) / 60));
    const viaRoad = extractViaRoad(steps);

    parsed.push({
      coords,
      distanceKm,
      durationMins,
      steps,
      speedSegments: buildSpeedSegmentsFromValhalla(coords, rawManeuvers, travelMode),
      viaRoad,
      engine: 'valhalla',
      isTransit: false
    });
  }

  return parsed;
}

async function fetchOsrmRoutesFromHost(hostPath, waypoints, travelMode, avoidTolls, wantAlternates = true) {
  const coordsPath = waypoints.map((wp) => `${wp.lng},${wp.lat}`).join(';');
  const altParam = wantAlternates ? 'alternatives=3' : 'alternatives=false';
  const excludeParam = avoidTolls && travelMode === 'driving' ? '&exclude=toll' : '';
  const url = `${hostPath}/${coordsPath}?${altParam}&overview=full&geometries=geojson&steps=true&annotations=speed,duration,distance${excludeParam}`;

  const data = await fetchJsonWithTimeout(url, {}, 7500);
  if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
    return [];
  }

  const isBicycleHost = hostPath.includes('routed-bike');
  const parsed = [];
  for (const r of data.routes.slice(0, 3)) {
    const coords = (r.geometry?.coordinates || []).map((pt) => [pt[1], pt[0]]);
    if (coords.length < 2) continue;
    const distKm = Math.round(((Number(r.distance) || 0) / 1000) * 10) / 10;
    let durationMins = Math.max(1, Math.round((Number(r.duration) || 60) / 60));

    // Calibrate two_wheeler duration when falling back to bicycle routing graph (~38 km/h avg)
    if (travelMode === 'two_wheeler' && isBicycleHost) {
      durationMins = Math.max(1, Math.round((distKm / 38) * 60));
    } else if (travelMode === 'walking' && r.distance / Math.max(1, r.duration) > 2.2) {
      durationMins = Math.max(1, Math.round((distKm / 5.0) * 60));
    }

    const steps = [];
    if (Array.isArray(r.legs)) {
      for (const leg of r.legs) {
        for (const st of leg.steps || []) {
          const loc = st?.maneuver?.location;
          if (!Array.isArray(loc) || loc.length < 2) continue;
          steps.push({
            instruction: formatOsrmStep(st),
            roadName: st.name || '',
            maneuverType: st.maneuver?.type || 'continue',
            modifier: st.maneuver?.modifier || 'straight',
            lat: loc[1],
            lng: loc[0],
            distanceM: Math.round(Number(st.distance) || 0)
          });
        }
      }
    }

    parsed.push({
      coords,
      distanceKm: distKm,
      durationMins,
      steps,
      speedSegments: buildSpeedSegmentsFromOsrm(coords, r.legs, travelMode),
      viaRoad: extractViaRoad(steps),
      engine: hostPath.includes('routing.openstreetmap.de') ? 'fossgis-osrm' : 'osrm-demo',
      isTransit: false
    });
  }

  return parsed;
}

const FOSSGIS_HOSTS = {
  driving: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
  two_wheeler: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
  walking: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving'
};

async function queryOverpassTransit(lat, lng, radiusM) {
  const ql = `[out:json][timeout:8];(
    node["highway"="bus_stop"](around:${radiusM},${lat},${lng});
    node["amenity"="bus_station"](around:${radiusM},${lat},${lng});
    node["railway"~"^(station|halt|subway_entrance)$"](around:${radiusM},${lat},${lng});
    node["public_transport"="station"](around:${radiusM},${lat},${lng});
  );out 35;`;
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
  ];
  for (const ep of endpoints) {
    const data = await fetchJsonWithTimeout(
      ep,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(ql)}`
      },
      7500
    );
    if (data && Array.isArray(data.elements)) {
      return data.elements;
    }
  }
  return [];
}

async function findNearbyTransitStops(lat, lng, radiusM = 5000) {
  const els = await queryOverpassTransit(lat, lng, radiusM);
  return els
    .map((el) => {
      const tags = el.tags || {};
      if (!Number.isFinite(el.lat) || !Number.isFinite(el.lon)) return null;
      const transitType =
        tags.railway === 'subway_entrance' || tags.station === 'subway'
          ? 'metro'
          : tags.railway === 'station' || tags.railway === 'halt'
            ? 'rail'
            : 'bus';
      const name = tags['name:en'] || tags.name || (transitType === 'bus' ? 'Bus Stop' : 'Transit Station');
      const lines = tags.route_ref || tags.lines || tags.network || tags.operator || '';
      return {
        id: `tr-${el.id}`,
        name: String(name).trim(),
        transitType,
        lines: String(lines).trim(),
        lat: el.lat,
        lng: el.lon,
        distanceKm: Math.round(getDistanceKm(lat, lng, el.lat, el.lon) * 100) / 100
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 20);
}

async function fetchSingleWalkLeg(from, to) {
  const val = await fetchValhallaRoutes([from, to], 'walking', false, false);
  if (val.length > 0) return val[0];
  const foss = await fetchOsrmRoutesFromHost(FOSSGIS_HOSTS.walking, [from, to], 'walking', false, false);
  if (foss.length > 0) return foss[0];
  const distKm = Math.round(getDistanceKm(from.lat, from.lng, to.lat, to.lng) * 100) / 100;
  return {
    coords: [
      [from.lat, from.lng],
      [to.lat, to.lng]
    ],
    distanceKm: distKm,
    durationMins: Math.max(1, Math.round((distKm / 4.8) * 60)),
    steps: []
  };
}

async function computeTransitRoutes(waypoints) {
  const start = waypoints[0];
  const end = waypoints[waypoints.length - 1];
  const directKm = getDistanceKm(start.lat, start.lng, end.lat, end.lng);
  const searchRadius = directKm > 25 ? 12000 : 5000;

  const [origStops, destStops] = await Promise.all([
    findNearbyTransitStops(start.lat, start.lng, searchRadius),
    findNearbyTransitStops(end.lat, end.lng, searchRadius)
  ]);

  const combinedStops = [...origStops.slice(0, 6), ...destStops.slice(0, 6)];
  const routes = [];

  if (waypoints.length === 2) {
    // 1) Rail / Metro option
    const origRail = origStops.find((s) => s.transitType === 'rail' || s.transitType === 'metro');
    const destRail = destStops.find((s) => s.transitType === 'rail' || s.transitType === 'metro');
    if (origRail && destRail && origRail.id !== destRail.id) {
      const [w1, w2] = await Promise.all([
        fetchSingleWalkLeg(start, { lat: origRail.lat, lng: origRail.lng }),
        fetchSingleWalkLeg({ lat: destRail.lat, lng: destRail.lng }, end)
      ]);
      const railDistKm = getDistanceKm(origRail.lat, origRail.lng, destRail.lat, destRail.lng);
      const isMetro = origRail.transitType === 'metro' || destRail.transitType === 'metro';
      const railSpeed = isMetro ? 32 : 52;
      const railMins = Math.max(5, Math.round((railDistKm / railSpeed) * 60));
      const totalKm = Math.round((w1.distanceKm + railDistKm + w2.distanceKm) * 10) / 10;
      const coords = [...w1.coords, [origRail.lat, origRail.lng], [destRail.lat, destRail.lng], ...w2.coords];
      routes.push({
        coords,
        distanceKm: totalKm,
        durationMins: w1.durationMins + railMins + w2.durationMins,
        steps: [
          {
            instruction: `Walk ${Math.round(w1.distanceKm * 1000)}m to ${origRail.name}`,
            roadName: origRail.name,
            maneuverType: 'depart',
            modifier: 'straight',
            lat: origRail.lat,
            lng: origRail.lng,
            distanceM: Math.round(w1.distanceKm * 1000)
          },
          {
            instruction: `Take ${isMetro ? 'Metro' : 'Train'}${origRail.lines ? ` (${origRail.lines})` : ''} toward ${destRail.name} (est. corridor)`,
            roadName: destRail.name,
            maneuverType: 'continue',
            modifier: 'straight',
            lat: destRail.lat,
            lng: destRail.lng,
            distanceM: Math.round(railDistKm * 1000)
          },
          {
            instruction: `Walk ${Math.round(w2.distanceKm * 1000)}m to destination`,
            roadName: 'Destination',
            maneuverType: 'arrive',
            modifier: 'straight',
            lat: end.lat,
            lng: end.lng,
            distanceM: Math.round(w2.distanceKm * 1000)
          }
        ],
        speedSegments: [
          { positions: w1.coords, color: '#38bdf8' },
          {
            positions: [
              [origRail.lat, origRail.lng],
              [destRail.lat, destRail.lng]
            ],
            color: '#8b5cf6'
          },
          { positions: w2.coords, color: '#38bdf8' }
        ],
        viaRoad: origRail.name.slice(0, 18),
        customLabel: `${isMetro ? 'Metro' : 'Train'} • ${origRail.name.slice(0, 16)}`,
        engine: 'multi-modal-rail',
        isTransit: true,
        transitSummary: `Walk -> ${origRail.name} (${isMetro ? 'Metro' : 'Train'}) -> ${destRail.name}`
      });
    }

    // 2) Bus / Road Transit option
    const origBus = origStops.find((s) => s.transitType === 'bus');
    const destBus = destStops.find((s) => s.transitType === 'bus');
    if (origBus && destBus && origBus.id !== destBus.id) {
      const [w1, busRoadArr, w2] = await Promise.all([
        fetchSingleWalkLeg(start, { lat: origBus.lat, lng: origBus.lng }),
        fetchValhallaRoutes(
          [
            { lat: origBus.lat, lng: origBus.lng },
            { lat: destBus.lat, lng: destBus.lng }
          ],
          'driving',
          false,
          false
        ),
        fetchSingleWalkLeg({ lat: destBus.lat, lng: destBus.lng }, end)
      ]);
      const busRoad = busRoadArr[0];
      const busCoords = busRoad
        ? busRoad.coords
        : [
            [origBus.lat, origBus.lng],
            [destBus.lat, destBus.lng]
          ];
      const busDistKm = busRoad ? busRoad.distanceKm : getDistanceKm(origBus.lat, origBus.lng, destBus.lat, destBus.lng);
      const busMins = Math.max(5, Math.round((busDistKm / 26) * 60) + 5);
      const totalKm = Math.round((w1.distanceKm + busDistKm + w2.distanceKm) * 10) / 10;
      const coords = [...w1.coords, ...busCoords, ...w2.coords];

      routes.push({
        coords,
        distanceKm: totalKm,
        durationMins: w1.durationMins + busMins + w2.durationMins,
        steps: [
          {
            instruction: `Walk ${Math.round(w1.distanceKm * 1000)}m to ${origBus.name}`,
            roadName: origBus.name,
            maneuverType: 'depart',
            modifier: 'straight',
            lat: origBus.lat,
            lng: origBus.lng,
            distanceM: Math.round(w1.distanceKm * 1000)
          },
          {
            instruction: `Take Bus${origBus.lines ? ` (${origBus.lines})` : ''} toward ${destBus.name}`,
            roadName: destBus.name,
            maneuverType: 'continue',
            modifier: 'straight',
            lat: destBus.lat,
            lng: destBus.lng,
            distanceM: Math.round(busDistKm * 1000)
          },
          {
            instruction: `Walk ${Math.round(w2.distanceKm * 1000)}m to destination`,
            roadName: 'Destination',
            maneuverType: 'arrive',
            modifier: 'straight',
            lat: end.lat,
            lng: end.lng,
            distanceM: Math.round(w2.distanceKm * 1000)
          }
        ],
        speedSegments: [
          { positions: w1.coords, color: '#38bdf8' },
          { positions: busCoords, color: '#a855f7' },
          { positions: w2.coords, color: '#38bdf8' }
        ],
        viaRoad: origBus.name.slice(0, 18),
        customLabel: `Bus • ${origBus.name.slice(0, 16)}`,
        engine: 'multi-modal-bus',
        isTransit: true,
        transitSummary: `Walk -> ${origBus.name} (Bus) -> ${destBus.name}`
      });
    }
  }

  // Fallback road-based transit estimate if no matching transit stops exist
  if (routes.length === 0) {
    const roadRoutes = await computeRoadRoutes(waypoints, 'driving', false);
    for (const r of roadRoutes.routes.slice(0, 2)) {
      routes.push({
        ...r,
        durationMins: Math.max(5, Math.round((r.distanceKm / 28) * 60) + 8),
        speedSegments: [{ positions: r.coords, color: '#8b5cf6' }],
        customLabel: r.viaRoad ? `Transit (est.) • ${r.viaRoad}` : 'Transit (est.)',
        isTransit: true,
        transitSummary: 'Estimated transit route via main roads (live schedule unavailable)'
      });
    }
  }

  return {
    routes: labelAndSortRoutes(routes, 'transit'),
    transitStops: combinedStops,
    engine: routes[0]?.engine || 'transit-fallback'
  };
}

async function computeRoadRoutes(waypoints, travelMode, avoidTolls) {
  const mode = travelMode === 'walking' ? 'walking' : travelMode === 'two_wheeler' ? 'two_wheeler' : 'driving';
  let collected = [];

  // 1) Primary: Valhalla (true auto / motorcycle / pedestrian profiles + alternates)
  const valRoutes = await fetchValhallaRoutes(waypoints, mode, avoidTolls, true);
  collected.push(...valRoutes);

  // 2) Secondary: FOSSGIS dedicated per-mode OSRM (failover OR extra distinct alternates on 2-point trips)
  const fossHost = FOSSGIS_HOSTS[mode] || FOSSGIS_HOSTS.driving;
  if (collected.length === 0 || (collected.length === 1 && waypoints.length === 2)) {
    const fossRoutes = await fetchOsrmRoutesFromHost(fossHost, waypoints, mode, avoidTolls, true);
    collected.push(...fossRoutes);
  }

  // 3) Tertiary fallback: OSRM public demo server
  if (collected.length === 0) {
    const demoRoutes = await fetchOsrmRoutesFromHost(
      'https://router.project-osrm.org/route/v1/driving',
      waypoints,
      mode,
      avoidTolls,
      true
    );
    collected.push(...demoRoutes);
  }

  const labeled = labelAndSortRoutes(collected, mode);
  return {
    routes: labeled,
    transitStops: [],
    engine: labeled[0]?.engine || 'none'
  };
}

function buildCacheKey(waypoints, travelMode, avoidTolls) {
  const pts = waypoints.map((w) => `${Number(w.lat).toFixed(4)},${Number(w.lng).toFixed(4)}`).join('|');
  return `${travelMode}|${avoidTolls ? 1 : 0}|${pts}`;
}

async function computeRoutes({ waypoints, travelMode = 'driving', avoidTolls = false }) {
  const cacheKey = buildCacheKey(waypoints, travelMode, avoidTolls);
  const cached = getCached(routeCache, cacheKey);
  if (cached) return cached;

  const result =
    travelMode === 'transit'
      ? await computeTransitRoutes(waypoints)
      : await computeRoadRoutes(waypoints, travelMode, avoidTolls);

  if (result.routes && result.routes.length > 0) {
    setBoundedCache(routeCache, cacheKey, result);
  }
  return result;
}

async function fetchQuickModeEta(waypoints, mode, avoidTolls) {
  const val = await fetchValhallaRoutes(waypoints, mode, avoidTolls, false);
  if (val.length > 0) {
    return { durationMins: val[0].durationMins, distanceKm: val[0].distanceKm };
  }
  const foss = await fetchOsrmRoutesFromHost(FOSSGIS_HOSTS[mode], waypoints, mode, avoidTolls, false);
  if (foss.length > 0) {
    return { durationMins: foss[0].durationMins, distanceKm: foss[0].distanceKm };
  }
  return null;
}

async function computeModeEtas({ waypoints, avoidTolls = false }) {
  const cacheKey = buildCacheKey(waypoints, 'etas', avoidTolls);
  const cached = getCached(etaCache, cacheKey);
  if (cached) return cached;

  const [drive, bike, walk] = await Promise.all([
    fetchQuickModeEta(waypoints, 'driving', avoidTolls),
    fetchQuickModeEta(waypoints, 'two_wheeler', false),
    fetchQuickModeEta(waypoints, 'walking', false)
  ]);

  const refKm = drive?.distanceKm || bike?.distanceKm || walk?.distanceKm || null;
  const etas = {
    driving: drive?.durationMins ?? undefined,
    two_wheeler: bike?.durationMins ?? undefined,
    walking: walk?.durationMins ?? undefined,
    transit: refKm != null ? Math.max(5, Math.round((refKm / 30) * 60) + 8) : undefined
  };

  setBoundedCache(etaCache, cacheKey, etas);
  return etas;
}

module.exports = {
  computeRoutes,
  computeModeEtas,
  findNearbyTransitStops
};

const express = require('express');
const db = require('../database/db');
const { getDistanceKm } = require('../services/meetingPointAlgorithm');
const { runSmartSearch } = require('../services/smartSearchEngine');
const { computeRoutes, computeModeEtas } = require('../services/routingEngine');

const router = express.Router();

// Mock / Seed POI places database for high speed response & offline resilience
const SEED_PLACES = [
  {
    id: 'p-1',
    name: 'Taj Fishermans Cove Resort & Spa',
    category: 'stay',
    subcategory: 'resort',
    lat: 12.7936,
    lng: 80.2520,
    address: 'Covelong Beach, ECR, Chennai',
    rating: 4.8,
    price_level: 4,
    opening_hours: '24 Hours',
    phone: '+91 44 6741 3333',
    amenities: JSON.stringify(['Swimming Pool', 'Free WiFi', 'Beach Access', 'Valet Parking', 'Restaurant'])
  },
  {
    id: 'p-2',
    name: 'Sangeetha Pure Veg Restaurant',
    category: 'food',
    subcategory: 'vegetarian',
    lat: 12.8251,
    lng: 80.0450,
    address: 'GST Road Highway Rest Plaza, Chengalpattu',
    rating: 4.5,
    price_level: 2,
    opening_hours: '06:00 AM - 11:00 PM',
    phone: '+91 44 2742 5500',
    amenities: JSON.stringify(['AC Dining', 'Clean Restrooms', 'Parking', 'Takeaway'])
  },
  {
    id: 'p-3',
    name: 'Indian Oil Highway Fuel Station & EV Supercharger',
    category: 'essential',
    subcategory: 'petrol_ev',
    lat: 12.6950,
    lng: 79.9760,
    address: 'NH 45, Tindivanam Bypass',
    rating: 4.6,
    price_level: 1,
    opening_hours: '24/7',
    phone: '+91 1800 2333 555',
    amenities: JSON.stringify(['Petrol & Diesel', '60kW DC EV Fast Charger', 'Air & Nitrogen', '24/7 Mart', 'Restrooms'])
  },
  {
    id: 'p-4',
    name: 'Mahabalipuram Shore Temple & Park',
    category: 'entertainment',
    subcategory: 'tourist_attraction',
    lat: 12.6167,
    lng: 80.1917,
    address: 'Beach Road, Mahabalipuram',
    rating: 4.7,
    price_level: 1,
    opening_hours: '06:00 AM - 06:00 PM',
    phone: '+91 44 2744 2227',
    amenities: JSON.stringify(['Ticket Counter', 'Guided Tours', 'Parking', 'Photography Allowed'])
  },
  {
    id: 'p-5',
    name: 'Apollo Speciality Hospital Highway Center',
    category: 'essential',
    subcategory: 'hospital',
    lat: 12.8400,
    lng: 80.0600,
    address: 'Grand Southern Trunk Rd, GST Corridor',
    rating: 4.9,
    price_level: 3,
    opening_hours: '24/7 Emergency',
    phone: '+91 1066 / +91 44 2829 0200',
    amenities: JSON.stringify(['24/7 Emergency ICU', 'Ambulance', 'Pharmacy', 'Trauma Care'])
  },
  {
    id: 'p-6',
    name: 'Café des Arts',
    category: 'food',
    subcategory: 'cafe',
    lat: 11.9333,
    lng: 79.8333,
    address: 'Suffren Street, White Town, Pondicherry',
    rating: 4.6,
    price_level: 2,
    opening_hours: '08:30 AM - 07:00 PM',
    phone: '+91 99944 45678',
    amenities: JSON.stringify(['French Bakery', 'Outdoor Seating', 'Free WiFi', 'Pet Friendly'])
  }
];

// Initialize places in DB
function seedPlaces() {
  const count = db.prepare('SELECT COUNT(*) as cnt FROM places').get().cnt;
  if (count === 0) {
    const stmt = db.prepare(`
      INSERT INTO places (id, name, category, subcategory, lat, lng, address, rating, price_level, opening_hours, phone, amenities)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    SEED_PLACES.forEach(p => {
      stmt.run(p.id, p.name, p.category, p.subcategory, p.lat, p.lng, p.address, p.rating, p.price_level, p.opening_hours, p.phone, p.amenities);
    });
  }
}
seedPlaces();

// Search Places by category / query / location radius
router.get('/search', (req, res) => {
  try {
    const { category, subcategory, lat, lng, radiusKm = 50, q } = req.query;
    let query = 'SELECT * FROM places WHERE 1=1';
    const params = [];

    if (category) {
      query += ' AND category = ?';
      params.push(category);
    }
    if (subcategory) {
      query += ' AND subcategory = ?';
      params.push(subcategory);
    }
    if (q) {
      query += ' AND (name LIKE ? OR address LIKE ?)';
      params.push(`%${q}%`, `%${q}%`);
    }

    let places = db.prepare(query).all(...params);

    // Calculate distance if lat/lng provided
    if (lat && lng) {
      const userLat = parseFloat(lat);
      const userLng = parseFloat(lng);
      places = places.map(p => ({
        ...p,
        distanceKm: Math.round(getDistanceKm(userLat, userLng, p.lat, p.lng) * 10) / 10,
        amenities: JSON.parse(p.amenities || '[]')
      })).filter(p => p.distanceKm <= parseFloat(radiusKm));

      places.sort((a, b) => a.distanceKm - b.distanceKm);
    } else {
      places = places.map(p => ({
        ...p,
        amenities: JSON.parse(p.amenities || '[]')
      }));
    }

    res.json({ places });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Places Along Route (Buffer Search)
router.post('/along-route', (req, res) => {
  try {
    const { routePoints = [], maxBufferKm = 10, category } = req.body;
    let places = db.prepare(category ? 'SELECT * FROM places WHERE category = ?' : 'SELECT * FROM places').all(category ? [category] : []);

    // Filter places within maxBufferKm of any route point
    const alongRoute = places.filter(place => {
      return routePoints.some(pt => getDistanceKm(pt.lat, pt.lng, place.lat, place.lng) <= maxBufferKm);
    }).map(p => ({
      ...p,
      amenities: JSON.parse(p.amenities || '[]')
    }));

    res.json({
      totalFound: alongRoute.length,
      places: alongRoute
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// In-memory Overpass cache (5 min TTL) to prevent rate-limiting
const overpassCache = new Map();

async function queryOverpass(qlQuery) {
  const cached = overpassCache.get(qlQuery);
  if (cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    return cached.data;
  }

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter'
  ];

  for (const endpoint of endpoints) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8500);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(qlQuery)}`,
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const json = await res.json();
      if (json && Array.isArray(json.elements)) {
        overpassCache.set(qlQuery, { ts: Date.now(), data: json.elements });
        if (overpassCache.size > 80) {
          const oldestKey = overpassCache.keys().next().value;
          overpassCache.delete(oldestKey);
        }
        return json.elements;
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

function mapOsmTagsToPlace(el, centerLat, centerLng, requestedCat) {
  const tags = el.tags || {};
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const rawAmenity = tags.amenity || tags.tourism || tags.highway || tags.barrier || requestedCat || 'place';
  let category = requestedCat || 'sights';
  if (/restaurant|cafe|fast_food|food_court|bakery|ice_cream/.test(rawAmenity)) category = 'food';
  else if (/fuel|charging_station/.test(rawAmenity)) category = 'fuel';
  else if (/hotel|guest_house|resort|hostel|motel/.test(rawAmenity)) category = 'stay';
  else if (/hospital|clinic|pharmacy|doctors/.test(rawAmenity)) category = 'hospital';
  else if (/atm|bank/.test(rawAmenity)) category = 'atm';
  else if (/traffic_signals|toll_booth/.test(rawAmenity)) category = 'signals';

  const name =
    tags.name ||
    tags['name:en'] ||
    tags.brand ||
    tags.operator ||
    (category === 'signals'
      ? tags.barrier === 'toll_booth'
        ? 'Highway Toll Plaza'
        : 'Traffic Signal'
      : null);
  if (!name) return null;

  const addressParts = [
    tags['addr:housenumber'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village']
  ].filter(Boolean);

  const amenities = [];
  if (tags.cuisine) amenities.push(`Cuisine: ${tags.cuisine}`);
  if (tags.brand && tags.brand !== name) amenities.push(tags.brand);
  if (tags.internet_access === 'wlan' || tags.internet_access === 'yes') amenities.push('Free WiFi');
  if (tags.wheelchair === 'yes') amenities.push('Wheelchair Access');
  if (tags.takeaway === 'yes') amenities.push('Takeaway');
  if (tags['fuel:octane_95'] || tags['fuel:diesel']) amenities.push('Petrol/Diesel');
  if (tags['socket:type2'] || rawAmenity === 'charging_station') amenities.push('EV Charging');

  const aboutTags = extractRealAboutTags(tags);

  const placeId = `osm-${el.type}-${el.id}`;
  let avgRating = null;
  let reviewCount = 0;
  try {
    const revStats = db
      .prepare('SELECT AVG(rating) as avgRating, COUNT(*) as cnt FROM place_reviews WHERE place_id = ?')
      .get(placeId);
    if (revStats && revStats.cnt > 0) {
      avgRating = Math.round(revStats.avgRating * 10) / 10;
      reviewCount = revStats.cnt;
    }
  } catch {}

  return {
    id: placeId,
    name,
    category,
    subcategory: rawAmenity,
    lat,
    lng,
    address: addressParts.join(', ') || tags['addr:full'] || '',
    opening_hours: tags.opening_hours || undefined,
    phone: tags.phone || tags['contact:phone'] || tags['contact:mobile'] || undefined,
    website: tags.website || tags['contact:website'] || undefined,
    rating: avgRating,
    reviewCount,
    price_level: null,
    amenities,
    aboutTags,
    distanceKm: Math.round(getDistanceKm(centerLat, centerLng, lat, lng) * 10) / 10
  };
}

function extractRealAboutTags(tags = {}) {
  const out = [];
  const pushIf = (key, val) => {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      out.push({ key, value: String(val).trim() });
    }
  };
  if (tags.population !== undefined && tags.population !== null && String(tags.population).trim() !== '') {
    const rawPop = String(tags.population).replace(/,/g, '').trim();
    const numPop = Number(rawPop);
    pushIf('Population', Number.isFinite(numPop) && numPop > 0 ? numPop.toLocaleString('en-IN') : String(tags.population).trim());
  }
  if (tags.ele !== undefined && tags.ele !== null && String(tags.ele).trim() !== '') {
    const rawEle = String(tags.ele).trim();
    pushIf('Elevation', /^\d+(\.\d+)?$/.test(rawEle) ? `${rawEle} m` : rawEle);
  }
  pushIf('Postal Code', tags.postal_code || tags['addr:postcode']);
  pushIf('Email', tags.email || tags['contact:email']);
  pushIf('Cuisine', tags.cuisine);
  pushIf('Wheelchair', tags.wheelchair);
  pushIf('Air Conditioning', tags.air_conditioning);
  pushIf('Outdoor Seating', tags.outdoor_seating);
  pushIf('Operator', tags.operator);
  pushIf('Brand', tags.brand);
  pushIf('Description', tags.description);
  pushIf('Internet / WiFi', tags.internet_access);
  pushIf('Takeaway', tags.takeaway);
  pushIf('Parking', tags.parking);
  return out;
}

// Reusable Overpass category POI fetcher used by /osm-nearby and /smart-search
async function fetchOsmCategoryNearby(lat, lng, category = 'all', radius = 3500) {
  const filterMap = {
    food: `nwr["amenity"~"^(restaurant|cafe|fast_food|food_court|bakery)$"](around:${radius},${lat},${lng});`,
    fuel: `nwr["amenity"~"^(fuel|charging_station)$"](around:${radius},${lat},${lng});`,
    stay: `nwr["tourism"~"^(hotel|guest_house|resort|hostel|motel)$"](around:${radius},${lat},${lng});`,
    hospital: `nwr["amenity"~"^(hospital|clinic|pharmacy)$"](around:${radius},${lat},${lng});`,
    atm: `nwr["amenity"~"^(atm|bank)$"](around:${radius},${lat},${lng});`,
    sights: `nwr["tourism"~"^(attraction|viewpoint|museum|monument)$"](around:${radius},${lat},${lng});`,
    signals: `node["highway"="traffic_signals"](around:${radius},${lat},${lng});node["barrier"="toll_booth"](around:${radius},${lat},${lng});`,
    all: `nwr["amenity"~"^(restaurant|cafe|fuel|charging_station|hospital|pharmacy|bank)$"](around:${radius},${lat},${lng});nwr["tourism"~"^(hotel|attraction|viewpoint)$"](around:${radius},${lat},${lng});`
  };

  const bodyFilter = filterMap[category] || filterMap.all;
  const ql = `[out:json][timeout:10];(${bodyFilter});out center 45;`;
  const elements = await queryOverpass(ql);

  let places = [];
  if (Array.isArray(elements)) {
    const seen = new Set();
    places = elements
      .map((el) => mapOsmTagsToPlace(el, lat, lng, category))
      .filter((p) => {
        if (!p) return false;
        const key = `${p.name.toLowerCase()}-${p.lat.toFixed(4)}-${p.lng.toFixed(4)}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => (a.distanceKm || 0) - (b.distanceKm || 0))
      .slice(0, 40);
  }

  return { places, source: elements ? 'openstreetmap' : 'local_fallback' };
}

// Live OpenStreetMap Places (Shops, Fuel, Hospitals, Food, Stays, Traffic Signals/Tolls)
router.get('/osm-nearby', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    const category = String(req.query.category || 'all').toLowerCase();
    const radius = Math.min(10000, Math.max(500, parseInt(req.query.radius, 10) || 3500));

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid lat and lng are required.' });
    }

    let { places, source } = await fetchOsmCategoryNearby(lat, lng, category, radius);

    if (places.length === 0) {
      // Fallback to local DB places within 60km
      const dbPlaces = db.prepare('SELECT * FROM places').all();
      places = dbPlaces
        .map((p) => ({
          ...p,
          amenities: JSON.parse(p.amenities || '[]'),
          distanceKm: Math.round(getDistanceKm(lat, lng, p.lat, p.lng) * 10) / 10
        }))
        .filter((p) => p.distanceKm <= 60)
        .sort((a, b) => a.distanceKm - b.distanceKm);
    }

    res.json({ places, source });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Unified Smart Search (NLP + Fuzzy/Levenshtein + Tamil Transliteration + Trigram Index + Spatial Proximity + OSM Proxy)
router.get('/smart-search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.json({ results: [], correctedQuery: '', parsedIntent: null });
    }
    const lat = req.query.lat !== undefined ? parseFloat(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? parseFloat(req.query.lng) : undefined;

    const payload = await runSmartSearch({
      query: q,
      lat,
      lng,
      db,
      fetchOsmCategoryNearby: async (aLat, aLng, cat, rad) => {
        const resObj = await fetchOsmCategoryNearby(aLat, aLng, cat, rad);
        return resObj.places || [];
      }
    });

    res.json(payload);
  } catch (err) {
    console.error('Smart search error:', err);
    res.status(500).json({ error: err.message, results: [] });
  }
});

// Real 2.5D/3D Building Footprints & Heights around viewport center
router.get('/osm-buildings', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    const radius = Math.min(700, Math.max(200, parseInt(req.query.radius, 10) || 450));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid lat and lng required.' });
    }

    const ql = `[out:json][timeout:10];way["building"](around:${radius},${lat},${lng});out geom 85;`;
    const elements = await queryOverpass(ql);
    const buildings = (elements || [])
      .filter((el) => Array.isArray(el.geometry) && el.geometry.length >= 3)
      .slice(0, 80)
      .map((el) => {
        const tags = el.tags || {};
        const parsedH = parseFloat(tags.height);
        const parsedLevels = parseFloat(tags['building:levels']);
        const heightM = Number.isFinite(parsedH)
          ? parsedH
          : Number.isFinite(parsedLevels)
            ? parsedLevels * 3.4
            : 9;
        return {
          id: String(el.id),
          name: tags.name || tags.building || 'Building',
          heightM: Math.min(120, Math.max(5, heightM)),
          coords: el.geometry.map((pt) => [pt.lat, pt.lon])
        };
      });

    res.json({ buildings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Public Transit Stops (Bus, Metro/Subway, Railway Stations) near coordinate
router.get('/transit-nearby', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    const radius = Math.min(12000, Math.max(1000, parseInt(req.query.radius, 10) || 4000));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid lat and lng required.' });
    }

    const ql = `[out:json][timeout:10];(
      node["highway"="bus_stop"](around:${radius},${lat},${lng});
      node["amenity"="bus_station"](around:${radius},${lat},${lng});
      node["railway"~"^(station|halt|subway_entrance)$"](around:${radius},${lat},${lng});
      node["public_transport"="station"](around:${radius},${lat},${lng});
    );out 35;`;

    const elements = await queryOverpass(ql);
    const stops = (elements || [])
      .map((el) => {
        const tags = el.tags || {};
        const sLat = el.lat;
        const sLng = el.lon;
        if (!Number.isFinite(sLat) || !Number.isFinite(sLng)) return null;
        const transitType =
          tags.railway === 'subway_entrance' || tags.station === 'subway'
            ? 'metro'
            : tags.railway === 'station' || tags.railway === 'halt'
              ? 'rail'
              : 'bus';
        const name = tags.name || tags['name:en'] || (transitType === 'bus' ? 'Bus Stop' : 'Transit Station');
        const lines = tags.route_ref || tags.lines || tags.network || tags.operator || '';
        return {
          id: `tr-${el.id}`,
          name,
          transitType,
          lines,
          lat: sLat,
          lng: sLng,
          distanceKm: Math.round(getDistanceKm(lat, lng, sLat, sLng) * 100) / 100
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 20);

    res.json({ stops });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Multi-Engine, Multi-Mode Real Routing (Valhalla auto/motorcycle/pedestrian + FOSSGIS OSRM + Multi-Modal Transit)
router.post('/route', async (req, res) => {
  try {
    const { waypoints, travelMode = 'driving', avoidTolls = false } = req.body || {};
    if (!Array.isArray(waypoints) || waypoints.length < 2) {
      return res.status(400).json({ error: 'At least 2 waypoints are required.', routes: [] });
    }
    const cleanWaypoints = waypoints
      .map((wp) => ({ lat: parseFloat(wp?.lat), lng: parseFloat(wp?.lng) }))
      .filter((wp) => Number.isFinite(wp.lat) && Number.isFinite(wp.lng));
    if (cleanWaypoints.length < 2) {
      return res.status(400).json({ error: 'Valid lat/lng waypoints are required.', routes: [] });
    }
    const allowedModes = ['driving', 'two_wheeler', 'walking', 'transit'];
    const mode = allowedModes.includes(travelMode) ? travelMode : 'driving';
    const result = await computeRoutes({
      waypoints: cleanWaypoints,
      travelMode: mode,
      avoidTolls: Boolean(avoidTolls)
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message, routes: [] });
  }
});

// Real Per-Mode ETA Preview (Car / Motorcycle / Walk / Transit)
router.post('/route-etas', async (req, res) => {
  try {
    const { waypoints, avoidTolls = false } = req.body || {};
    if (!Array.isArray(waypoints) || waypoints.length < 2) {
      return res.status(400).json({ error: 'At least 2 waypoints are required.', etas: {} });
    }
    const cleanWaypoints = waypoints
      .map((wp) => ({ lat: parseFloat(wp?.lat), lng: parseFloat(wp?.lng) }))
      .filter((wp) => Number.isFinite(wp.lat) && Number.isFinite(wp.lng));
    if (cleanWaypoints.length < 2) {
      return res.status(400).json({ error: 'Valid lat/lng waypoints are required.', etas: {} });
    }
    const etas = await computeModeEtas({
      waypoints: cleanWaypoints,
      avoidTolls: Boolean(avoidTolls)
    });
    res.json({ etas });
  } catch (err) {
    res.status(500).json({ error: err.message, etas: {} });
  }
});

// In-memory Wikipedia summary cache (30 min TTL for hits, 10 min TTL for misses)
const wikiCache = new Map();
const WIKI_MAX_CACHE = 120;
const WIKI_HIT_TTL_MS = 30 * 60 * 1000;
const WIKI_MISS_TTL_MS = 10 * 60 * 1000;
const WIKI_UA = 'TripSyncApp/1.0 (https://tripsync-5z4z.onrender.com)';

function setWikiCache(key, data) {
  if (wikiCache.has(key)) wikiCache.delete(key);
  wikiCache.set(key, { ts: Date.now(), data });
  if (wikiCache.size > WIKI_MAX_CACHE) {
    const oldest = wikiCache.keys().next().value;
    if (oldest !== undefined) wikiCache.delete(oldest);
  }
}

async function fetchWikiRestSummary(title) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3500);
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanTitle.replace(/\s+/g, '_'))}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
      signal: ctrl.signal
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const json = await resp.json();
    if (!json || json.type !== 'standard' || typeof json.extract !== 'string' || json.extract.trim().length <= 20) {
      return null;
    }
    return {
      extract: json.extract.trim(),
      description: typeof json.description === 'string' && json.description.trim() ? json.description.trim() : undefined,
      thumbnailUrl: json.thumbnail?.source || undefined,
      originalImageUrl: json.originalimage?.source || json.thumbnail?.source || undefined,
      articleUrl: json.content_urls?.mobile?.page || json.content_urls?.desktop?.page || undefined
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchWikipediaSummary(placeName, contextHint = '', osmWikipediaTag = '') {
  const nameClean = String(placeName || '').trim();
  if (!nameClean || /^dropped pin/i.test(nameClean) || nameClean.length < 2) return null;

  const cacheKey = `${nameClean.toLowerCase()}|${String(contextHint || '').toLowerCase()}|${String(osmWikipediaTag || '').toLowerCase()}`;
  const cached = wikiCache.get(cacheKey);
  if (cached) {
    const ttl = cached.data ? WIKI_HIT_TTL_MS : WIKI_MISS_TTL_MS;
    if (Date.now() - cached.ts < ttl) {
      return cached.data;
    }
  }

  let result = null;

  // 1. Exact OSM wikipedia tag (English)
  const rawTag = String(osmWikipediaTag || '').trim();
  if (rawTag && (/^en:/i.test(rawTag) || !/^[a-z]{2,3}:/i.test(rawTag))) {
    const tagTitle = rawTag.replace(/^en:/i, '').trim();
    if (tagTitle) {
      result = await fetchWikiRestSummary(tagTitle);
    }
  }

  // 2. Direct page title lookup
  if (!result) {
    result = await fetchWikiRestSummary(nameClean);
  }

  // 3. Fallback search with strict title match so unrelated articles never attach
  if (!result) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    try {
      const srQuery = contextHint ? `${nameClean} ${contextHint}` : nameClean;
      const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(srQuery)}&format=json&srlimit=2`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
        signal: ctrl.signal
      });
      clearTimeout(timer);
      if (resp.ok) {
        const json = await resp.json();
        const hits = Array.isArray(json?.query?.search) ? json.query.search : [];
        const nameLower = nameClean.toLowerCase();
        const matchedHit = hits.find((h) => {
          const hitTitle = String(h?.title || '').trim().toLowerCase();
          return hitTitle && (hitTitle.includes(nameLower) || nameLower.includes(hitTitle));
        });
        if (matchedHit?.title) {
          result = await fetchWikiRestSummary(matchedHit.title);
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  setWikiCache(cacheKey, result);
  return result;
}

function attachRealDbState(place, userId) {
  try {
    const revStats = db
      .prepare('SELECT AVG(rating) as avgRating, COUNT(*) as cnt FROM place_reviews WHERE place_id = ?')
      .get(place.id);
    if (revStats && revStats.cnt > 0) {
      place.rating = Math.round(revStats.avgRating * 10) / 10;
      place.reviewCount = revStats.cnt;
    } else {
      place.rating = null;
      place.reviewCount = 0;
    }
    const updStats = db.prepare('SELECT COUNT(*) as cnt FROM place_updates WHERE place_id = ?').get(place.id);
    place.updatesCount = updStats?.cnt || 0;
    const phoStats = db.prepare('SELECT COUNT(*) as cnt FROM place_photos WHERE place_id = ?').get(place.id);
    place.photosCount = phoStats?.cnt || 0;

    if (userId) {
      const pinRow = db
        .prepare('SELECT is_saved, custom_label FROM user_place_pins WHERE user_id = ? AND place_id = ?')
        .get(userId, place.id);
      place.isSaved = Boolean(pinRow?.is_saved);
      place.customLabel = pinRow?.custom_label || '';
    }
  } catch {}
  return place;
}

// In-memory GeoJSON boundary polygon cache (60 min TTL for hits, 15 min for misses)
const boundaryCache = new Map();
const BOUNDARY_MAX_CACHE = 120;
const BOUNDARY_HIT_TTL_MS = 60 * 60 * 1000;
const BOUNDARY_MISS_TTL_MS = 15 * 60 * 1000;

function setBoundaryCache(key, data) {
  if (boundaryCache.has(key)) boundaryCache.delete(key);
  boundaryCache.set(key, { ts: Date.now(), data });
  if (boundaryCache.size > BOUNDARY_MAX_CACHE) {
    const oldest = boundaryCache.keys().next().value;
    if (oldest !== undefined) boundaryCache.delete(oldest);
  }
}

function downsampleRingLatLng(rawRing, maxPoints = 260) {
  if (!Array.isArray(rawRing) || rawRing.length < 3) return null;
  const converted = [];
  for (const pt of rawRing) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      converted.push([lat, lon]);
    }
  }
  if (converted.length < 3) return null;

  if (converted.length <= maxPoints) {
    return converted;
  }

  const stride = Math.ceil(converted.length / maxPoints);
  const sampled = [];
  for (let i = 0; i < converted.length; i += stride) {
    sampled.push(converted[i]);
  }
  const last = converted[converted.length - 1];
  const tail = sampled[sampled.length - 1];
  if (!tail || tail[0] !== last[0] || tail[1] !== last[1]) {
    sampled.push(last);
  }
  return sampled.length >= 3 ? sampled : null;
}

function extractBoundaryPolygonsFromGeoJson(geojson) {
  if (!geojson || typeof geojson !== 'object') return null;
  const { type, coordinates } = geojson;
  if (!Array.isArray(coordinates)) return null;

  let rawRings = [];
  if (type === 'Polygon' && Array.isArray(coordinates[0])) {
    rawRings = [coordinates[0]];
  } else if (type === 'MultiPolygon') {
    rawRings = coordinates
      .filter((poly) => Array.isArray(poly) && Array.isArray(poly[0]))
      .map((poly) => poly[0])
      .sort((a, b) => b.length - a.length)
      .slice(0, 8);
  } else {
    return null;
  }

  const polygons = [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const ring of rawRings) {
    const clean = downsampleRingLatLng(ring, 260);
    if (!clean) continue;
    polygons.push(clean);
    for (const [lat, lng] of clean) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }

  if (
    polygons.length === 0 ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLat) ||
    !Number.isFinite(minLng) ||
    !Number.isFinite(maxLng)
  ) {
    return null;
  }

  return {
    polygons,
    bounds: [
      [minLat, minLng],
      [maxLat, maxLng]
    ]
  };
}

async function fetchBoundaryPolygonFallback(regionName, contextParts = [], placeType = 'City', tapLat, tapLng) {
  const cleanName = String(regionName || '').trim();
  if (!cleanName) return null;

  const uniqueCtx = Array.from(
    new Set(
      contextParts
        .map((c) => String(c || '').trim())
        .filter((c) => c && c.toLowerCase() !== cleanName.toLowerCase())
    )
  );
  const cacheKey = `${cleanName.toLowerCase()}|${uniqueCtx.join(',').toLowerCase()}|${String(placeType || '').toLowerCase()}`;
  const cached = boundaryCache.get(cacheKey);
  if (cached) {
    const ttl = cached.data ? BOUNDARY_HIT_TTL_MS : BOUNDARY_MISS_TTL_MS;
    if (Date.now() - cached.ts < ttl) {
      return cached.data;
    }
  }

  const query = [cleanName, ...uniqueCtx].join(', ');
  const maxDistKm =
    placeType === 'Country'
      ? 2800
      : placeType === 'State'
        ? 950
        : placeType === 'District' || placeType === 'City'
          ? 120
          : 30;
  const polyThreshold =
    placeType === 'Country' ? 0.01 : placeType === 'State' ? 0.003 : 0.0005;
  const timeoutMs = placeType === 'Country' || placeType === 'State' ? 6000 : 4500;

  let result = null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&polygon_geojson=1&polygon_threshold=${polyThreshold}&limit=4&accept-language=en`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' },
      signal: ctrl.signal
    });
    clearTimeout(timer);
    if (resp.ok) {
      const items = await resp.json();
      if (Array.isArray(items)) {
        for (const item of items) {
          const gType = item?.geojson?.type;
          if (gType !== 'Polygon' && gType !== 'MultiPolygon') continue;
          const itemLat = parseFloat(item.lat);
          const itemLon = parseFloat(item.lon);
          if (Number.isFinite(itemLat) && Number.isFinite(itemLon) && Number.isFinite(tapLat) && Number.isFinite(tapLng)) {
            if (getDistanceKm(tapLat, tapLng, itemLat, itemLon) > maxDistKm) continue;
          }
          const extracted = extractBoundaryPolygonsFromGeoJson(item.geojson);
          if (extracted) {
            result = extracted;
            break;
          }
        }
      }
    }
  } catch {
    clearTimeout(timer);
  }

  setBoundaryCache(cacheKey, result);
  return result;
}

async function attachRegionBoundary(regionPlace, revData, addr, tapLat, tapLng) {
  let boundary = extractBoundaryPolygonsFromGeoJson(revData?.geojson);
  if (!boundary) {
    const ctxParts = [addr?.state_district, addr?.state, addr?.country].filter(Boolean);
    boundary = await fetchBoundaryPolygonFallback(regionPlace.name, ctxParts, regionPlace.placeType, tapLat, tapLng);
  }
  if (boundary) {
    regionPlace.boundaryPolygons = boundary.polygons;
    regionPlace.boundaryBounds = boundary.bounds;
  }
  return regionPlace;
}

function buildRegionPlace({
  lat,
  lng,
  revData,
  hintName,
  nomZoom,
  preferLocalArea = false,
  tierLevel
}) {
  const addr = revData?.address || {};
  const revExtra = revData?.extratags || {};
  const resolvedTier =
    tierLevel || (nomZoom <= 5 ? 'state' : preferLocalArea ? 'local' : nomZoom <= 8 ? 'district' : 'city');

  let regionName = '';
  let placeType = 'Region';

  if (resolvedTier === 'state') {
    if (addr.state) {
      regionName = addr.state;
      placeType = 'State';
    } else if (revData?.name) {
      regionName = revData.name;
      placeType = addr.country ? 'State' : 'Country';
    } else if (addr.country) {
      regionName = addr.country;
      placeType = 'Country';
    }
  } else if (resolvedTier === 'district') {
    if (addr.state_district || addr.county) {
      regionName = addr.state_district || addr.county;
      placeType = 'District';
    } else if (addr.city) {
      regionName = addr.city;
      placeType = 'City';
    } else if (addr.state) {
      regionName = addr.state;
      placeType = 'State';
    }
  } else if (resolvedTier === 'local') {
    if (addr.village || addr.hamlet) {
      regionName = addr.village || addr.hamlet;
      placeType = 'Village';
    } else if (addr.town) {
      regionName = addr.town;
      placeType = 'Town';
    } else if (addr.suburb) {
      regionName = addr.suburb;
      placeType = 'Locality';
    } else if (addr.neighbourhood) {
      regionName = addr.neighbourhood;
      placeType = 'Neighborhood';
    } else if (addr.city_district) {
      regionName = addr.city_district;
      placeType = 'District';
    } else if (addr.city) {
      regionName = addr.city;
      placeType = 'City';
    } else if (addr.state_district || addr.county) {
      regionName = addr.state_district || addr.county;
      placeType = 'District';
    }
  } else {
    if (addr.city) {
      regionName = addr.city;
      placeType = 'City';
    } else if (addr.town || addr.municipality) {
      regionName = addr.town || addr.municipality;
      placeType = 'Town';
    } else if (addr.state_district || addr.county) {
      regionName = addr.state_district || addr.county;
      placeType = 'District';
    } else if (addr.village) {
      regionName = addr.village;
      placeType = 'Village';
    } else if (addr.state) {
      regionName = addr.state;
      placeType = 'State';
    }
  }

  if (!regionName) {
    regionName = revData?.name || hintName || 'Selected Area';
  }

  const subPartsRaw = preferLocalArea
    ? [addr.city || addr.state_district, addr.state, addr.country]
    : [addr.state, addr.country];
  const subParts = [];
  const seen = new Set([regionName.toLowerCase()]);
  for (const part of subPartsRaw) {
    if (!part) continue;
    const low = String(part).trim().toLowerCase();
    if (!low || seen.has(low)) continue;
    seen.add(low);
    subParts.push(String(part).trim());
  }
  const subtitle = subParts.length > 0 ? `${placeType} in ${subParts.join(', ')}` : placeType;

  const snapLimitKm = preferLocalArea ? 3 : 40;
  let finalLat = lat;
  let finalLng = lng;
  const revLat = parseFloat(revData?.lat);
  const revLng = parseFloat(revData?.lon);
  if (Number.isFinite(revLat) && Number.isFinite(revLng) && getDistanceKm(lat, lng, revLat, revLng) <= snapLimitKm) {
    finalLat = revLat;
    finalLng = revLng;
  }

  const aboutTags = extractRealAboutTags(revExtra);
  if (addr.state_district && addr.state_district.toLowerCase() !== regionName.toLowerCase() && !aboutTags.some((t) => t.key === 'District')) {
    aboutTags.push({ key: 'District', value: addr.state_district });
  }
  if (addr.state && addr.state.toLowerCase() !== regionName.toLowerCase() && !aboutTags.some((t) => t.key === 'State')) {
    aboutTags.push({ key: 'State', value: addr.state });
  }

  const id =
    revData?.osm_type && revData?.osm_id
      ? `osm-${revData.osm_type}-${revData.osm_id}`
      : preferLocalArea
        ? `area-${lat.toFixed(3)}-${lng.toFixed(3)}`
        : `region-${regionName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  const contextHint = preferLocalArea ? addr.city || addr.state || '' : addr.state || addr.country || '';

  return {
    id,
    place: {
      id,
      name: regionName,
      category: placeType.toLowerCase(),
      subcategory: placeType.toLowerCase(),
      placeType,
      subtitle,
      lat: finalLat,
      lng: finalLng,
      address: revData?.display_name || subtitle,
      opening_hours: revExtra.opening_hours || undefined,
      phone: revExtra.phone || revExtra['contact:phone'] || undefined,
      website: revExtra.website || revExtra['contact:website'] || undefined,
      rating: null,
      reviewCount: 0,
      price_level: null,
      amenities: [],
      aboutTags,
      isRegion: true,
      isDroppedPin: false
    },
    wikiContextHint: contextHint,
    osmWikipediaTag: revExtra.wikipedia || ''
  };
}

// Global Countries, major States/Provinces, World Cities, Indian States/UTs & all 38 Tamil Nadu Districts for instant 0ms zoom-adaptive map labels
const WORLD_CORE_LABELS = [
  // Major Countries Worldwide (Zoom <= 4.8)
  { id: 'co-in', name: 'India', placeType: 'Country', lat: 22.5937, lng: 78.9629 },
  { id: 'co-cn', name: 'China', placeType: 'Country', lat: 35.8617, lng: 104.1954 },
  { id: 'co-jp', name: 'Japan', placeType: 'Country', lat: 36.2048, lng: 138.2529 },
  { id: 'co-kr', name: 'South Korea', placeType: 'Country', lat: 35.9078, lng: 127.7669 },
  { id: 'co-th', name: 'Thailand', placeType: 'Country', lat: 15.87, lng: 100.9925 },
  { id: 'co-vn', name: 'Vietnam', placeType: 'Country', lat: 14.0583, lng: 108.2772 },
  { id: 'co-id', name: 'Indonesia', placeType: 'Country', lat: -0.7893, lng: 113.9213 },
  { id: 'co-my', name: 'Malaysia', placeType: 'Country', lat: 4.2105, lng: 101.9758 },
  { id: 'co-sg', name: 'Singapore', placeType: 'Country', lat: 1.3521, lng: 103.8198 },
  { id: 'co-ph', name: 'Philippines', placeType: 'Country', lat: 12.8797, lng: 121.774 },
  { id: 'co-lk', name: 'Sri Lanka', placeType: 'Country', lat: 7.8731, lng: 80.7718 },
  { id: 'co-np', name: 'Nepal', placeType: 'Country', lat: 28.3949, lng: 84.124 },
  { id: 'co-bd', name: 'Bangladesh', placeType: 'Country', lat: 23.685, lng: 90.3563 },
  { id: 'co-pk', name: 'Pakistan', placeType: 'Country', lat: 30.3753, lng: 69.3451 },
  { id: 'co-mm', name: 'Myanmar', placeType: 'Country', lat: 21.9162, lng: 95.956 },
  { id: 'co-kh', name: 'Cambodia', placeType: 'Country', lat: 12.5657, lng: 104.991 },
  { id: 'co-kz', name: 'Kazakhstan', placeType: 'Country', lat: 48.0196, lng: 66.9237 },
  { id: 'co-mn', name: 'Mongolia', placeType: 'Country', lat: 46.8625, lng: 103.8467 },
  { id: 'co-tw', name: 'Taiwan', placeType: 'Country', lat: 23.6978, lng: 120.9605 },
  { id: 'co-af', name: 'Afghanistan', placeType: 'Country', lat: 33.9391, lng: 67.71 },
  { id: 'co-uz', name: 'Uzbekistan', placeType: 'Country', lat: 41.3775, lng: 64.5853 },
  { id: 'co-ae', name: 'United Arab Emirates', placeType: 'Country', lat: 23.4241, lng: 53.8478 },
  { id: 'co-sa', name: 'Saudi Arabia', placeType: 'Country', lat: 23.8859, lng: 45.0792 },
  { id: 'co-qa', name: 'Qatar', placeType: 'Country', lat: 25.3548, lng: 51.1839 },
  { id: 'co-om', name: 'Oman', placeType: 'Country', lat: 21.4735, lng: 55.9754 },
  { id: 'co-tr', name: 'Turkey', placeType: 'Country', lat: 38.9637, lng: 35.2433 },
  { id: 'co-il', name: 'Israel', placeType: 'Country', lat: 31.0461, lng: 34.8516 },
  { id: 'co-jo', name: 'Jordan', placeType: 'Country', lat: 30.5852, lng: 36.2384 },
  { id: 'co-ir', name: 'Iran', placeType: 'Country', lat: 32.4279, lng: 53.688 },
  { id: 'co-iq', name: 'Iraq', placeType: 'Country', lat: 33.2232, lng: 43.6793 },
  { id: 'co-gb', name: 'United Kingdom', placeType: 'Country', lat: 55.3781, lng: -3.436 },
  { id: 'co-fr', name: 'France', placeType: 'Country', lat: 46.2276, lng: 2.2137 },
  { id: 'co-de', name: 'Germany', placeType: 'Country', lat: 51.1657, lng: 10.4515 },
  { id: 'co-it', name: 'Italy', placeType: 'Country', lat: 41.8719, lng: 12.5674 },
  { id: 'co-es', name: 'Spain', placeType: 'Country', lat: 40.4637, lng: -3.7492 },
  { id: 'co-pt', name: 'Portugal', placeType: 'Country', lat: 39.3999, lng: -8.2245 },
  { id: 'co-nl', name: 'Netherlands', placeType: 'Country', lat: 52.1326, lng: 5.2913 },
  { id: 'co-be', name: 'Belgium', placeType: 'Country', lat: 50.5039, lng: 4.4699 },
  { id: 'co-ch', name: 'Switzerland', placeType: 'Country', lat: 46.8182, lng: 8.2275 },
  { id: 'co-at', name: 'Austria', placeType: 'Country', lat: 47.5162, lng: 14.5501 },
  { id: 'co-pl', name: 'Poland', placeType: 'Country', lat: 51.9194, lng: 19.1451 },
  { id: 'co-se', name: 'Sweden', placeType: 'Country', lat: 60.1282, lng: 18.6435 },
  { id: 'co-no', name: 'Norway', placeType: 'Country', lat: 60.472, lng: 8.4689 },
  { id: 'co-fi', name: 'Finland', placeType: 'Country', lat: 61.9241, lng: 25.7482 },
  { id: 'co-dk', name: 'Denmark', placeType: 'Country', lat: 56.2639, lng: 9.5018 },
  { id: 'co-ie', name: 'Ireland', placeType: 'Country', lat: 53.1424, lng: -7.6921 },
  { id: 'co-gr', name: 'Greece', placeType: 'Country', lat: 39.0742, lng: 21.8243 },
  { id: 'co-cz', name: 'Czech Republic', placeType: 'Country', lat: 49.8175, lng: 15.473 },
  { id: 'co-hu', name: 'Hungary', placeType: 'Country', lat: 47.1625, lng: 19.5033 },
  { id: 'co-ro', name: 'Romania', placeType: 'Country', lat: 45.9432, lng: 24.9668 },
  { id: 'co-ua', name: 'Ukraine', placeType: 'Country', lat: 48.3794, lng: 31.1656 },
  { id: 'co-ru', name: 'Russia', placeType: 'Country', lat: 61.524, lng: 105.3188 },
  { id: 'co-is', name: 'Iceland', placeType: 'Country', lat: 64.9631, lng: -19.0208 },
  { id: 'co-us', name: 'United States', placeType: 'Country', lat: 39.8283, lng: -98.5795 },
  { id: 'co-ca', name: 'Canada', placeType: 'Country', lat: 56.1304, lng: -106.3468 },
  { id: 'co-mx', name: 'Mexico', placeType: 'Country', lat: 23.6345, lng: -102.5528 },
  { id: 'co-br', name: 'Brazil', placeType: 'Country', lat: -14.235, lng: -51.9253 },
  { id: 'co-ar', name: 'Argentina', placeType: 'Country', lat: -38.4161, lng: -63.6167 },
  { id: 'co-cl', name: 'Chile', placeType: 'Country', lat: -35.6751, lng: -71.543 },
  { id: 'co-co', name: 'Colombia', placeType: 'Country', lat: 4.5709, lng: -74.2973 },
  { id: 'co-pe', name: 'Peru', placeType: 'Country', lat: -9.19, lng: -75.0152 },
  { id: 'co-ve', name: 'Venezuela', placeType: 'Country', lat: 6.4238, lng: -66.5897 },
  { id: 'co-ec', name: 'Ecuador', placeType: 'Country', lat: -1.8312, lng: -78.1834 },
  { id: 'co-bo', name: 'Bolivia', placeType: 'Country', lat: -16.2902, lng: -63.5887 },
  { id: 'co-eg', name: 'Egypt', placeType: 'Country', lat: 26.8206, lng: 30.8025 },
  { id: 'co-za', name: 'South Africa', placeType: 'Country', lat: -30.5595, lng: 22.9375 },
  { id: 'co-ng', name: 'Nigeria', placeType: 'Country', lat: 9.082, lng: 8.6753 },
  { id: 'co-ke', name: 'Kenya', placeType: 'Country', lat: -0.0236, lng: 37.9062 },
  { id: 'co-ma', name: 'Morocco', placeType: 'Country', lat: 31.7917, lng: -7.0926 },
  { id: 'co-dz', name: 'Algeria', placeType: 'Country', lat: 28.0339, lng: 1.6596 },
  { id: 'co-et', name: 'Ethiopia', placeType: 'Country', lat: 9.145, lng: 40.4897 },
  { id: 'co-tz', name: 'Tanzania', placeType: 'Country', lat: -6.369, lng: 34.8888 },
  { id: 'co-gh', name: 'Ghana', placeType: 'Country', lat: 7.9465, lng: -1.0232 },
  { id: 'co-cd', name: 'Democratic Republic of the Congo', placeType: 'Country', lat: -4.0383, lng: 21.7587 },
  { id: 'co-au', name: 'Australia', placeType: 'Country', lat: -25.2744, lng: 133.7751 },
  { id: 'co-nz', name: 'New Zealand', placeType: 'Country', lat: -40.9006, lng: 174.886 },

  // Major Global States / Provinces / Regions
  { id: 'wst-ca', name: 'California', placeType: 'State', lat: 36.7783, lng: -119.4179 },
  { id: 'wst-tx', name: 'Texas', placeType: 'State', lat: 31.9686, lng: -99.9018 },
  { id: 'wst-ny', name: 'New York', placeType: 'State', lat: 43.2994, lng: -74.2179 },
  { id: 'wst-fl', name: 'Florida', placeType: 'State', lat: 27.6648, lng: -81.5158 },
  { id: 'wst-il', name: 'Illinois', placeType: 'State', lat: 40.6331, lng: -89.3985 },
  { id: 'wst-wa', name: 'Washington', placeType: 'State', lat: 47.7511, lng: -120.7401 },
  { id: 'wst-ak', name: 'Alaska', placeType: 'State', lat: 64.2008, lng: -149.4937 },
  { id: 'wst-co', name: 'Colorado', placeType: 'State', lat: 39.5501, lng: -105.7821 },
  { id: 'wst-az', name: 'Arizona', placeType: 'State', lat: 34.0489, lng: -111.0937 },
  { id: 'wst-on', name: 'Ontario', placeType: 'State', lat: 51.2538, lng: -85.3232 },
  { id: 'wst-qc', name: 'Quebec', placeType: 'State', lat: 52.9399, lng: -73.5491 },
  { id: 'wst-bc', name: 'British Columbia', placeType: 'State', lat: 53.7267, lng: -127.6476 },
  { id: 'wst-ab', name: 'Alberta', placeType: 'State', lat: 53.9333, lng: -116.5765 },
  { id: 'wst-nsw', name: 'New South Wales', placeType: 'State', lat: -31.2532, lng: 146.9211 },
  { id: 'wst-vic', name: 'Victoria', placeType: 'State', lat: -36.5986, lng: 144.678 },
  { id: 'wst-qld', name: 'Queensland', placeType: 'State', lat: -20.9176, lng: 142.7028 },
  { id: 'wst-wau', name: 'Western Australia', placeType: 'State', lat: -27.6728, lng: 121.6283 },
  { id: 'wst-sau', name: 'South Australia', placeType: 'State', lat: -30.0002, lng: 136.2092 },
  { id: 'wst-sct', name: 'Scotland', placeType: 'State', lat: 56.4907, lng: -4.2026 },
  { id: 'wst-wls', name: 'Wales', placeType: 'State', lat: 52.1307, lng: -3.7837 },
  { id: 'wst-eng', name: 'England', placeType: 'State', lat: 52.3555, lng: -1.1743 },
  { id: 'wst-by', name: 'Bavaria', placeType: 'State', lat: 48.7904, lng: 11.4979 },
  { id: 'wst-nrw', name: 'North Rhine-Westphalia', placeType: 'State', lat: 51.4332, lng: 7.6616 },
  { id: 'wst-idf', name: 'Île-de-France', placeType: 'State', lat: 48.8499, lng: 2.637 },
  { id: 'wst-cat', name: 'Catalonia', placeType: 'State', lat: 41.5912, lng: 1.5209 },
  { id: 'wst-and', name: 'Andalusia', placeType: 'State', lat: 37.5443, lng: -4.7278 },
  { id: 'wst-lom', name: 'Lombardy', placeType: 'State', lat: 45.4791, lng: 9.8452 },
  { id: 'wst-hdk', name: 'Hokkaido', placeType: 'State', lat: 43.2203, lng: 142.8635 },
  { id: 'wst-gd', name: 'Guangdong', placeType: 'State', lat: 23.379, lng: 113.7633 },
  { id: 'wst-sc', name: 'Sichuan', placeType: 'State', lat: 30.2638, lng: 102.8055 },
  { id: 'wst-zj', name: 'Zhejiang', placeType: 'State', lat: 29.1416, lng: 119.7889 },
  { id: 'wst-sp', name: 'São Paulo', placeType: 'State', lat: -22.2633, lng: -48.7336 },
  { id: 'wst-rj', name: 'Rio de Janeiro', placeType: 'State', lat: -22.9068, lng: -43.1729 },
  { id: 'wst-mg', name: 'Minas Gerais', placeType: 'State', lat: -18.5122, lng: -44.555 },
  { id: 'wst-ba', name: 'Buenos Aires Province', placeType: 'State', lat: -36.6769, lng: -60.5588 },

  // Major Global Cities & Capitals
  { id: 'wct-london', name: 'London', placeType: 'City', lat: 51.5074, lng: -0.1278 },
  { id: 'wct-paris', name: 'Paris', placeType: 'City', lat: 48.8566, lng: 2.3522 },
  { id: 'wct-nyc', name: 'New York', placeType: 'City', lat: 40.7128, lng: -74.006 },
  { id: 'wct-la', name: 'Los Angeles', placeType: 'City', lat: 34.0522, lng: -118.2437 },
  { id: 'wct-chicago', name: 'Chicago', placeType: 'City', lat: 41.8781, lng: -87.6298 },
  { id: 'wct-sf', name: 'San Francisco', placeType: 'City', lat: 37.7749, lng: -122.4194 },
  { id: 'wct-houston', name: 'Houston', placeType: 'City', lat: 29.7604, lng: -95.3698 },
  { id: 'wct-miami', name: 'Miami', placeType: 'City', lat: 25.7617, lng: -80.1918 },
  { id: 'wct-seattle', name: 'Seattle', placeType: 'City', lat: 47.6062, lng: -122.3321 },
  { id: 'wct-dc', name: 'Washington, D.C.', placeType: 'City', lat: 38.9072, lng: -77.0369 },
  { id: 'wct-boston', name: 'Boston', placeType: 'City', lat: 42.3601, lng: -71.0589 },
  { id: 'wct-dallas', name: 'Dallas', placeType: 'City', lat: 32.7767, lng: -96.797 },
  { id: 'wct-toronto', name: 'Toronto', placeType: 'City', lat: 43.6532, lng: -79.3832 },
  { id: 'wct-vancouver', name: 'Vancouver', placeType: 'City', lat: 49.2827, lng: -123.1207 },
  { id: 'wct-montreal', name: 'Montreal', placeType: 'City', lat: 45.5017, lng: -73.5673 },
  { id: 'wct-mex', name: 'Mexico City', placeType: 'City', lat: 19.4326, lng: -99.1332 },
  { id: 'wct-sp', name: 'São Paulo', placeType: 'City', lat: -23.5505, lng: -46.6333 },
  { id: 'wct-rio', name: 'Rio de Janeiro', placeType: 'City', lat: -22.9068, lng: -43.1729 },
  { id: 'wct-ba', name: 'Buenos Aires', placeType: 'City', lat: -34.6037, lng: -58.3816 },
  { id: 'wct-santiago', name: 'Santiago', placeType: 'City', lat: -33.4489, lng: -70.6693 },
  { id: 'wct-lima', name: 'Lima', placeType: 'City', lat: -12.0464, lng: -77.0428 },
  { id: 'wct-bogota', name: 'Bogotá', placeType: 'City', lat: 4.711, lng: -74.0721 },
  { id: 'wct-madrid', name: 'Madrid', placeType: 'City', lat: 40.4168, lng: -3.7038 },
  { id: 'wct-barcelona', name: 'Barcelona', placeType: 'City', lat: 41.3874, lng: 2.1686 },
  { id: 'wct-rome', name: 'Rome', placeType: 'City', lat: 41.9028, lng: 12.4964 },
  { id: 'wct-milan', name: 'Milan', placeType: 'City', lat: 45.4642, lng: 9.19 },
  { id: 'wct-berlin', name: 'Berlin', placeType: 'City', lat: 52.52, lng: 13.405 },
  { id: 'wct-munich', name: 'Munich', placeType: 'City', lat: 48.1351, lng: 11.582 },
  { id: 'wct-amsterdam', name: 'Amsterdam', placeType: 'City', lat: 52.3676, lng: 4.9041 },
  { id: 'wct-brussels', name: 'Brussels', placeType: 'City', lat: 50.8503, lng: 4.3517 },
  { id: 'wct-zurich', name: 'Zurich', placeType: 'City', lat: 47.3769, lng: 8.5417 },
  { id: 'wct-vienna', name: 'Vienna', placeType: 'City', lat: 48.2082, lng: 16.3738 },
  { id: 'wct-prague', name: 'Prague', placeType: 'City', lat: 50.0755, lng: 14.4378 },
  { id: 'wct-warsaw', name: 'Warsaw', placeType: 'City', lat: 52.2297, lng: 21.0122 },
  { id: 'wct-stockholm', name: 'Stockholm', placeType: 'City', lat: 59.3293, lng: 18.0686 },
  { id: 'wct-oslo', name: 'Oslo', placeType: 'City', lat: 59.9139, lng: 10.7522 },
  { id: 'wct-cph', name: 'Copenhagen', placeType: 'City', lat: 55.6761, lng: 12.5683 },
  { id: 'wct-helsinki', name: 'Helsinki', placeType: 'City', lat: 60.1699, lng: 24.9384 },
  { id: 'wct-athens', name: 'Athens', placeType: 'City', lat: 37.9838, lng: 23.7275 },
  { id: 'wct-lisbon', name: 'Lisbon', placeType: 'City', lat: 38.7223, lng: -9.1393 },
  { id: 'wct-dublin', name: 'Dublin', placeType: 'City', lat: 53.3498, lng: -6.2603 },
  { id: 'wct-istanbul', name: 'Istanbul', placeType: 'City', lat: 41.0082, lng: 28.9784 },
  { id: 'wct-moscow', name: 'Moscow', placeType: 'City', lat: 55.7558, lng: 37.6173 },
  { id: 'wct-dubai', name: 'Dubai', placeType: 'City', lat: 25.2048, lng: 55.2708 },
  { id: 'wct-ad', name: 'Abu Dhabi', placeType: 'City', lat: 24.4539, lng: 54.3773 },
  { id: 'wct-doha', name: 'Doha', placeType: 'City', lat: 25.2854, lng: 51.531 },
  { id: 'wct-riyadh', name: 'Riyadh', placeType: 'City', lat: 24.7136, lng: 46.6753 },
  { id: 'wct-cairo', name: 'Cairo', placeType: 'City', lat: 30.0444, lng: 31.2357 },
  { id: 'wct-casablanca', name: 'Casablanca', placeType: 'City', lat: 33.5731, lng: -7.5898 },
  { id: 'wct-lagos', name: 'Lagos', placeType: 'City', lat: 6.5244, lng: 3.3792 },
  { id: 'wct-nairobi', name: 'Nairobi', placeType: 'City', lat: -1.2921, lng: 36.8219 },
  { id: 'wct-capetown', name: 'Cape Town', placeType: 'City', lat: -33.9249, lng: 18.4241 },
  { id: 'wct-joburg', name: 'Johannesburg', placeType: 'City', lat: -26.2041, lng: 28.0473 },
  { id: 'wct-karachi', name: 'Karachi', placeType: 'City', lat: 24.8607, lng: 67.0011 },
  { id: 'wct-lahore', name: 'Lahore', placeType: 'City', lat: 31.5204, lng: 74.3587 },
  { id: 'wct-dhaka', name: 'Dhaka', placeType: 'City', lat: 23.8103, lng: 90.4125 },
  { id: 'wct-colombo', name: 'Colombo', placeType: 'City', lat: 6.9271, lng: 79.8612 },
  { id: 'wct-kathmandu', name: 'Kathmandu', placeType: 'City', lat: 27.7172, lng: 85.324 },
  { id: 'wct-bangkok', name: 'Bangkok', placeType: 'City', lat: 13.7563, lng: 100.5018 },
  { id: 'wct-singapore', name: 'Singapore', placeType: 'City', lat: 1.3521, lng: 103.8198 },
  { id: 'wct-kl', name: 'Kuala Lumpur', placeType: 'City', lat: 3.139, lng: 101.6869 },
  { id: 'wct-jakarta', name: 'Jakarta', placeType: 'City', lat: -6.2088, lng: 106.8456 },
  { id: 'wct-manila', name: 'Manila', placeType: 'City', lat: 14.5995, lng: 120.9842 },
  { id: 'wct-hcmc', name: 'Ho Chi Minh City', placeType: 'City', lat: 10.8231, lng: 106.6297 },
  { id: 'wct-hanoi', name: 'Hanoi', placeType: 'City', lat: 21.0278, lng: 105.8342 },
  { id: 'wct-hk', name: 'Hong Kong', placeType: 'City', lat: 22.3193, lng: 114.1694 },
  { id: 'wct-taipei', name: 'Taipei', placeType: 'City', lat: 25.033, lng: 121.5654 },
  { id: 'wct-beijing', name: 'Beijing', placeType: 'City', lat: 39.9042, lng: 116.4074 },
  { id: 'wct-shanghai', name: 'Shanghai', placeType: 'City', lat: 31.2304, lng: 121.4737 },
  { id: 'wct-shenzhen', name: 'Shenzhen', placeType: 'City', lat: 22.5431, lng: 114.0579 },
  { id: 'wct-seoul', name: 'Seoul', placeType: 'City', lat: 37.5665, lng: 126.978 },
  { id: 'wct-tokyo', name: 'Tokyo', placeType: 'City', lat: 35.6762, lng: 139.6503 },
  { id: 'wct-osaka', name: 'Osaka', placeType: 'City', lat: 34.6937, lng: 135.5023 },
  { id: 'wct-kyoto', name: 'Kyoto', placeType: 'City', lat: 35.0116, lng: 135.7681 },
  { id: 'wct-sydney', name: 'Sydney', placeType: 'City', lat: -33.8688, lng: 151.2093 },
  { id: 'wct-melbourne', name: 'Melbourne', placeType: 'City', lat: -37.8136, lng: 144.9631 },
  { id: 'wct-brisbane', name: 'Brisbane', placeType: 'City', lat: -27.4705, lng: 153.026 },
  { id: 'wct-perth', name: 'Perth', placeType: 'City', lat: -31.9505, lng: 115.8605 },
  { id: 'wct-auckland', name: 'Auckland', placeType: 'City', lat: -36.8485, lng: 174.7633 },

  // Indian States & UTs
  { id: 'st-tn', name: 'Tamil Nadu', placeType: 'State', lat: 11.1271, lng: 78.6569 },
  { id: 'st-kl', name: 'Kerala', placeType: 'State', lat: 10.8505, lng: 76.2711 },
  { id: 'st-ka', name: 'Karnataka', placeType: 'State', lat: 15.3173, lng: 75.7139 },
  { id: 'st-ap', name: 'Andhra Pradesh', placeType: 'State', lat: 15.9129, lng: 79.74 },
  { id: 'st-ts', name: 'Telangana', placeType: 'State', lat: 18.1124, lng: 79.0193 },
  { id: 'st-py', name: 'Puducherry', placeType: 'State', lat: 11.9416, lng: 79.8083 },
  { id: 'st-mh', name: 'Maharashtra', placeType: 'State', lat: 19.7515, lng: 75.7139 },
  { id: 'st-ga', name: 'Goa', placeType: 'State', lat: 15.2993, lng: 74.124 },
  { id: 'st-gj', name: 'Gujarat', placeType: 'State', lat: 22.2587, lng: 71.1924 },
  { id: 'st-rj', name: 'Rajasthan', placeType: 'State', lat: 27.0238, lng: 74.2179 },
  { id: 'st-mp', name: 'Madhya Pradesh', placeType: 'State', lat: 22.9734, lng: 78.6569 },
  { id: 'st-up', name: 'Uttar Pradesh', placeType: 'State', lat: 26.8467, lng: 80.9462 },
  { id: 'st-dl', name: 'Delhi', placeType: 'State', lat: 28.7041, lng: 77.1025 },
  { id: 'st-wb', name: 'West Bengal', placeType: 'State', lat: 22.9868, lng: 87.855 },
  { id: 'st-od', name: 'Odisha', placeType: 'State', lat: 20.9517, lng: 85.0985 },
  { id: 'st-br', name: 'Bihar', placeType: 'State', lat: 25.0961, lng: 85.3131 },
  { id: 'st-jh', name: 'Jharkhand', placeType: 'State', lat: 23.6102, lng: 85.2799 },
  { id: 'st-cg', name: 'Chhattisgarh', placeType: 'State', lat: 21.2787, lng: 81.8661 },
  { id: 'st-pb', name: 'Punjab', placeType: 'State', lat: 31.1471, lng: 75.3412 },
  { id: 'st-hr', name: 'Haryana', placeType: 'State', lat: 29.0588, lng: 76.0856 },
  { id: 'st-uk', name: 'Uttarakhand', placeType: 'State', lat: 30.0668, lng: 79.0193 },
  { id: 'st-hp', name: 'Himachal Pradesh', placeType: 'State', lat: 31.1048, lng: 77.1734 },
  { id: 'st-jk', name: 'Jammu and Kashmir', placeType: 'State', lat: 33.7782, lng: 76.5762 },
  { id: 'st-la', name: 'Ladakh', placeType: 'State', lat: 34.1526, lng: 77.5771 },
  { id: 'st-as', name: 'Assam', placeType: 'State', lat: 26.2006, lng: 92.9376 },
  { id: 'st-ar', name: 'Arunachal Pradesh', placeType: 'State', lat: 28.218, lng: 94.7278 },
  { id: 'st-ml', name: 'Meghalaya', placeType: 'State', lat: 25.467, lng: 91.3662 },
  { id: 'st-mn', name: 'Manipur', placeType: 'State', lat: 24.6637, lng: 93.9063 },
  { id: 'st-mz', name: 'Mizoram', placeType: 'State', lat: 23.1645, lng: 92.9376 },
  { id: 'st-nl', name: 'Nagaland', placeType: 'State', lat: 26.1584, lng: 94.5624 },
  { id: 'st-tr', name: 'Tripura', placeType: 'State', lat: 23.9408, lng: 91.9882 },
  { id: 'st-sk', name: 'Sikkim', placeType: 'State', lat: 27.533, lng: 88.5122 },

  // Major Indian Cities
  { id: 'ct-chennai', name: 'Chennai', placeType: 'City', lat: 13.0827, lng: 80.2707 },
  { id: 'ct-madurai', name: 'Madurai', placeType: 'City', lat: 9.9252, lng: 78.1198 },
  { id: 'ct-cbe', name: 'Coimbatore', placeType: 'City', lat: 11.0168, lng: 76.9558 },
  { id: 'ct-trichy', name: 'Tiruchirappalli', placeType: 'City', lat: 10.7905, lng: 78.7047 },
  { id: 'ct-salem', name: 'Salem', placeType: 'City', lat: 11.6643, lng: 78.146 },
  { id: 'ct-tirunelveli', name: 'Tirunelveli', placeType: 'City', lat: 8.7139, lng: 77.7567 },
  { id: 'ct-tiruppur', name: 'Tiruppur', placeType: 'City', lat: 11.1085, lng: 77.3411 },
  { id: 'ct-erode', name: 'Erode', placeType: 'City', lat: 11.341, lng: 77.7172 },
  { id: 'ct-vellore', name: 'Vellore', placeType: 'City', lat: 12.9165, lng: 79.1325 },
  { id: 'ct-thoothukudi', name: 'Thoothukudi', placeType: 'City', lat: 8.7642, lng: 78.1348 },
  { id: 'ct-thanjavur', name: 'Thanjavur', placeType: 'City', lat: 10.787, lng: 79.1378 },
  { id: 'ct-dindigul', name: 'Dindigul', placeType: 'City', lat: 10.3624, lng: 77.9695 },
  { id: 'ct-hosur', name: 'Hosur', placeType: 'City', lat: 12.7409, lng: 77.8253 },
  { id: 'ct-ooty', name: 'Ooty', placeType: 'City', lat: 11.4102, lng: 76.695 },
  { id: 'ct-nagercoil', name: 'Nagercoil', placeType: 'City', lat: 8.1833, lng: 77.4119 },
  { id: 'ct-blr', name: 'Bengaluru', placeType: 'City', lat: 12.9716, lng: 77.5946 },
  { id: 'ct-mysuru', name: 'Mysuru', placeType: 'City', lat: 12.2958, lng: 76.6394 },
  { id: 'ct-kochi', name: 'Kochi', placeType: 'City', lat: 9.9312, lng: 76.2673 },
  { id: 'ct-tvm', name: 'Thiruvananthapuram', placeType: 'City', lat: 8.5241, lng: 76.9366 },
  { id: 'ct-kozhikode', name: 'Kozhikode', placeType: 'City', lat: 11.2588, lng: 75.7804 },
  { id: 'ct-hyd', name: 'Hyderabad', placeType: 'City', lat: 17.385, lng: 78.4867 },
  { id: 'ct-vizag', name: 'Visakhapatnam', placeType: 'City', lat: 17.6868, lng: 83.2185 },
  { id: 'ct-vijayawada', name: 'Vijayawada', placeType: 'City', lat: 16.5062, lng: 80.648 },
  { id: 'ct-mumbai', name: 'Mumbai', placeType: 'City', lat: 19.076, lng: 72.8777 },
  { id: 'ct-pune', name: 'Pune', placeType: 'City', lat: 18.5204, lng: 73.8567 },
  { id: 'ct-kolkata', name: 'Kolkata', placeType: 'City', lat: 22.5726, lng: 88.3639 },
  { id: 'ct-delhi', name: 'New Delhi', placeType: 'City', lat: 28.6139, lng: 77.209 },
  { id: 'ct-ahmedabad', name: 'Ahmedabad', placeType: 'City', lat: 23.0225, lng: 72.5714 },
  { id: 'ct-jaipur', name: 'Jaipur', placeType: 'City', lat: 26.9124, lng: 75.7873 },

  // All 38 Tamil Nadu Districts
  { id: 'dt-ariyalur', name: 'Ariyalur', placeType: 'District', lat: 11.14, lng: 79.0786 },
  { id: 'dt-chengalpattu', name: 'Chengalpattu', placeType: 'District', lat: 12.6819, lng: 79.9888 },
  { id: 'dt-chennai', name: 'Chennai', placeType: 'District', lat: 13.0827, lng: 80.2707 },
  { id: 'dt-coimbatore', name: 'Coimbatore', placeType: 'District', lat: 11.0168, lng: 76.9558 },
  { id: 'dt-cuddalore', name: 'Cuddalore', placeType: 'District', lat: 11.748, lng: 79.7714 },
  { id: 'dt-dharmapuri', name: 'Dharmapuri', placeType: 'District', lat: 12.1211, lng: 78.1582 },
  { id: 'dt-dindigul', name: 'Dindigul', placeType: 'District', lat: 10.3624, lng: 77.9695 },
  { id: 'dt-erode', name: 'Erode', placeType: 'District', lat: 11.341, lng: 77.7172 },
  { id: 'dt-kallakurichi', name: 'Kallakurichi', placeType: 'District', lat: 11.7383, lng: 78.9571 },
  { id: 'dt-kanchipuram', name: 'Kanchipuram', placeType: 'District', lat: 12.8342, lng: 79.7036 },
  { id: 'dt-kanniyakumari', name: 'Kanniyakumari', placeType: 'District', lat: 8.0883, lng: 77.5385 },
  { id: 'dt-karur', name: 'Karur', placeType: 'District', lat: 10.9601, lng: 78.0766 },
  { id: 'dt-krishnagiri', name: 'Krishnagiri', placeType: 'District', lat: 12.5186, lng: 78.2137 },
  { id: 'dt-madurai', name: 'Madurai', placeType: 'District', lat: 9.9252, lng: 78.1198 },
  { id: 'dt-mayiladuthurai', name: 'Mayiladuthurai', placeType: 'District', lat: 11.1018, lng: 79.6522 },
  { id: 'dt-nagapattinam', name: 'Nagapattinam', placeType: 'District', lat: 10.7672, lng: 79.8449 },
  { id: 'dt-namakkal', name: 'Namakkal', placeType: 'District', lat: 11.2189, lng: 78.1674 },
  { id: 'dt-nilgiris', name: 'Nilgiris', placeType: 'District', lat: 11.4916, lng: 76.7337 },
  { id: 'dt-perambalur', name: 'Perambalur', placeType: 'District', lat: 11.2342, lng: 78.8807 },
  { id: 'dt-pudukkottai', name: 'Pudukkottai', placeType: 'District', lat: 10.3833, lng: 78.8001 },
  { id: 'dt-ramanathapuram', name: 'Ramanathapuram', placeType: 'District', lat: 9.3639, lng: 78.8395 },
  { id: 'dt-ranipet', name: 'Ranipet', placeType: 'District', lat: 12.927, lng: 79.333 },
  { id: 'dt-salem', name: 'Salem', placeType: 'District', lat: 11.6643, lng: 78.146 },
  { id: 'dt-sivaganga', name: 'Sivaganga', placeType: 'District', lat: 9.8433, lng: 78.4809 },
  { id: 'dt-tenkasi', name: 'Tenkasi', placeType: 'District', lat: 8.9594, lng: 77.3161 },
  { id: 'dt-thanjavur', name: 'Thanjavur', placeType: 'District', lat: 10.787, lng: 79.1378 },
  { id: 'dt-theni', name: 'Theni', placeType: 'District', lat: 10.0104, lng: 77.4768 },
  { id: 'dt-thoothukudi', name: 'Thoothukudi', placeType: 'District', lat: 8.7642, lng: 78.1348 },
  { id: 'dt-trichy', name: 'Tiruchirappalli', placeType: 'District', lat: 10.7905, lng: 78.7047 },
  { id: 'dt-tirunelveli', name: 'Tirunelveli', placeType: 'District', lat: 8.7139, lng: 77.7567 },
  { id: 'dt-tirupattur', name: 'Tirupattur', placeType: 'District', lat: 12.495, lng: 78.5678 },
  { id: 'dt-tiruppur', name: 'Tiruppur', placeType: 'District', lat: 11.1085, lng: 77.3411 },
  { id: 'dt-tiruvallur', name: 'Tiruvallur', placeType: 'District', lat: 13.1438, lng: 79.9089 },
  { id: 'dt-tiruvannamalai', name: 'Tiruvannamalai', placeType: 'District', lat: 12.2253, lng: 79.0747 },
  { id: 'dt-tiruvarur', name: 'Tiruvarur', placeType: 'District', lat: 10.7727, lng: 79.6368 },
  { id: 'dt-vellore', name: 'Vellore', placeType: 'District', lat: 12.9165, lng: 79.1325 },
  { id: 'dt-villupuram', name: 'Viluppuram', placeType: 'District', lat: 11.9401, lng: 79.4861 },
  { id: 'dt-virudhunagar', name: 'Virudhunagar', placeType: 'District', lat: 9.568, lng: 77.9624 }
];

const LABEL_PRIORITY = { Country: 7, State: 6, City: 5, District: 4, Town: 3, Locality: 2, Village: 1, Neighborhood: 1 };
const viewportLabelCache = new Map();
const VIEWPORT_LABEL_TTL_MS = 15 * 60 * 1000;

function setViewportLabelCache(key, data) {
  if (viewportLabelCache.has(key)) viewportLabelCache.delete(key);
  viewportLabelCache.set(key, { ts: Date.now(), data });
  if (viewportLabelCache.size > 100) {
    const oldest = viewportLabelCache.keys().next().value;
    if (oldest !== undefined) viewportLabelCache.delete(oldest);
  }
}

function declutterLabels(candidates, south, north, maxCount = 18) {
  const seenNames = new Set();
  const sorted = [...candidates].sort(
    (a, b) => (LABEL_PRIORITY[b.placeType] || 0) - (LABEL_PRIORITY[a.placeType] || 0)
  );
  const minDeg = Math.max(0.008, (north - south) * 0.13);
  const kept = [];

  for (const item of sorted) {
    const nameKey = String(item.name || '').trim().toLowerCase();
    if (!nameKey || seenNames.has(nameKey)) continue;
    const cosLat = Math.max(0.35, Math.cos((item.lat * Math.PI) / 180));
    const tooClose = kept.some(
      (k) => Math.hypot(k.lat - item.lat, (k.lng - item.lng) * cosLat) < minDeg
    );
    if (tooClose) continue;
    seenNames.add(nameKey);
    kept.push(item);
    if (kept.length >= maxCount) break;
  }
  return kept;
}

// Worldwide 5-level zoom-adaptive clickable settlement labels (Country / State / District / City / Town / Locality / Village)
router.get('/viewport-labels', async (req, res) => {
  try {
    const south = parseFloat(req.query.south);
    const west = parseFloat(req.query.west);
    const north = parseFloat(req.query.north);
    const east = parseFloat(req.query.east);
    const zoom = parseFloat(req.query.zoom);

    if (
      !Number.isFinite(south) ||
      !Number.isFinite(west) ||
      !Number.isFinite(north) ||
      !Number.isFinite(east) ||
      !Number.isFinite(zoom)
    ) {
      return res.status(400).json({ error: 'Valid south, west, north, east, and zoom are required.', labels: [] });
    }

    if (zoom > 15.5) {
      return res.json({ labels: [] });
    }

    const latPad = Math.max(0.01, (north - south) * 0.05);
    const lngPad = Math.max(0.01, (east - west) * 0.05);
    const s = Math.max(-85, south - latPad);
    const n = Math.min(85, north + latPad);
    const fullWorldLng = east - west >= 355;
    const w = fullWorldLng ? -180 : Math.max(-180, west - lngPad);
    const e = fullWorldLng ? 180 : Math.min(180, east + lngPad);

    const tier =
      zoom <= 4.8
        ? 'country'
        : zoom <= 6.8
          ? 'state'
          : zoom <= 9.5
            ? 'district'
            : zoom <= 12.2
              ? 'city'
              : 'local';
    const cacheKey = `${tier}|${s.toFixed(2)},${w.toFixed(2)},${n.toFixed(2)},${e.toFixed(2)}`;
    const cached = viewportLabelCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < VIEWPORT_LABEL_TTL_MS) {
      return res.json({ labels: cached.data });
    }

    const inBox = (pt) => pt.lat >= s && pt.lat <= n && pt.lng >= w && pt.lng <= e;
    const mapOsmPlace = (el) => {
      const tags = el.tags || {};
      const name = tags['name:en'] || tags.name;
      if (!name || !Number.isFinite(el.lat) || !Number.isFinite(el.lon)) return null;
      const p = String(tags.place || '').toLowerCase();
      const placeType =
        p === 'country'
          ? 'Country'
          : p === 'state' || p === 'province' || p === 'region'
            ? 'State'
            : p === 'county' || p === 'district'
              ? 'District'
              : p === 'city'
                ? 'City'
                : p === 'town'
                  ? 'Town'
                  : p === 'suburb' || p === 'quarter' || p === 'neighbourhood'
                    ? 'Locality'
                    : 'Village';
      return { id: `lbl-osm-${el.id}`, name: String(name).trim(), placeType, lat: el.lat, lng: el.lon };
    };

    const latSpan = n - s;
    const lngSpan = e - w;
    let candidates = [];

    if (tier === 'country') {
      candidates = WORLD_CORE_LABELS.filter((l) => l.placeType === 'Country' && inBox(l));
      if (candidates.length < 5 && latSpan <= 80 && lngSpan <= 140) {
        const ql = `[out:json][timeout:6];node["place"="country"]["name"](${s},${w},${n},${e});out 30;`;
        const els = await queryOverpass(ql);
        if (Array.isArray(els)) {
          candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
        }
      }
    } else if (tier === 'state') {
      candidates = WORLD_CORE_LABELS.filter((l) => l.placeType === 'State' && inBox(l));
      if (candidates.length < 6) {
        candidates = [
          ...candidates,
          ...WORLD_CORE_LABELS.filter((l) => (l.placeType === 'Country' || l.placeType === 'City') && inBox(l))
        ];
      }
      if (latSpan <= 38 && lngSpan <= 55) {
        const ql = `[out:json][timeout:6];node["place"~"^(state|province|region)$"]["name"](${s},${w},${n},${e});out 30;`;
        const els = await queryOverpass(ql);
        if (Array.isArray(els)) {
          candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
        }
      }
    } else if (tier === 'district') {
      candidates = WORLD_CORE_LABELS.filter(
        (l) => (l.placeType === 'District' || l.placeType === 'City') && inBox(l)
      );
      if (candidates.length < 8 && latSpan <= 16 && lngSpan <= 24) {
        const ql = `[out:json][timeout:6];node["place"~"^(city|county|district)$"]["name"](${s},${w},${n},${e});out 40;`;
        const els = await queryOverpass(ql);
        if (Array.isArray(els)) {
          candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
        }
      }
    } else if (tier === 'city') {
      candidates = WORLD_CORE_LABELS.filter(
        (l) => (l.placeType === 'City' || l.placeType === 'District') && inBox(l)
      );
      const ql = `[out:json][timeout:6];node["place"~"^(city|town)$"]["name"](${s},${w},${n},${e});out 55;`;
      const els = await queryOverpass(ql);
      if (Array.isArray(els)) {
        candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
      }
    } else {
      const ql = `[out:json][timeout:6];node["place"~"^(city|town|village|suburb|quarter)$"]["name"](${s},${w},${n},${e});out 70;`;
      const els = await queryOverpass(ql);
      if (Array.isArray(els)) {
        candidates = els.map(mapOsmPlace).filter(Boolean);
      }
      if (candidates.length === 0) {
        candidates = WORLD_CORE_LABELS.filter(
          (l) => l.placeType !== 'Country' && l.placeType !== 'State' && inBox(l)
        );
      }
    }

    const labels = declutterLabels(candidates, s, n, 18);
    setViewportLabelCache(cacheKey, labels);
    res.json({ labels });
  } catch (err) {
    res.status(500).json({ error: err.message, labels: [] });
  }
});

// Inspect any clicked/long-pressed map coordinate or exact settlement label (real OSM + Wikipedia + GeoJSON Boundary)
router.get('/inspect-point', async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    const hintName = req.query.name ? String(req.query.name).trim() : '';
    const requestedPlaceType = req.query.placeType ? String(req.query.placeType).trim() : '';
    const userId = req.query.userId ? String(req.query.userId).trim() : '';
    const rawZoom = req.query.zoom !== undefined ? parseFloat(req.query.zoom) : NaN;
    const hasZoom = Number.isFinite(rawZoom);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ error: 'Valid lat and lng are required.' });
    }

    const fetchNominatimReverse = async (nomZoom, includePolygon = false) => {
      const ctrl = new AbortController();
      const timeoutMs = includePolygon && nomZoom && nomZoom <= 5 ? 6000 : 5000;
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const zoomParam = nomZoom ? `&zoom=${nomZoom}` : '';
        const polyThreshold = nomZoom && nomZoom <= 3 ? 0.01 : nomZoom && nomZoom <= 5 ? 0.003 : 0.0005;
        const polyParam = includePolygon ? `&polygon_geojson=1&polygon_threshold=${polyThreshold}` : '';
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}${zoomParam}${polyParam}&accept-language=en&addressdetails=1&extratags=1&namedetails=1`;
        const resp = await fetch(url, {
          headers: { 'User-Agent': WIKI_UA },
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!resp.ok) return null;
        return await resp.json();
      } catch {
        clearTimeout(timer);
        return null;
      }
    };

    const inspectExactSettlement = async (targetName, targetType, snapLat, snapLng) => {
      const pType = targetType || 'City';
      const nomZoom =
        pType === 'Country'
          ? 3
          : pType === 'State'
            ? 5
            : pType === 'District'
              ? 8
              : pType === 'City' || pType === 'Town'
                ? 10
                : 14;
      const revData = await fetchNominatimReverse(nomZoom, true);
      const addr = revData?.address || {};
      const revExtra = revData?.extratags || {};
      const nameLow = targetName.toLowerCase();

      const regionAdmin = addr.state || addr.region || addr.province || '';
      const districtAdmin = addr.state_district || addr.county || '';
      const countryAdmin = addr.country || '';

      const subPartsRaw =
        pType === 'Country'
          ? []
          : pType === 'State'
            ? [countryAdmin]
            : pType === 'District'
              ? [regionAdmin, countryAdmin]
              : [districtAdmin, regionAdmin, countryAdmin];
      const subParts = [];
      const seen = new Set([nameLow]);
      for (const part of subPartsRaw) {
        if (!part) continue;
        const low = String(part).trim().toLowerCase();
        if (!low || seen.has(low)) continue;
        seen.add(low);
        subParts.push(String(part).trim());
      }
      const subtitle = subParts.length > 0 ? `${pType} in ${subParts.join(', ')}` : pType;

      const revName = String(revData?.name || revData?.namedetails?.['name:en'] || '').trim().toLowerCase();
      const revMatchesTarget =
        Boolean(revName) && (revName === nameLow || revName.includes(nameLow) || nameLow.includes(revName));

      const aboutTags = extractRealAboutTags(revMatchesTarget ? revExtra : {});
      if (districtAdmin && districtAdmin.toLowerCase() !== nameLow && !aboutTags.some((t) => t.key === 'District')) {
        aboutTags.push({ key: 'District', value: districtAdmin });
      }
      if (regionAdmin && regionAdmin.toLowerCase() !== nameLow && !aboutTags.some((t) => t.key === 'State')) {
        aboutTags.push({ key: 'State', value: regionAdmin });
      }
      if (countryAdmin && countryAdmin.toLowerCase() !== nameLow && !aboutTags.some((t) => t.key === 'Country')) {
        aboutTags.push({ key: 'Country', value: countryAdmin });
      }

      const id =
        revMatchesTarget && revData?.osm_type && revData?.osm_id
          ? `osm-${revData.osm_type}-${revData.osm_id}`
          : `region-${pType.toLowerCase()}-${nameLow.replace(/[^a-z0-9]+/g, '-')}`;

      const regionPlace = {
        id,
        name: targetName,
        category: pType.toLowerCase(),
        subcategory: pType.toLowerCase(),
        placeType: pType,
        subtitle,
        lat: snapLat,
        lng: snapLng,
        address: subParts.length > 0 ? `${targetName}, ${subParts.join(', ')}` : targetName,
        rating: null,
        reviewCount: 0,
        price_level: null,
        amenities: [],
        aboutTags,
        isRegion: true,
        isDroppedPin: false
      };

      const ctxParts =
        pType === 'Country'
          ? []
          : pType === 'State'
            ? [countryAdmin].filter(Boolean)
            : [districtAdmin, regionAdmin, countryAdmin].filter(Boolean);
      const wikiHint = pType === 'Country' ? '' : pType === 'State' ? countryAdmin : regionAdmin || countryAdmin;
      const wikiTag = revMatchesTarget ? revExtra.wikipedia || '' : '';

      const boundaryPromise = (async () => {
        if (revMatchesTarget) {
          const direct = extractBoundaryPolygonsFromGeoJson(revData?.geojson);
          if (direct) {
            regionPlace.boundaryPolygons = direct.polygons;
            regionPlace.boundaryBounds = direct.bounds;
            return;
          }
        }
        const fallback = await fetchBoundaryPolygonFallback(targetName, ctxParts, pType, snapLat, snapLng);
        if (fallback) {
          regionPlace.boundaryPolygons = fallback.polygons;
          regionPlace.boundaryBounds = fallback.bounds;
        }
      })();

      const [wiki] = await Promise.all([fetchWikipediaSummary(targetName, wikiHint, wikiTag), boundaryPromise]);
      if (wiki) {
        regionPlace.wikiSummary = wiki.extract;
        regionPlace.wikiDescription = wiki.description;
        regionPlace.wikiUrl = wiki.articleUrl;
        regionPlace.heroPhotoUrl = wiki.originalImageUrl || wiki.thumbnailUrl;
      }

      return attachRealDbState(regionPlace, userId);
    };

    // PATH A: Exact Clicked Map Label or Search Settlement (100% accurate name, type & boundary)
    if (requestedPlaceType && hintName) {
      const exactPlace = await inspectExactSettlement(hintName, requestedPlaceType, lat, lng);
      return res.json({ place: exactPlace });
    }

    let place;

    // PATH B1: Raw Map Tap when Zoomed Out / Medium Zoom — Proximity Hit-Testing (never blindly guess a region on empty ground)
    if (hasZoom && rawZoom < 15) {
      if (rawZoom <= 6.8) {
        const coreMaxKm = rawZoom <= 4.8 ? 220 : 85;
        let closestCore = null;
        let closestCoreDist = Infinity;
        for (const item of WORLD_CORE_LABELS) {
          if (rawZoom <= 4.8 && item.placeType !== 'Country') continue;
          if (rawZoom > 4.8 && !['Country', 'State', 'City'].includes(item.placeType)) continue;
          const d = getDistanceKm(lat, lng, item.lat, item.lng);
          if (d <= coreMaxKm && d < closestCoreDist) {
            closestCoreDist = d;
            closestCore = item;
          }
        }
        if (closestCore) {
          const hitPlace = await inspectExactSettlement(
            closestCore.name,
            closestCore.placeType,
            closestCore.lat,
            closestCore.lng
          );
          return res.json({ place: hitPlace });
        }
      }

      const radiusM = rawZoom <= 6.8 ? 85000 : rawZoom <= 9 ? 14000 : rawZoom <= 12 ? 3500 : 750;
      const placeRegex =
        rawZoom <= 6.8
          ? '^(country|state|province|region|city)$'
          : '^(city|town|village|suburb|quarter)$';
      const settlementQl = `[out:json][timeout:5];node["place"~"${placeRegex}"]["name"](around:${radiusM},${lat},${lng});out 6;`;
      const notableQl =
        rawZoom >= 12
          ? `[out:json][timeout:5];(nwr["tourism"]["name"](around:90,${lat},${lng});nwr["historic"]["name"](around:90,${lat},${lng});nwr["railway"="station"]["name"](around:90,${lat},${lng});nwr["amenity"~"^(hospital|university|college|bus_station|place_of_worship|marketplace)$"]["name"](around:90,${lat},${lng}););out center 4;`
          : null;

      const [notableEls, settlementEls, revData] = await Promise.all([
        notableQl ? queryOverpass(notableQl) : Promise.resolve(null),
        queryOverpass(settlementQl),
        fetchNominatimReverse(18, false)
      ]);

      // Check notable landmark first if medium zoom
      let closestPoi = null;
      let closestPoiTags = null;
      let closestPoiDist = Infinity;
      if (Array.isArray(notableEls)) {
        for (const el of notableEls) {
          const mapped = mapOsmTagsToPlace(el, lat, lng, 'place');
          if (!mapped) continue;
          const d = getDistanceKm(lat, lng, mapped.lat, mapped.lng);
          if (d < closestPoiDist) {
            closestPoiDist = d;
            closestPoi = mapped;
            closestPoiTags = el.tags || {};
          }
        }
      }

      if (closestPoi) {
        const revExtra = revData?.extratags || {};
        place = {
          ...closestPoi,
          address: closestPoi.address || revData?.display_name || '',
          opening_hours: closestPoi.opening_hours || revExtra.opening_hours || undefined,
          phone: closestPoi.phone || revExtra.phone || revExtra['contact:phone'] || undefined,
          website: closestPoi.website || revExtra.website || revExtra['contact:website'] || undefined,
          isDroppedPin: false,
          isRegion: false
        };
        if (closestPoiTags?.wikipedia || closestPoiTags?.tourism || closestPoiTags?.historic) {
          const contextHint = revData?.address?.city || revData?.address?.state || '';
          const wiki = await fetchWikipediaSummary(place.name, contextHint, closestPoiTags?.wikipedia || '');
          if (wiki) {
            place.wikiSummary = wiki.extract;
            place.wikiDescription = wiki.description;
            place.wikiUrl = wiki.articleUrl;
            place.heroPhotoUrl = wiki.originalImageUrl || wiki.thumbnailUrl;
          }
        }
        place = attachRealDbState(place, userId);
        return res.json({ place });
      }

      // Check if user tapped close to an actual named settlement node
      let nearestSettlement = null;
      let nearestSettlementDistKm = Infinity;
      if (Array.isArray(settlementEls)) {
        for (const el of settlementEls) {
          const tags = el.tags || {};
          const sName = tags['name:en'] || tags.name;
          if (!sName || !Number.isFinite(el.lat) || !Number.isFinite(el.lon)) continue;
          const d = getDistanceKm(lat, lng, el.lat, el.lon);
          if (d < nearestSettlementDistKm) {
            nearestSettlementDistKm = d;
            const p = String(tags.place || '').toLowerCase();
            nearestSettlement = {
              name: String(sName).trim(),
              placeType:
                p === 'country'
                  ? 'Country'
                  : p === 'state' || p === 'province' || p === 'region'
                    ? 'State'
                    : p === 'county' || p === 'district'
                      ? 'District'
                      : p === 'city'
                        ? 'City'
                        : p === 'town'
                          ? 'Town'
                          : p === 'suburb' || p === 'quarter'
                            ? 'Locality'
                            : 'Village',
              lat: el.lat,
              lng: el.lon
            };
          }
        }
      }

      if (nearestSettlement && nearestSettlementDistKm <= radiusM / 1000) {
        const hitPlace = await inspectExactSettlement(
          nearestSettlement.name,
          nearestSettlement.placeType,
          nearestSettlement.lat,
          nearestSettlement.lng
        );
        return res.json({ place: hitPlace });
      }

      // Otherwise user tapped empty ground/road -> honest Dropped Pin (no fake region takeover)
      const revExtra = revData?.extratags || {};
      const revShortName =
        revData?.address?.road ||
        revData?.address?.neighbourhood ||
        revData?.address?.suburb ||
        revData?.address?.village ||
        revData?.address?.town ||
        revData?.address?.city ||
        hintName ||
        `Dropped Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      place = attachRealDbState(
        {
          id: `pin-${lat.toFixed(4)}-${lng.toFixed(4)}`,
          name: hintName || revShortName,
          category: 'place',
          subcategory: 'dropped_pin',
          lat,
          lng,
          address: revData?.display_name || '',
          rating: null,
          reviewCount: 0,
          price_level: null,
          amenities: [],
          aboutTags: extractRealAboutTags(revExtra),
          isDroppedPin: true,
          isRegion: false
        },
        userId
      );
      return res.json({ place });
    }

    // PATH B2: Close-up Zoom (Street / Building / Exact POI View) or No Zoom Passed
    const ql = `[out:json][timeout:6];nwr["name"](around:65,${lat},${lng});out center 5;`;
    const [osmElements, revData] = await Promise.all([queryOverpass(ql), fetchNominatimReverse(18, true)]);

    // Find closest named OSM element within 65m
    let closestPoi = null;
    let closestTags = null;
    let closestDist = Infinity;
    if (Array.isArray(osmElements)) {
      for (const el of osmElements) {
        const mapped = mapOsmTagsToPlace(el, lat, lng, 'place');
        if (!mapped) continue;
        const d = getDistanceKm(lat, lng, mapped.lat, mapped.lng);
        if (d < closestDist) {
          closestDist = d;
          closestPoi = mapped;
          closestTags = el.tags || {};
        }
      }
    }

    const revAddr = revData?.display_name || '';
    const revExtra = revData?.extratags || {};
    const revType = String(revData?.addresstype || revData?.type || '').toLowerCase();
    const isAdminSettlement = [
      'city',
      'town',
      'village',
      'suburb',
      'municipality',
      'state_district',
      'state',
      'administrative'
    ].includes(revType);

    const revShortName =
      revData?.name ||
      revData?.namedetails?.['name:en'] ||
      revData?.namedetails?.name ||
      revData?.address?.amenity ||
      revData?.address?.tourism ||
      revData?.address?.shop ||
      revData?.address?.building ||
      revData?.address?.road ||
      revData?.address?.neighbourhood ||
      revData?.address?.suburb ||
      revData?.address?.village ||
      revData?.address?.town ||
      revData?.address?.city ||
      hintName ||
      `Dropped Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

    if (closestPoi) {
      place = {
        ...closestPoi,
        address: closestPoi.address || revAddr,
        opening_hours: closestPoi.opening_hours || revExtra.opening_hours || undefined,
        phone: closestPoi.phone || revExtra.phone || revExtra['contact:phone'] || undefined,
        website: closestPoi.website || revExtra.website || revExtra['contact:website'] || undefined,
        isDroppedPin: false,
        isRegion: false
      };
      if (closestTags?.wikipedia || closestTags?.tourism || closestTags?.historic) {
        const contextHint = revData?.address?.city || revData?.address?.state || '';
        const wiki = await fetchWikipediaSummary(place.name, contextHint, closestTags?.wikipedia || '');
        if (wiki) {
          place.wikiSummary = wiki.extract;
          place.wikiDescription = wiki.description;
          place.wikiUrl = wiki.articleUrl;
          place.heroPhotoUrl = wiki.originalImageUrl || wiki.thumbnailUrl;
        }
      }
    } else if (isAdminSettlement) {
      const tierLevel =
        revType === 'state'
          ? 'state'
          : revType === 'state_district' || revType === 'county'
            ? 'district'
            : revType === 'suburb' || revType === 'village' || revType === 'hamlet'
              ? 'local'
              : 'city';
      const { place: regionPlace, wikiContextHint, osmWikipediaTag } = buildRegionPlace({
        lat,
        lng,
        revData,
        hintName,
        nomZoom: tierLevel === 'state' ? 5 : tierLevel === 'district' ? 8 : tierLevel === 'local' ? 14 : 10,
        preferLocalArea: tierLevel === 'local',
        tierLevel
      });
      const [wiki] = await Promise.all([
        fetchWikipediaSummary(regionPlace.name, wikiContextHint, osmWikipediaTag),
        attachRegionBoundary(regionPlace, revData, revData?.address || {}, lat, lng)
      ]);
      if (wiki) {
        regionPlace.wikiSummary = wiki.extract;
        regionPlace.wikiDescription = wiki.description;
        regionPlace.wikiUrl = wiki.articleUrl;
        regionPlace.heroPhotoUrl = wiki.originalImageUrl || wiki.thumbnailUrl;
      }
      place = regionPlace;
    } else {
      const mergedAbout = extractRealAboutTags(revExtra);
      const amenities = [];
      if (revExtra.cuisine) amenities.push(`Cuisine: ${revExtra.cuisine}`);
      if (revExtra.wheelchair === 'yes') amenities.push('Wheelchair Access');
      if (revExtra.internet_access === 'wlan' || revExtra.internet_access === 'yes') amenities.push('Free WiFi');
      place = {
        id: `pin-${lat.toFixed(4)}-${lng.toFixed(4)}`,
        name: hintName || revShortName,
        category: revData?.category || 'place',
        subcategory: revData?.type || 'dropped_pin',
        lat,
        lng,
        address: revAddr,
        opening_hours: revExtra.opening_hours || undefined,
        phone: revExtra.phone || revExtra['contact:phone'] || undefined,
        website: revExtra.website || revExtra['contact:website'] || undefined,
        rating: null,
        reviewCount: 0,
        price_level: null,
        amenities,
        aboutTags: mergedAbout,
        isDroppedPin: true,
        isRegion: false
      };
    }

    place = attachRealDbState(place, userId);
    res.json({ place });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get & Upsert Saved Places & Custom Labels per user
router.get('/user-pins/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    const rows = db
      .prepare(
        "SELECT user_id, place_id, name, address, lat, lng, category, is_saved, custom_label, updated_at FROM user_place_pins WHERE user_id = ? AND (is_saved = 1 OR custom_label != '') ORDER BY updated_at DESC"
      )
      .all(userId);
    res.json({
      pins: rows.map((r) => ({
        userId: r.user_id,
        placeId: r.place_id,
        name: r.name,
        address: r.address,
        lat: r.lat,
        lng: r.lng,
        category: r.category,
        isSaved: Boolean(r.is_saved),
        customLabel: r.custom_label || '',
        updatedAt: r.updated_at
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/user-pins', (req, res) => {
  try {
    const {
      userId,
      placeId,
      name,
      address = '',
      lat,
      lng,
      category = 'place',
      isSaved = false,
      customLabel = ''
    } = req.body || {};

    if (!userId || !placeId || !name || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return res.status(400).json({ error: 'userId, placeId, name, lat, and lng are required.' });
    }

    const cleanLabel = String(customLabel || '').trim();
    const savedFlag = isSaved ? 1 : 0;

    if (!savedFlag && !cleanLabel) {
      db.prepare('DELETE FROM user_place_pins WHERE user_id = ? AND place_id = ?').run(userId, placeId);
    } else {
      db.ensureGuestUser(userId, 'Traveler');
      db.prepare(`
        INSERT INTO user_place_pins (user_id, place_id, name, address, lat, lng, category, is_saved, custom_label, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id, place_id) DO UPDATE SET
          name = excluded.name,
          address = excluded.address,
          lat = excluded.lat,
          lng = excluded.lng,
          category = excluded.category,
          is_saved = excluded.is_saved,
          custom_label = excluded.custom_label,
          updated_at = CURRENT_TIMESTAMP
      `).run(userId, placeId, String(name).trim(), String(address || ''), Number(lat), Number(lng), category || 'place', savedFlag, cleanLabel);
    }

    const rows = db
      .prepare(
        "SELECT user_id, place_id, name, address, lat, lng, category, is_saved, custom_label, updated_at FROM user_place_pins WHERE user_id = ? AND (is_saved = 1 OR custom_label != '') ORDER BY updated_at DESC"
      )
      .all(userId);
    const pins = rows.map((r) => ({
      userId: r.user_id,
      placeId: r.place_id,
      name: r.name,
      address: r.address,
      lat: r.lat,
      lng: r.lng,
      category: r.category,
      isSaved: Boolean(r.is_saved),
      customLabel: r.custom_label || '',
      updatedAt: r.updated_at
    }));
    const pin = pins.find((p) => p.placeId === placeId) || {
      userId,
      placeId,
      name,
      address,
      lat: Number(lat),
      lng: Number(lng),
      category,
      isSaved: false,
      customLabel: ''
    };
    res.json({ success: true, pin, pins });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get & Add User Reviews for any Map Place
router.get('/:placeId/reviews', (req, res) => {
  try {
    const { placeId } = req.params;
    const reviews = db
      .prepare('SELECT id, place_id, user_id, user_name, rating, comment, created_at FROM place_reviews WHERE place_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(placeId);
    const avg = reviews.length
      ? Math.round((reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviews.length) * 10) / 10
      : null;
    res.json({ reviews, avgRating: avg });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:placeId/reviews', (req, res) => {
  try {
    const { placeId } = req.params;
    const { userId, userName, rating, comment } = req.body || {};
    if (!userId || !rating) {
      return res.status(400).json({ error: 'userId and rating are required.' });
    }
    const numRating = Math.min(5, Math.max(1, Number(rating)));
    db.ensureGuestUser(userId, userName);
    const id = 'rev-' + Date.now();
    db.prepare(
      'INSERT INTO place_reviews (id, place_id, user_id, user_name, rating, comment) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, placeId, userId, userName || 'Traveler', numRating, (comment || '').trim());

    const reviews = db
      .prepare('SELECT id, place_id, user_id, user_name, rating, comment, created_at FROM place_reviews WHERE place_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(placeId);
    const avg = Math.round((reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / reviews.length) * 10) / 10;
    res.json({ success: true, reviews, avgRating: avg });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get & Post TripSync Traveler Updates for any Map Place
router.get('/:placeId/updates', (req, res) => {
  try {
    const { placeId } = req.params;
    const updates = db
      .prepare('SELECT id, place_id, user_id, user_name, text, created_at FROM place_updates WHERE place_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(placeId);
    res.json({ updates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:placeId/updates', (req, res) => {
  try {
    const { placeId } = req.params;
    const { userId, userName, text } = req.body || {};
    const cleanText = String(text || '').trim();
    if (!userId || !cleanText) {
      return res.status(400).json({ error: 'userId and update text are required.' });
    }
    db.ensureGuestUser(userId, userName);
    const id = 'upd-' + Date.now();
    db.prepare(
      'INSERT INTO place_updates (id, place_id, user_id, user_name, text) VALUES (?, ?, ?, ?, ?)'
    ).run(id, placeId, userId, userName || 'Traveler', cleanText);

    const updates = db
      .prepare('SELECT id, place_id, user_id, user_name, text, created_at FROM place_updates WHERE place_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(placeId);
    res.json({ success: true, updates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get & Upload TripSync Traveler Photos for any Map Place
router.get('/:placeId/photos', (req, res) => {
  try {
    const { placeId } = req.params;
    const photos = db
      .prepare('SELECT id, place_id, user_id, user_name, image_data, caption, created_at FROM place_photos WHERE place_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(placeId);
    res.json({ photos });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:placeId/photos', (req, res) => {
  try {
    const { placeId } = req.params;
    const { userId, userName, imageData, caption = '' } = req.body || {};
    const imgStr = String(imageData || '');
    if (!userId || !imgStr.startsWith('data:image/')) {
      return res.status(400).json({ error: 'userId and valid base64 imageData are required.' });
    }
    if (imgStr.length > 600000) {
      return res.status(413).json({ error: 'Image is too large. Please pick a smaller photo.' });
    }
    db.ensureGuestUser(userId, userName);
    const id = 'pho-' + Date.now();
    db.prepare(
      'INSERT INTO place_photos (id, place_id, user_id, user_name, image_data, caption) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, placeId, userId, userName || 'Traveler', imgStr, String(caption || '').trim());

    const photos = db
      .prepare('SELECT id, place_id, user_id, user_name, image_data, caption, created_at FROM place_photos WHERE place_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(placeId);
    res.json({ success: true, photos });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

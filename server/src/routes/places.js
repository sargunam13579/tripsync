const express = require('express');
const db = require('../database/db');
const { getDistanceKm } = require('../services/meetingPointAlgorithm');
const { runSmartSearch } = require('../services/smartSearchEngine');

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
    placeType === 'State' || placeType === 'Country'
      ? 550
      : placeType === 'District' || placeType === 'City'
        ? 85
        : 25;

  let result = null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&polygon_geojson=1&polygon_threshold=0.0005&limit=4&accept-language=en`;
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

// Real Indian States/UTs, all 38 Tamil Nadu Districts & major Indian Cities for instant 0ms zoom-adaptive map labels
const INDIA_CORE_LABELS = [
  // States & UTs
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

const LABEL_PRIORITY = { State: 6, Country: 6, City: 5, District: 4, Town: 3, Locality: 2, Village: 1, Neighborhood: 1 };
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
    const tooClose = kept.some(
      (k) => Math.hypot(k.lat - item.lat, k.lng - item.lng) < minDeg
    );
    if (tooClose) continue;
    seenNames.add(nameKey);
    kept.push(item);
    if (kept.length >= maxCount) break;
  }
  return kept;
}

// Viewport zoom-adaptive clickable settlement labels (State / District / City / Town / Locality / Village)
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

    const latPad = (north - south) * 0.05;
    const lngPad = (east - west) * 0.05;
    const s = south - latPad;
    const w = west - lngPad;
    const n = north + latPad;
    const e = east + lngPad;

    const tier = zoom <= 6.5 ? 'state' : zoom <= 9.5 ? 'district' : zoom <= 12.2 ? 'city' : 'local';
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
        p === 'state'
          ? 'State'
          : p === 'city'
            ? 'City'
            : p === 'town'
              ? 'Town'
              : p === 'suburb'
                ? 'Locality'
                : 'Village';
      return { id: `lbl-osm-${el.id}`, name: String(name).trim(), placeType, lat: el.lat, lng: el.lon };
    };

    let candidates = [];

    if (tier === 'state') {
      candidates = INDIA_CORE_LABELS.filter((l) => l.placeType === 'State' && inBox(l));
      if (candidates.length < 2) {
        const ql = `[out:json][timeout:6];node["place"="state"]["name"](${s},${w},${n},${e});out 25;`;
        const els = await queryOverpass(ql);
        if (Array.isArray(els)) {
          candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
        }
      }
    } else if (tier === 'district') {
      candidates = INDIA_CORE_LABELS.filter(
        (l) => (l.placeType === 'District' || l.placeType === 'City') && inBox(l)
      );
      if (candidates.length < 3) {
        const ql = `[out:json][timeout:6];node["place"="city"]["name"](${s},${w},${n},${e});out 30;`;
        const els = await queryOverpass(ql);
        if (Array.isArray(els)) {
          candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
        }
      }
    } else if (tier === 'city') {
      candidates = INDIA_CORE_LABELS.filter(
        (l) => (l.placeType === 'City' || l.placeType === 'District') && inBox(l)
      );
      const ql = `[out:json][timeout:6];node["place"~"^(city|town)$"]["name"](${s},${w},${n},${e});out 55;`;
      const els = await queryOverpass(ql);
      if (Array.isArray(els)) {
        candidates = [...candidates, ...els.map(mapOsmPlace).filter(Boolean)];
      }
    } else {
      const ql = `[out:json][timeout:6];node["place"~"^(city|town|village|suburb)$"]["name"](${s},${w},${n},${e});out 70;`;
      const els = await queryOverpass(ql);
      if (Array.isArray(els)) {
        candidates = els.map(mapOsmPlace).filter(Boolean);
      }
      if (candidates.length === 0) {
        candidates = INDIA_CORE_LABELS.filter((l) => l.placeType !== 'State' && inBox(l));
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
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const zoomParam = nomZoom ? `&zoom=${nomZoom}` : '';
        const polyParam = includePolygon ? '&polygon_geojson=1&polygon_threshold=0.0005' : '';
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
        pType === 'State' || pType === 'Country'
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

      const subPartsRaw =
        pType === 'State'
          ? [addr.country || 'India']
          : pType === 'District'
            ? [addr.state, addr.country || 'India']
            : [addr.state_district, addr.state, addr.country || 'India'];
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
      if (addr.state_district && addr.state_district.toLowerCase() !== nameLow && !aboutTags.some((t) => t.key === 'District')) {
        aboutTags.push({ key: 'District', value: addr.state_district });
      }
      if (addr.state && addr.state.toLowerCase() !== nameLow && !aboutTags.some((t) => t.key === 'State')) {
        aboutTags.push({ key: 'State', value: addr.state });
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

      const ctxParts = [addr.state_district, addr.state, addr.country || 'India'].filter(Boolean);
      const wikiHint = pType === 'State' ? 'India' : addr.state || addr.country || 'India';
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
      const radiusM = rawZoom <= 9 ? 14000 : rawZoom <= 12 ? 3500 : 750;
      const settlementQl = `[out:json][timeout:5];node["place"~"^(city|town|village|suburb)$"]["name"](around:${radiusM},${lat},${lng});out 6;`;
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
              placeType: p === 'city' ? 'City' : p === 'town' ? 'Town' : p === 'suburb' ? 'Locality' : 'Village',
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

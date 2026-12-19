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

  const placeId = `osm-${el.type}-${el.id}`;
  let avgRating = 4.2;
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
    address: addressParts.join(', ') || tags['addr:full'] || 'OpenStreetMap Verified Location',
    opening_hours: tags.opening_hours || (rawAmenity === 'fuel' || rawAmenity === 'hospital' ? '24/7' : undefined),
    phone: tags.phone || tags['contact:phone'] || tags['contact:mobile'] || undefined,
    website: tags.website || tags['contact:website'] || undefined,
    rating: avgRating,
    reviewCount,
    price_level: 2,
    amenities,
    distanceKm: Math.round(getDistanceKm(centerLat, centerLng, lat, lng) * 10) / 10
  };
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

module.exports = router;

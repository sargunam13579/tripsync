const express = require('express');
const db = require('../database/db');
const { getDistanceKm } = require('../services/meetingPointAlgorithm');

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

module.exports = router;

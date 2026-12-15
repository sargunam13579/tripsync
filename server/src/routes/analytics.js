const express = require('express');
const db = require('../database/db');
const { getDistanceKm } = require('../services/meetingPointAlgorithm');

const router = express.Router();

router.get('/:tripId', (req, res) => {
  try {
    const { tripId } = req.params;
    const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const stops = db.prepare('SELECT * FROM trip_stops WHERE trip_id = ? ORDER BY stop_order ASC').all(tripId);
    const expenses = db.prepare('SELECT * FROM expenses WHERE trip_id = ?').all(tripId);
    const members = db.prepare('SELECT COUNT(*) as count FROM trip_members WHERE trip_id = ?').get(tripId).count;

    const totalExpense = expenses.reduce((sum, e) => sum + e.amount, 0);

    // Calculate real Haversine path distance: start -> stops -> destination
    const waypoints = [
      { lat: trip.start_lat || 13.0827, lng: trip.start_lng || 80.2707 },
      ...stops.map(s => ({ lat: s.lat, lng: s.lng })),
      { lat: trip.dest_lat || 11.9416, lng: trip.dest_lng || 79.8083 }
    ];

    let totalDistanceKm = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
      totalDistanceKm += getDistanceKm(
        waypoints[i].lat,
        waypoints[i].lng,
        waypoints[i + 1].lat,
        waypoints[i + 1].lng
      );
    }
    // Apply ~1.2x road curvature factor over straight-line Haversine distance
    totalDistanceKm = Math.round(totalDistanceKm * 1.2 * 10) / 10;
    const totalTimeMins = Math.max(15, Math.round((totalDistanceKm / 50) * 60));
    const estimatedFuelLiters = Math.round((totalDistanceKm / 15) * 10) / 10;
    const estimatedFuelCost = Math.round(estimatedFuelLiters * 102);

    res.json({
      analytics: {
        tripName: trip.name,
        destination: trip.destination,
        membersCount: members,
        stopsCount: stops.length,
        totalDistanceKm,
        totalTimeMins,
        estimatedFuelLiters,
        estimatedFuelCost,
        totalExpenses: Math.round(totalExpense * 100) / 100,
        perMemberExpense: Math.round(totalExpense / Math.max(1, members)),
        stopsVisited: stops
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;

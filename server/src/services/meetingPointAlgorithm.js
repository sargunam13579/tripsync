// Haversine formula for distance in kilometers
function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Estimate travel time in minutes assuming average speed (e.g. 50 km/h)
function estimateTravelTimeMins(distanceKm, speedKmH = 50) {
  return Math.round((distanceKm / speedKmH) * 60);
}

/**
 * Calculates optimal optional meeting point recommendations for a group.
 * @param {Array<{userId: string, name: string, lat: number, lng: number}>} members 
 * @param {{lat: number, lng: number, name: string}} destination 
 * @param {Array<Object>} candidates - Potential places (petrol stations, plazas, restaurants, towns)
 */
function recommendMeetingPoints(members, destination, candidates = []) {
  if (!members || members.length === 0) return [];

  // Calculate geometric centroid of members
  let sumLat = 0, sumLng = 0;
  members.forEach(m => {
    sumLat += m.lat;
    sumLng += m.lng;
  });
  const avgLat = sumLat / members.length;
  const avgLng = sumLng / members.length;

  // Default candidate pool if none provided
  const pool = candidates.length > 0 ? candidates : [
    {
      id: 'mp-1',
      name: 'Chengalpattu Plaza & Rest Stop',
      category: 'Rest Stop & Highway Food Court',
      lat: avgLat + 0.04,
      lng: avgLng + 0.03,
      rating: 4.6,
      amenities: ['Parking', 'Restrooms', '24/7 Food Court', 'Petrol Station'],
      safetyScore: 9.5
    },
    {
      id: 'mp-2',
      name: 'Tambaram Highway Junction Hub',
      category: 'Food Court & EV Station',
      lat: avgLat - 0.03,
      lng: avgLng - 0.02,
      rating: 4.4,
      amenities: ['EV Charger', 'Coffee Shop', 'Parking', 'Restrooms'],
      safetyScore: 9.0
    },
    {
      id: 'mp-3',
      name: 'Tindivanam Highway Food Plaza',
      category: 'Highway Restaurant & Fuel',
      lat: avgLat + (destination.lat - avgLat) * 0.4,
      lng: avgLng + (destination.lng - avgLng) * 0.4,
      rating: 4.5,
      amenities: ['Restaurants', 'Mechanic', 'Large Parking'],
      safetyScore: 8.8
    }
  ];

  // Evaluate each candidate
  const evaluated = pool.map(candidate => {
    let totalDetourKm = 0;
    let totalDetourMins = 0;
    const memberBreakdown = [];

    members.forEach(m => {
      // Direct distance member -> destination
      const directDist = getDistanceKm(m.lat, m.lng, destination.lat, destination.lng);
      const directTime = estimateTravelTimeMins(directDist);

      // Distance member -> candidate -> destination
      const memberToCandDist = getDistanceKm(m.lat, m.lng, candidate.lat, candidate.lng);
      const candToDestDist = getDistanceKm(candidate.lat, candidate.lng, destination.lat, destination.lng);
      const viaCandDist = memberToCandDist + candToDestDist;
      const viaCandTime = estimateTravelTimeMins(viaCandDist);

      const detourMins = Math.max(0, viaCandTime - directTime);
      const detourKm = Math.max(0, Math.round((viaCandDist - directDist) * 10) / 10);

      totalDetourKm += detourKm;
      totalDetourMins += detourMins;

      memberBreakdown.push({
        name: m.name,
        distToMeetingPointKm: Math.round(memberToCandDist * 10) / 10,
        timeToMeetingPointMins: estimateTravelTimeMins(memberToCandDist),
        detourMins
      });
    });

    const avgDetourMins = Math.round(totalDetourMins / members.length);
    const score = (100 - (avgDetourMins * 3)) + ((candidate.rating || 4) * 5) + ((candidate.safetyScore || 8) * 2);

    // Build human readable rationale
    const reasons = [
      `+${avgDetourMins} min average detour per member`,
      `Central relative to current positions`,
      `Includes ${candidate.amenities ? candidate.amenities.slice(0, 3).join(', ') : 'Restrooms & Parking'}`
    ];

    return {
      ...candidate,
      totalDetourMins,
      avgDetourMins,
      score: Math.max(10, Math.round(score)),
      rationale: reasons,
      memberBreakdown
    };
  });

  // Sort candidates by score descending
  evaluated.sort((a, b) => b.score - a.score);

  return evaluated;
}

/**
 * Traveling Salesperson Problem (TSP) heuristic for reordering multi-stop trips
 */
function optimizeStopOrder(startLocation, stops) {
  if (!stops || stops.length <= 1) return stops;

  const unvisited = [...stops];
  const ordered = [];
  let currentLoc = startLocation;

  while (unvisited.length > 0) {
    let nearestIdx = 0;
    let minDist = Infinity;

    for (let i = 0; i < unvisited.length; i++) {
      const dist = getDistanceKm(currentLoc.lat, currentLoc.lng, unvisited[i].lat, unvisited[i].lng);
      if (dist < minDist) {
        minDist = dist;
        nearestIdx = i;
      }
    }

    const nextStop = unvisited.splice(nearestIdx, 1)[0];
    ordered.push(nextStop);
    currentLoc = nextStop;
  }

  // Assign updated stop_order indices
  return ordered.map((s, idx) => ({ ...s, stop_order: idx + 1 }));
}

module.exports = {
  getDistanceKm,
  estimateTravelTimeMins,
  recommendMeetingPoints,
  optimizeStopOrder
};

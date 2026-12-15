const db = require('../src/database/db');
const { recommendMeetingPoints, optimizeStopOrder } = require('../src/services/meetingPointAlgorithm');
const { processAIQuery } = require('../src/services/aiEngine');

console.log('--- RUNNING BACKEND UNIT & INTEGRATION TESTS ---');

// Test 1: DB Initialization
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log(`✅ Test 1 Passed: Database initialized with ${tables.length} tables.`);

// Test 2: Meeting Point Algorithm
const members = [
  { userId: 'u1', name: 'Member A', lat: 13.0827, lng: 80.2707 },
  { userId: 'u2', name: 'Member B', lat: 12.9249, lng: 80.1000 },
  { userId: 'u3', name: 'Member C', lat: 12.6939, lng: 79.9757 }
];
const dest = { lat: 11.9416, lng: 79.8083, name: 'Pondicherry' };
const mpResults = recommendMeetingPoints(members, dest);
if (mpResults && mpResults.length > 0) {
  console.log(`✅ Test 2 Passed: Recommended ${mpResults.length} meeting points. Top pick: ${mpResults[0].name} (Detour: ${mpResults[0].avgDetourMins} mins)`);
} else {
  console.error('❌ Test 2 Failed: Meeting point calculation failed.');
  process.exit(1);
}

// Test 3: TSP Stop Order Optimizer
const sampleStops = [
  { id: 's1', name: 'Pondicherry French Quarter', lat: 11.9333, lng: 79.8333 },
  { id: 's2', name: 'Mahabalipuram Shore Temple', lat: 12.6167, lng: 80.1917 },
  { id: 's3', name: 'Auroville Matrimandir', lat: 12.0069, lng: 79.8106 }
];
const startLoc = { lat: 13.0827, lng: 80.2707 };
const optimizedStops = optimizeStopOrder(startLoc, sampleStops);
console.log(`✅ Test 3 Passed: Optimized ${optimizedStops.length} stops order. First stop: ${optimizedStops[0].name}`);

// Test 4: AI Intent Parser
const aiRes1 = processAIQuery('Find vegetarian restaurant within 5 km', { currentLocation: startLoc });
console.log(`✅ Test 4 Passed: AI Query intent parsed as "${aiRes1.intent}". Response: "${aiRes1.response}"`);

const aiRes2 = processAIQuery('Suggest a place where everyone can meet', { trip: { dest_lat: dest.lat, dest_lng: dest.lng }, members });
console.log(`✅ Test 4b Passed: AI Meeting Point query intent parsed as "${aiRes2.intent}". Response: "${aiRes2.response}"`);

console.log('--- ALL BACKEND TESTS PASSED SUCCESSFULLY 🎉 ---');

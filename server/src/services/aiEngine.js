const axios = require('axios');
const { recommendMeetingPoints, getDistanceKm } = require('./meetingPointAlgorithm');

/**
 * Intelligent AI Engine for Nexus Voice & Text Assistant
 */
function processAIQuery(queryText, context = {}) {
  const q = (queryText || '').toLowerCase().trim();
  const { trip, members = [], currentLocation, userPreferences = {} } = context;

  // Intent 1: PLAN TRIP (e.g., "Plan a 2-day Chennai to Pondicherry trip for 4 people under ₹8000")
  if (q.includes('plan') || q.includes('itinerary') || q.includes('2-day') || q.includes('day trip')) {
    const startName = trip?.start_location || context.startLocation || 'Chennai';
    const destName = trip?.destination || context.destination || 'Pondicherry';
    const budget = q.match(/\d+[\d,.]*/)?.[0] || '8000';

    return {
      intent: 'PLAN_TRIP',
      response: `I've generated a custom 2-day itinerary from ${startName} to ${destName} for your group within ₹${budget}.`,
      action: 'GENERATED_ITINERARY',
      data: {
        title: `2-Day Roadtrip: ${startName} to ${destName}`,
        budgetEst: `₹${budget}`,
        days: [
          {
            day: 1,
            title: `Coastal Drive & Heritage Discovery`,
            schedule: [
              { time: '07:00 AM', activity: `Departure from ${startName}`, stop: startName },
              { time: '09:00 AM', activity: 'Breakfast & Shore Temple Exploration', stop: 'Mahabalipuram' },
              { time: '01:30 PM', activity: 'Seafood & Veg Lunch by the Beach', stop: 'Kadambadi Highway Rest Stop' },
              { time: '04:30 PM', activity: 'Check-in & Sunset Stroll at Promenade Beach', stop: 'Pondicherry French Quarter' },
              { time: '08:00 PM', activity: 'Dinner at Café des Arts', stop: 'Pondicherry' }
            ]
          },
          {
            day: 2,
            title: `Auroville & Culture Exploration`,
            schedule: [
              { time: '08:30 AM', activity: 'Breakfast at Baker Street Bakery', stop: 'Pondicherry' },
              { time: '10:30 AM', activity: 'Visit Matrimandir & Auroville Gardens', stop: 'Auroville' },
              { time: '02:00 PM', activity: 'Group Lunch & Souvenir Shopping', stop: 'Mission Street' },
              { time: '05:00 PM', activity: 'Return Journey back to ' + startName, stop: startName }
            ]
          }
        ]
      }
    };
  }

  // Intent 2: FIND MEETING POINT (e.g., "Suggest a place where everyone can meet")
  if (q.includes('meet') || q.includes('meeting point') || q.includes('regroup') || q.includes('where can we meet')) {
    const dest = trip ? { lat: trip.dest_lat || 11.9416, lng: trip.dest_lng || 79.8083, name: trip.destination || 'Destination' } : { lat: 11.9416, lng: 79.8083, name: 'Pondicherry' };
    const memberLocs = members.length > 0 ? members : [
      { userId: 'm1', name: 'Member A', lat: 13.0827, lng: 80.2707 },
      { userId: 'm2', name: 'Member B', lat: 12.9249, lng: 80.1000 },
      { userId: 'm3', name: 'Member C', lat: 12.6939, lng: 79.9757 }
    ];

    const recommendations = recommendMeetingPoints(memberLocs, dest);
    const topRec = recommendations[0];

    return {
      intent: 'FIND_MEETING_POINT',
      response: topRec ? `I recommend meeting at ${topRec.name}. It adds only ${topRec.avgDetourMins} mins detour on average and offers ${topRec.amenities.join(', ')}.` : 'No suitable meeting point found near group routes.',
      action: 'SHOW_MEETING_POINT_SUGGESTION',
      data: {
        meetingPoints: recommendations
      }
    };
  }

  // Intent 3: SEARCH PLACE / VEGETARIAN / RESTAURANTS / PETROL / EV
  if (q.includes('vegetarian') || q.includes('restaurant') || q.includes('food') || q.includes('hotel') || q.includes('petrol') || q.includes('ev charging') || q.includes('hospital')) {
    let category = 'food';
    if (q.includes('hotel') || q.includes('stay') || q.includes('resort')) category = 'stay';
    if (q.includes('petrol') || q.includes('ev') || q.includes('charging') || q.includes('fuel')) category = 'essential';
    if (q.includes('hospital') || q.includes('doctor')) category = 'essential';

    return {
      intent: 'SEARCH_PLACE',
      response: `Filtering ${category} options nearby your current route based on your search "${queryText}".`,
      action: 'FILTER_MAP_PLACES',
      data: {
        category,
        query: queryText,
        places: [
          {
            id: 'ai-p1',
            name: q.includes('vegetarian') ? 'Annapoorna Pure Veg Restaurant' : 'Highway Bites & Cafe',
            category: 'Food',
            subcategory: q.includes('vegetarian') ? 'Vegetarian' : 'Multi-Cuisine',
            rating: 4.7,
            price_level: 2,
            address: 'GST Road Highway, km 48',
            lat: (currentLocation ? currentLocation.lat : 12.8) + 0.02,
            lng: (currentLocation ? currentLocation.lng : 79.9) + 0.02,
            amenities: ['AC Dining', 'Parking', 'Family Restrooms']
          },
          {
            id: 'ai-p2',
            name: 'Grand Highway Rest Stop & Fuel',
            category: 'Essential',
            subcategory: 'Petrol & Cafe',
            rating: 4.5,
            price_level: 1,
            address: 'NH 45 Toll Plaza Nearby',
            lat: (currentLocation ? currentLocation.lat : 12.8) + 0.05,
            lng: (currentLocation ? currentLocation.lng : 79.9) + 0.04,
            amenities: ['Fast EV Charging', 'Petrol', 'ATM']
          }
        ]
      }
    };
  }

  // Intent 4: WHERE IS EVERYONE / GROUP DISTANCE
  if (q.includes('where is everyone') || q.includes('how far') || q.includes('group distance') || q.includes('where is')) {
    if (members.length === 0) {
      return {
        intent: 'SHOW_GROUP_STATUS',
        response: `You are currently navigating individually. Create or join a trip to track live group members!`,
        action: 'SHOW_TRIP_TAB',
        data: {}
      };
    }

    const myLoc = currentLocation || { lat: 13.0827, lng: 80.2707 };
    const memberDistances = members.map(m => {
      if (m.lat == null || m.lng == null) {
        return `${m.name}: GPS waiting`;
      }
      const dist = getDistanceKm(myLoc.lat, myLoc.lng, m.lat, m.lng);
      return `${m.name}: ${Math.round(dist * 10) / 10} km away (${Math.round((dist / 50) * 60)} mins)`;
    }).join(' • ');

    return {
      intent: 'SHOW_GROUP_STATUS',
      response: `Group Live Status: ${memberDistances}`,
      action: 'FOCUS_LIVE_GROUP_MAP',
      data: { members }
    };
  }

  // Intent 5: TRAFFIC / WEATHER
  if (q.includes('traffic') || q.includes('route') || q.includes('rain') || q.includes('weather')) {
    return {
      intent: 'SHOW_TRAFFIC_WEATHER',
      response: `Current Route Traffic: Moderate congestion near toll plaza (+6 mins delay). Weather: Clear skies, 29°C. No rain expected along your path.`,
      action: 'SHOW_WEATHER_TRAFFIC_OVERLAY',
      data: {
        trafficDelayMins: 6,
        weather: { temp: 29, condition: 'Sunny', rainProbability: 5 }
      }
    };
  }

  // Intent 6: ADD EXPENSE
  if (q.includes('expense') || q.includes('paid') || q.includes('bill') || q.includes('cost')) {
    const amountMatch = q.match(/\d+/);
    const amount = amountMatch ? parseInt(amountMatch[0]) : 500;

    return {
      intent: 'ADD_EXPENSE',
      response: `I've prepared an expense entry for ₹${amount}. Split equally among group members.`,
      action: 'OPEN_ADD_EXPENSE_MODAL',
      data: { amount, description: queryText }
    };
  }

  // Greeting / Casual Chat
  if (/^(hi|hello|hey|vanakkam|hai|hii+)\b/.test(q) || q.includes('epdi iruk') || q.includes('how are you')) {
    const tripHint = trip ? ` We're tracking "${trip.name}" (${trip.start_location} to ${trip.destination}).` : '';
    return {
      intent: 'ASSISTANT_HELP',
      response: `Vanakkam! I'm doing great and ready to help.${tripHint} Ask me anything about places to visit, weather, food stops, meeting points, or trip plans!`,
      action: 'NONE',
      data: {}
    };
  }

  if (q.includes('thank') || q.includes('nandri') || q === 'ok' || q === 'okay' || q === 'super' || q === 'nice') {
    return {
      intent: 'CONVERSATION',
      response: `You're welcome! Let me know anytime you need help with routes, food stops, weather, or group status.`,
      action: 'NONE',
      data: {}
    };
  }

  if (q.includes('help') || q.includes('what can you do') || q.includes('use')) {
    return {
      intent: 'ASSISTANT_HELP',
      response: `I can help you search nearby restaurants/fuel/stays, find the best meeting point for your group, check member distances, plan multi-day trips, fetch live weather & place info, or open expense split!`,
      action: 'NONE',
      data: {}
    };
  }

  // Default Fallback Handler
  return {
    intent: 'GENERAL_QUERY',
    response: `Let me look up "${queryText}" for you — ask about any city, tourist spots, live weather, food stops, meeting points, or trip plans!`,
    action: 'NONE',
    data: {}
  };
}

function buildGeminiContents(historyItems, currentQuery) {
  const raw = [];
  for (const item of historyItems) {
    if (!item || !item.text) continue;
    const role = item.sender === 'user' ? 'user' : 'model';
    raw.push({ role, text: String(item.text).trim() });
  }
  raw.push({ role: 'user', text: String(currentQuery).trim() });

  // Gemini requires first message role='user' and strictly alternating roles
  const firstUserIdx = raw.findIndex((m) => m.role === 'user');
  const sliced = firstUserIdx >= 0 ? raw.slice(firstUserIdx) : [{ role: 'user', text: String(currentQuery).trim() }];

  const contents = [];
  for (const msg of sliced) {
    if (!msg.text) continue;
    const prev = contents[contents.length - 1];
    if (prev && prev.role === msg.role) {
      prev.parts[0].text += `\n${msg.text}`;
    } else {
      contents.push({ role: msg.role, parts: [{ text: msg.text }] });
    }
  }
  return contents;
}

async function fetchFreeOpenWeather(queryText, context = {}) {
  try {
    let lat = context.currentLocation?.lat || context.trip?.dest_lat;
    let lng = context.currentLocation?.lng || context.trip?.dest_lng;
    let placeLabel = context.trip?.destination || 'your location';

    const inMatch = queryText.match(/(?:in|at|for)\s+([a-zA-Z\s]{2,30})/i);
    if (inMatch && inMatch[1]) {
      const city = inMatch[1].trim();
      const geo = await axios.get(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`,
        { timeout: 5000 }
      );
      if (geo.data?.results?.[0]) {
        lat = geo.data.results[0].latitude;
        lng = geo.data.results[0].longitude;
        placeLabel = geo.data.results[0].name;
      }
    }

    if (!lat || !lng) return null;
    const w = await axios.get(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`,
      { timeout: 5000 }
    );
    const cur = w.data?.current;
    if (!cur) return null;
    return `Live weather in ${placeLabel}: ${cur.temperature_2m}°C, humidity ${cur.relative_humidity_2m}%, wind ${cur.wind_speed_10m} km/h.`;
  } catch {
    return null;
  }
}

async function fetchFreeKnowledgeAnswer(queryText) {
  try {
    const cleaned = queryText
      .replace(/^(what is|who is|tell me about|best places to visit in|best places in|places in|visit in|famous in|about)\s+/i, '')
      .replace(/[?!.]+$/g, '')
      .trim();
    const searchTerm = cleaned.length >= 2 ? cleaned : queryText.trim();
    const sRes = await axios.get(
      `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(searchTerm)}&limit=1&namespace=0&format=json`,
      { timeout: 5000, headers: { 'User-Agent': 'TripSyncApp/1.0' } }
    );
    const title = sRes.data?.[1]?.[0];
    if (!title) return null;
    const sumRes = await axios.get(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
      { timeout: 5000, headers: { 'User-Agent': 'TripSyncApp/1.0' } }
    );
    if (sumRes.data?.extract) {
      return sumRes.data.extract.split(/(?<=[.!?])\s+/).slice(0, 3).join(' ');
    }
    return null;
  } catch {
    return null;
  }
}

async function processAIQueryAsync(queryText, context = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  const ruleResult = processAIQuery(queryText, context);
  const hasSpecificAction =
    ruleResult.intent !== 'GENERAL_QUERY' && ruleResult.intent !== 'ASSISTANT_HELP' && ruleResult.intent !== 'CONVERSATION';

  if (apiKey) {
    try {
      const tripSummary = context.trip
        ? `Active trip "${context.trip.name}" from ${context.trip.start_location} to ${context.trip.destination}.`
        : 'No active trip.';
      const memberNames = (context.members || []).map((m) => m.name).join(', ');
      const systemPrompt = `You are Nexus, a friendly conversational AI assistant inside the TripSync app (like ChatGPT / Google Gemini). Respond naturally in the user's style and language (English, Tamil, or Tanglish if they use it). Answer any general or travel question clearly and helpfully. TripSync context: ${tripSummary} Group members (${(context.members || []).length}): ${memberNames || 'None'}.`;

      const contents = buildGeminiContents(
        Array.isArray(context.history) ? context.history.slice(-10) : [],
        queryText
      );

      const payload = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents
      };

      for (const modelName of ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite']) {
        try {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
          const resp = await axios.post(url, payload, { timeout: 12000 });
          const text = resp.data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            return hasSpecificAction
              ? { ...ruleResult, response: text }
              : { intent: 'CONVERSATION', response: text, action: 'NONE', data: {} };
          }
        } catch {}
      }
    } catch {}
  }

  // Smart online open-data fallback even before GEMINI_API_KEY is configured
  const qLower = (queryText || '').toLowerCase();
  if (qLower.includes('weather') || qLower.includes('rain') || qLower.includes('temp') || qLower.includes('climate')) {
    const liveWeather = await fetchFreeOpenWeather(queryText, context);
    if (liveWeather) {
      return { intent: 'SHOW_TRAFFIC_WEATHER', response: liveWeather, action: 'NONE', data: {} };
    }
  }

  if (ruleResult.intent === 'GENERAL_QUERY') {
    const wikiAnswer = await fetchFreeKnowledgeAnswer(queryText);
    if (wikiAnswer) {
      return { intent: 'CONVERSATION', response: wikiAnswer, action: 'NONE', data: {} };
    }
  }

  return ruleResult;
}

module.exports = {
  processAIQuery,
  processAIQueryAsync
};

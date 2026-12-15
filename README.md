# TripSync PRO — Real-Time Group Trip Navigation & Smart Travel Platform

TripSync PRO is a full-stack web & Android mobile application (built with React, TypeScript, Node.js, Socket.IO, SQLite, Leaflet/OSRM, and Capacitor) designed to solve real-world coordination challenges during group road trips.

## Key Features

- **Live Group Tracking & Map Navigation**: Interactive Leaflet map (Standard OSM & Esri Satellite) with OSRM real-world road routing (Driving, 2-Wheeler, Walking), Nominatim geocoding with typo correction, turn-by-turn HUD, and Web Speech voice prompts.
- **Real-Time WebSocket Sync**: Instant GPS location + device battery broadcasts (`location-update` / `location-broadcast`), live group chat, real-time decision polls, and emergency SOS alerts via Socket.IO rooms.
- **Smart Meeting Point Recommender**: Geometric centroid + Haversine detour scoring algorithm that recommends optimal highway regrouping stops with per-member detour time & safety/amenity scores.
- **Multi-Stop TSP Route Optimizer**: Nearest-neighbor Traveling Salesperson Problem (TSP) heuristic to reorder multi-stop trip itineraries for minimum travel distance, plus dynamic fuel & time estimation.
- **Group Expense Manager & Debt Splitter**: Tracks group expenses by category and runs a greedy balance-settlement algorithm ("Who Owes Whom") with persistent settlement records.
- **Nexus AI Travel Assistant**: Voice & text assistant (`SpeechRecognition` + `speechSynthesis`) with deterministic intent handling and optional Google Gemini API integration (`GEMINI_API_KEY`).
- **Emergency Safety SOS Hub**: 2-second hold-to-trigger SOS alert broadcasted to all trip members in real time, nearest hospital/emergency locator, and emergency contacts manager.
- **Android APK & PWA Ready**: Packaged as a native Android APK using Capacitor (`com.tripsync.app`) with configurable backend server URL for seamless local Wi-Fi or cloud usage.

## Architecture

```mermaid
flowchart LR
  Mobile["Android APK / Mobile & Web Browser (React + Vite + Leaflet + Capacitor)"]
  API["Express REST API (/api/auth, /trips, /places, /expenses, /ai, /sos, /analytics)"]
  WS["Socket.IO Real-Time Engine (GPS, Chat, Polls, SOS)"]
  DB["SQLite WAL Database (17 Tables)"]
  OSRM["OSRM Road Routing & Nominatim Geocoding"]

  Mobile <-->|HTTP / JWT| API
  Mobile <-->|WebSockets| WS
  Mobile -->|Route & Geocode| OSRM
  API <--> DB
  WS <--> DB
```

## Tech Stack

- **Frontend / Mobile**: React 18, TypeScript, Vite, Tailwind CSS, Leaflet & React-Leaflet, Socket.IO Client, QRCode, Capacitor Android
- **Backend**: Node.js, Express, Socket.IO, Better-SQLite3 (WAL mode), Bcryptjs, JWT
- **Algorithms & Geo**: OSRM Contraction Hierarchies routing, Haversine distance, Centroid + Detour Meeting Point scoring, Nearest-Neighbor TSP, Greedy Debt Settlement

## Local & Mobile Setup

1. **Start Backend**
   ```bash
   cd server
   npm install
   npm test
   npm start
   ```
2. **Start Frontend (for Browser / Same Wi-Fi Mobile)**
   ```bash
   cd client
   npm install
   npm run dev -- --host
   ```
3. **Build Android APK**
   ```bash
   cd client
   npm run build
   npx cap sync android
   cd android
   ./gradlew assembleDebug
   ```
   The generated APK is located at `client/android/app/build/outputs/apk/debug/app-debug.apk`.

## Cloud Deployment (Render / Docker)

- **Render Blueprint**: Push this repo to GitHub and connect via `render.yaml` (`NODE_ENV=production`). Express automatically serves `client/dist` alongside `/api/*` and `/socket.io`.
- **Docker**:
  ```bash
  docker build -t tripsync-pro .
  docker run -p 5000:5000 -e JWT_SECRET=your_secret tripsync-pro
  ```

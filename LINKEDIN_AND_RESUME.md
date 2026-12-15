# LinkedIn Post & Placement Resume Kit — TripSync PRO

## 1. LinkedIn Post Draft (Copy, Paste & Attach Screen Recording)

🚀 Excited to share my latest full-stack + mobile project: **TripSync PRO** — a real-time Group Trip Navigation & Smart Travel Platform!

When friends or family travel together in multiple vehicles, coordinating live locations, stops, lunch spots, expenses, and emergencies across WhatsApp and Google Maps gets messy fast. So I built **TripSync PRO** to bring everything into one unified Android & Web app:

✨ **What I Built:**
🗺️ **Live Group Map & Road Routing** — Interactive Leaflet maps powered by OSRM road routing, Nominatim geocoding, turn-by-turn navigation HUD, and voice prompts.
📡 **Real-Time Location, Chat & Polls** — Built with Socket.IO rooms to sync live GPS coordinates, device battery status, group messages, and live voting polls.
🤝 **Smart Meeting Point & TSP Route Optimizer** — Custom Haversine + centroid detour scoring algorithm to find fair regrouping spots, plus a TSP heuristic to reorder multi-stop itineraries.
💸 **Automated Expense Splitter** — Tracks shared trip costs and calculates minimum-transaction "Who Owes Whom" settlements.
🆘 **Emergency SOS Hub** — 2-second hold-to-trigger SOS alert broadcasted instantly to the trip room with nearest medical hubs.
📱 **Packaged as an Android APK** using Capacitor + PWA support, backed by Node.js, Express, JWT Auth, and SQLite.

🔗 **GitHub Repo:** `<PASTE_YOUR_GITHUB_LINK>`
🌐 **Live Demo / APK:** `<PASTE_YOUR_RENDER_OR_APK_LINK>`

Would love your feedback and suggestions! Always open to Software Engineering / Full-Stack opportunities. 🙌

#SoftwareEngineering #FullStackDevelopment #React #TypeScript #NodeJS #SocketIO #AndroidApp #Capacitor #OpenToWork #Placements #WebDevelopment

---

## 2. Resume Bullet Points (ATS-Friendly)

**TripSync PRO — Real-Time Group Trip Navigation & Smart Travel Platform** | *React, TypeScript, Node.js, Express, Socket.IO, SQLite, Capacitor, Leaflet*
- Engineered a full-stack web & Android mobile application enabling real-time GPS tracking, group chat, live polling, and emergency SOS broadcasting across trip rooms using **Socket.IO** and **SQLite (WAL mode)**.
- Implemented a **Haversine + centroid detour scoring algorithm** for optimal group meeting point recommendations and a **nearest-neighbor TSP heuristic** to optimize multi-stop trip routes.
- Integrated **OSRM road network routing** and multi-tier **Nominatim geocoding** with turn-by-turn navigation HUD and Web Speech API voice guidance.
- Built a **JWT-authenticated REST API** and greedy **debt-settlement algorithm** to split group expenses and minimize settlement transactions, packaged into a native Android APK via **Capacitor**.

---

## 3. Top Interview Questions & How to Answer

1. **How does real-time location sync work without overloading the DB?**
   - Client watches GPS via `navigator.geolocation.watchPosition` and emits `location-update` over WebSocket (`Socket.IO`) to the specific `trip-<tripId>` room, upserting the latest coordinate in SQLite `location_sessions` and broadcasting `location-broadcast` only to members in that trip room.
2. **How did you calculate Meeting Points?**
   - First compute the geometric centroid of active group members, then evaluate candidate rest stops by comparing direct travel distance vs detour distance (`member -> candidate -> destination`) using the Haversine formula, combining detour penalty, rating, and safety score.
3. **How does the Expense Settlement algorithm minimize transactions?**
   - Computes each member's `net = paid - owed` (factoring in recorded settlements), separates debtors and creditors, and greedily pairs them to settle `min(|debt|, credit)` per step.
4. **How did you convert a React web app into an Android APK?**
   - Built the production Vite bundle (`dist/`) and wrapped it with **Capacitor Android**, configuring `AndroidManifest.xml` permissions (Fine/Coarse Location, Audio, Internet) and a dynamic server URL setting so the APK works against both local Wi-Fi servers and cloud deployments.

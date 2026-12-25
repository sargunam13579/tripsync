const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const authRoutes = require('./routes/auth');
const tripRoutes = require('./routes/trips');
const placeRoutes = require('./routes/places');
const expenseRoutes = require('./routes/expenses');
const aiRoutes = require('./routes/ai');
const sosRoutes = require('./routes/sos');
const analyticsRoutes = require('./routes/analytics');
const friendRoutes = require('./routes/friends');
const liveShareRoutes = require('./routes/liveShare');
const roadAlertRoutes = require('./routes/roadAlerts');
const { renderLiveTrackHtml } = require('./services/liveShareService');
const setupSockets = require('./sockets/socketHandler');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 10000,
  pingTimeout: 10000,
  maxHttpBufferSize: 5e6,
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

// Middleware
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/places', placeRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/sos', sosRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/live-share', liveShareRoutes);
app.use('/api/road-alerts', roadAlertRoutes);

// Standalone zero-install mobile browser Live Tracking Page
app.get('/track/:token', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderLiveTrackHtml(req.params.token));
});

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', app: 'Group Trip Navigation API', time: new Date() });
});

// Android Digital Asset Links for verified HTTPS deep links
app.get('/.well-known/assetlinks.json', (req, res) => {
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.tripsync.app',
        sha256_cert_fingerprints: [
          '87:88:EA:C9:E3:55:D4:EB:8C:1D:44:4A:8E:F9:E3:B1:59:B6:69:13:44:94:08:5E:79:BC:AD:63:4B:3E:7D:54'
        ]
      }
    }
  ]);
});

// Setup Real-time Sockets
app.set('io', io);
setupSockets(io);
if (typeof sosRoutes.startSafeCheckInMonitor === 'function') {
  sosRoutes.startSafeCheckInMonitor(io);
}

// Serve built frontend in production when client/dist exists
const clientDistPath = path.join(__dirname, '../../client/dist');
if (fs.existsSync(path.join(clientDistPath, 'index.html'))) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Start Server
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Group Trip Navigation Server running on port ${PORT}`);
});

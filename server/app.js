require('dotenv').config();
const express = require('express');
const storage = require('./storage');
const rateLimit = require('express-rate-limit');
const { runDue } = require('./services/trackingService');
const { createSession, requireUser } = require('./session');

async function createApp() {
  const keys = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SPOTIFY_REDIRECT_URI', 'SESSION_SECRET'];
  if (process.env.NODE_ENV === 'production') {
    keys.push('CLIENT_ORIGIN');
    if (!process.env.REFRESHLOCK_DATABASE_URL) keys.push('MONGODB_URI');
  }
  for (const key of keys) {
    if (!process.env[key]) throw new Error('Missing ' + key);
  }
  const store = await storage.connect();
  const app = express();
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
  app.use(express.json());
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
  app.post('/api/jobs/track', async (req, res) => {
    if (!process.env.TRACKING_SECRET || req.get('Authorization') !== 'Bearer ' + process.env.TRACKING_SECRET) {
      return res.sendStatus(401);
    }
    try {
      await runDue();
      res.sendStatus(204);
    } catch {
      res.sendStatus(503);
    }
  });
  app.use('/api', createSession(
    store,
    process.env.SESSION_SECRET,
    process.env.NODE_ENV === 'production'
  ));
  app.use('/api/auth', require('./routes/auth'));
  // The retired prototype endpoints depend on MongoDB. The current UI uses /api/auth.
  if (!process.env.REFRESHLOCK_DATABASE_URL) app.use('/api/playlist', requireUser, require('./routes/playlist'));
  app.get('/api/health', async (req, res) => {
    try {
      await storage.ping();
      res.json({ status: 'OK' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  return app;
}

module.exports = createApp;

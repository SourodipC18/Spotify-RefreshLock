require('dotenv').config();
if (process.env.RENDER_EXTERNAL_URL) {
  const origin = new URL(process.env.RENDER_EXTERNAL_URL).origin;
  process.env.CLIENT_ORIGIN ||= origin;
  process.env.SPOTIFY_REDIRECT_URI ||= origin + '/api/auth/callback';
}
const express = require('express');
const mongoose = require('mongoose');
const MongoStore = require('connect-mongo');
const rateLimit = require('express-rate-limit');
const { runDue } = require('./services/trackingService');
const { createSession, requireUser } = require('./session');

async function createApp() {
  const keys = ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SPOTIFY_REDIRECT_URI', 'SESSION_SECRET'];
  if (process.env.NODE_ENV === 'production') keys.push('MONGODB_URI', 'CLIENT_ORIGIN');
  for (const key of keys) {
    if (!process.env[key]) throw new Error('Missing ' + key);
  }
  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/spotify-refresh-lock';
  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 8000 });
  const app = express();
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
  app.use(express.json());
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
  app.post('/api/jobs/track', async (req, res) => {
    if (!process.env.TRACKING_SECRET || req.get('Authorization') !== 'Bearer ' + process.env.TRACKING_SECRET) {
      return res.sendStatus(401);
    }
    try {
      await runDue(mongoose.connection.db.collection('sessions'));
      res.sendStatus(204);
    } catch {
      res.sendStatus(503);
    }
  });
  app.use('/api', createSession(
    MongoStore.create({ client: mongoose.connection.getClient() }),
    process.env.SESSION_SECRET,
    process.env.NODE_ENV === 'production'
  ));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/playlist', requireUser, require('./routes/playlist'));
  app.get('/api/health', async (req, res) => {
    try {
      await mongoose.connection.db.command({ ping: 1 });
      res.json({ status: 'OK' });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });
  return app;
}

module.exports = createApp;

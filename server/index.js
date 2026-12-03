require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const MongoStore = require('connect-mongo');
const rateLimit = require('express-rate-limit');
const { startTracking } = require('./services/trackingService');
const { createSession, requireUser } = require('./session');

async function start() {
  for (const key of ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'SPOTIFY_REDIRECT_URI', 'SESSION_SECRET']) {
    if (!process.env[key]) throw new Error('Missing ' + key);
  }
  const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/spotify-refresh-lock';
  await mongoose.connect(mongoUri);
  const app = express();
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS));
  app.use(express.json());
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 100 }));
  app.use('/api', createSession(
    MongoStore.create({ client: mongoose.connection.getClient() }),
    process.env.SESSION_SECRET,
    process.env.NODE_ENV === 'production'
  ));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/playlist', requireUser, require('./routes/playlist'));
  app.get('/api/health', (req, res) => res.json({ status: 'OK' }));
  startTracking(mongoose.connection.db.collection('sessions'));
  app.listen(process.env.PORT || 5050, () => console.log('RefreshLock API ready'));
}

start().catch(error => {
  console.error('Server startup failed:', error.name, error.message.startsWith('Missing ') ? error.message : 'Check MongoDB and server configuration');
  process.exit(1);
});

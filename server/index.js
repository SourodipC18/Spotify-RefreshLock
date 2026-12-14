const express = require('express');
const path = require('node:path');
const createApp = require('./app');
const mongoose = require('mongoose');
const { startTracking } = require('./services/trackingService');

async function start() {
  const app = await createApp();
  if (process.env.NODE_ENV === 'production') {
    const build = path.resolve(__dirname, '../client/build');
    app.use(express.static(build, { index: false }));
    app.get(['/', '/playlists', '/playlist/:id', '/archives'], (req, res) => {
      res.sendFile(path.join(build, 'index.html'), { maxAge: 0 });
    });
  }
  startTracking(mongoose.connection.db.collection('sessions'));
  app.listen(process.env.PORT || 5050, () => console.log('RefreshLock API ready'));
}

start().catch(error => {
  console.error('Server startup failed:', error.name, error.message.startsWith('Missing ') ? error.message : 'Check MongoDB and server configuration');
  process.exit(1);
});

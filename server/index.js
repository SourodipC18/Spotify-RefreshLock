const createApp = require('./app');
const mongoose = require('mongoose');
const { startTracking } = require('./services/trackingService');

async function start() {
  const app = await createApp();
  startTracking(mongoose.connection.db.collection('sessions'));
  app.listen(process.env.PORT || 5050, () => console.log('RefreshLock API ready'));
}

start().catch(error => {
  console.error('Server startup failed:', error.name, error.message.startsWith('Missing ') ? error.message : 'Check MongoDB and server configuration');
  process.exit(1);
});

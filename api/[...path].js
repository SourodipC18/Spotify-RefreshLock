const createApp = require('../server/app');
let appPromise;

module.exports = async function handler(req, res) {
  if (!appPromise) {
    appPromise = createApp().catch(error => {
      appPromise = undefined;
      throw error;
    });
  }
  try {
    const app = await appPromise;
    return app(req, res);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'RefreshLock is waiting for its Spotify or database configuration.' });
  }
};

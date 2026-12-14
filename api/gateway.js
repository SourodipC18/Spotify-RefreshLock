const createApp = require('../server/app');
let appPromise;

module.exports = async function handler(req, res) {
  const url = new URL(req.url, 'https://refreshlock.invalid');
  const route = url.searchParams.get('__refreshlock_route');
  if (route !== null) {
    if (!/^[a-zA-Z0-9._~%/-]+$/.test(route) || route.split('/').some(part => part === '..' || part === '.')) {
      return res.status(400).json({ error: 'Invalid API route' });
    }
    url.searchParams.delete('__refreshlock_route');
    req.url = '/api/' + route + url.search;
    if (req.query) delete req.query.__refreshlock_route;
  }
  if (!appPromise) {
    appPromise = createApp().catch(error => {
      appPromise = undefined;
      throw error;
    });
  }
  try {
    const app = await appPromise;
    return app(req, res);
  } catch (error) {
    console.error('RefreshLock initialization failed', error.name, error.code ?? '');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'RefreshLock is waiting for its Spotify or database configuration.' });
  }
};

const express = require('express');
const { randomBytes } = require('crypto');
const axios = require('axios');
const spotify = require('../services/spotifyService');
const { cookieName, requireUser, setTokens } = require('../session');
const tracking = require('../services/trackingService');
const archives = require('../services/archiveService');
const router = express.Router();
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://127.0.0.1:3000';

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/login', (req, res) => {
  const state = randomBytes(32).toString('hex');
  req.session.oauth = { state, expiresAt: Date.now() + 10 * 60 * 1000 };
  req.session.save(error => {
    if (error) return res.status(503).json({ error: 'Could not save your sign-in. Please try again.' });
    res.json({ authUrl: spotify.generateAuthUrl(state) });
  });
});

router.get('/callback', async (req, res, next) => {
  const pending = req.session.oauth;
  delete req.session.oauth;
  res.set('Referrer-Policy', 'no-referrer');
  const fail = () => res.redirect(clientOrigin + '/?login=failed');
  if (!pending || pending.expiresAt <= Date.now() || req.query.state !== pending.state ||
      req.query.error || typeof req.query.code !== 'string') return fail();

  try {
    const tokens = await spotify.exchangeCodeForToken(req.query.code);
    const { data } = await axios.get('https://api.spotify.com/v1/me', {
      timeout: 15000, maxRedirects: 0,
      headers: { Authorization: 'Bearer ' + tokens.access_token }
    });
    if (!data.id || !tokens.refresh_token) return fail();
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.user = { id: data.id, display_name: data.display_name };
      setTokens(req.session, tokens);
      req.session.save(error => error ? next(error) : res.redirect(clientOrigin + '/playlists'));
    });
  } catch (error) {
    if (error.response?.status === 403) return res.redirect(clientOrigin + '/?login=restricted');
    fail();
  }
});

router.get('/session', requireUser, (req, res) => res.json({ user: req.session.user }));

// A valid app session suffices, even if Spotify is temporarily unavailable.
router.delete('/account', async (req, res) => {
  const id = req.session?.user?.id;
  if (!id) return res.sendStatus(401);
  if (!req.is('application/json') || req.body?.confirm !== 'disconnect' ||
      (req.get('Origin') && req.get('Origin') !== clientOrigin)) return res.sendStatus(403);
  try {
    await require('../storage').disconnect(id);
    req.session = null;
    res.clearCookie(cookieName).sendStatus(204);
  } catch {
    res.status(503).json({ error: 'Could not finish deleting your data. Please try again.' });
  }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.clearCookie(cookieName).sendStatus(204);
  });
});

router.get('/playlists', requireUser, async (req, res) => {
  try {
    res.json(await spotify.getPlaylists(req.session.user.id, req.session.accessToken));
  } catch (error) {
    sendPlaylistError(error, res);
  }
});

router.get('/playlists/:playlistId', requireUser, async (req, res) => {
  const { playlistId } = req.params;
  const { user, accessToken } = req.session;
  try {
    const playlist = await spotify.getPlaylist(playlistId, accessToken);
    if (!spotify.isEligiblePlaylist(playlist, user.id)) {
      return res.status(403).json({ error: 'Spotify does not share the items in this playlist. Try a playlist you created.' });
    }
    const tracks = await spotify.getPlaylistTracks(playlistId, accessToken);
    const archive = await archives.forDetail(user.id, playlistId, playlist.snapshot_id);
    const trackingStatus = await tracking.status(user.id, playlistId, req.sessionID);
    res.json({ id: playlist.id, name: playlist.name, description: playlist.description,
      snapshot: playlist.snapshot_id, archive, tracking: trackingStatus, tracks });
  } catch (error) {
    sendPlaylistError(error, res);
  }
});

router.post('/playlists/:playlistId/lock', requireUser, async (req, res) => {
  const snapshot = req.body?.snapshot;
  if (typeof snapshot !== 'string' || !snapshot || snapshot.length > 1024) {
    return res.status(400).json({ error: 'Reload the playlist to select a version.' });
  }
  try {
    const archive = await archives.lock(req.session.user.id, req.params.playlistId, snapshot, req.session.accessToken);
    res.json(archive);
  } catch (error) {
    if (error.archiveStatus) return res.status(error.archiveStatus).json({ error: error.message });
    if (error.response?.status === 403) return res.status(403).json({ error: 'Spotify denied archive access. Reconnect and allow private playlist creation.' });
    if (error.response?.status === 429) return res.status(429).json({ error: 'Spotify is limiting requests. Retry this save later.' });
    res.status(502).json({ error: 'The archive could not finish. Retry to resume this save.' });
  }
});

router.get('/archives', requireUser, async (req, res) => {
  try {
    const sourceId = typeof req.query.sourceId === 'string' ? req.query.sourceId : undefined;
    res.json(await archives.history(req.session.user.id, sourceId));
  } catch {
    res.status(500).json({ error: 'Could not load saved versions.' });
  }
});

router.put('/playlists/:playlistId/tracking', requireUser, async (req, res) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'Choose whether to track changes.' });
  try {
    const { user, accessToken } = req.session;
    await tracking.setTracking(user.id, req.params.playlistId, req.sessionID, accessToken, enabled);
    res.json({ enabled, connected: enabled });
  } catch (error) {
    if (error.archiveStatus) return res.status(error.archiveStatus).json({ error: error.message });
    sendPlaylistError(error, res);
  }
});

function sendPlaylistError(error, res) {
  switch (error.response?.status) {
    case 403:
      return res.status(403).json({ error: 'Spotify denied access. Check that your account is allowed to use this app and can access this playlist.' });
    case 404:
      return res.status(404).json({ error: 'Spotify could not find this playlist.' });
    case 429:
      return res.status(429).json({ error: 'Spotify has limited requests. Try again later.' });
    default:
      return res.status(502).json({ error: 'Could not load playlists from Spotify. Try again.' });
  }
}

module.exports = router;

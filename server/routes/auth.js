const express = require('express');
const { randomBytes } = require('crypto');
const axios = require('axios');
const spotify = require('../services/spotifyService');
const { cookieName, requireUser, setTokens } = require('../session');
const router = express.Router();
const clientOrigin = process.env.CLIENT_ORIGIN || 'http://127.0.0.1:3000';

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.get('/login', (req, res) => {
  const state = randomBytes(32).toString('hex');
  req.session.oauth = { state, expiresAt: Date.now() + 10 * 60 * 1000 };
  res.json({ authUrl: spotify.generateAuthUrl(state) });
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
      headers: { Authorization: 'Bearer ' + tokens.access_token }
    });
    if (!data.id || !tokens.refresh_token) return fail();
    req.session.regenerate(error => {
      if (error) return next(error);
      req.session.user = { id: data.id, display_name: data.display_name };
      setTokens(req.session, tokens);
      req.session.save(error => error ? next(error) : res.redirect(clientOrigin + '/playlists'));
    });
  } catch {
    fail();
  }
});

router.get('/session', requireUser, (req, res) => res.json({ user: req.session.user }));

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
      return res.status(403).json({ error: 'Spotify only shares tracks for playlists you own or collaborate on.' });
    }
    const tracks = await spotify.getPlaylistTracks(playlistId, accessToken);
    res.json({ id: playlist.id, name: playlist.name, description: playlist.description, tracks });
  } catch (error) {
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

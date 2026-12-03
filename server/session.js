const session = require('express-session');
const spotify = require('./services/spotifyService');

const cookieName = 'refreshlock.sid';
const pendingRefresh = new Map();

function createSession(store, secret, secure) {
  return session({
    name: cookieName,
    store,
    secret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure, sameSite: 'lax', maxAge: 30 * 24 * 60 * 60 * 1000 }
  });
}

function setTokens(session, tokens) {
  session.accessToken = tokens.access_token;
  session.refreshToken = tokens.refresh_token || session.refreshToken;
  session.expiresAt = Date.now() + tokens.expires_in * 1000;
}

async function requireUser(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Sign in with Spotify' });
  if (Date.now() < req.session.expiresAt - 30000) return next();

  try {
    let refresh = pendingRefresh.get(req.sessionID);
    if (!refresh) {
      refresh = spotify.refreshTokens(req.session.refreshToken)
        .finally(() => pendingRefresh.delete(req.sessionID));
      pendingRefresh.set(req.sessionID, refresh);
    }
    setTokens(req.session, await refresh);
    next();
  } catch (error) {
    if (error.response?.data?.error === 'invalid_grant') {
      return req.session.destroy(() => res.clearCookie(cookieName)
        .status(401).json({ error: 'Reconnect your Spotify account' }));
    }
    res.status(503).json({ error: 'Spotify is temporarily unavailable' });
  }
}

module.exports = { createSession, cookieName, setTokens, requireUser };

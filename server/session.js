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

async function refreshSession(sessionId, session) {
  if (Date.now() < session.expiresAt - 30000) return session.accessToken;
  let refresh = pendingRefresh.get(sessionId);
  if (!refresh) {
    refresh = spotify.refreshTokens(session.refreshToken)
      .finally(() => pendingRefresh.delete(sessionId));
    pendingRefresh.set(sessionId, refresh);
  }
  setTokens(session, await refresh);
  return session.accessToken;
}

async function requireUser(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Sign in with Spotify' });
  try {
    await refreshSession(req.sessionID, req.session);
    next();
  } catch (error) {
    if (error.response?.data?.error === 'invalid_grant') {
      return req.session.destroy(() => res.clearCookie(cookieName)
        .status(401).json({ error: 'Reconnect your Spotify account' }));
    }
    res.status(503).json({ error: 'Spotify is temporarily unavailable' });
  }
}

module.exports = { createSession, cookieName, setTokens, requireUser, refreshSession };

const { createHash } = require('crypto');
const storage = require('../storage');
const { tracking } = storage;
const archives = require('./archiveService');
const spotify = require('./spotifyService');
const { refreshSession } = require('../session');

const interval = 15 * 60 * 1000;
const key = (userId, sourceId) => createHash('sha256').update(JSON.stringify([userId, sourceId])).digest('hex');

async function status(userId, sourceId, sessionId) {
  const setting = await tracking.get(key(userId, sourceId));
  return { enabled: Boolean(setting), connected: setting?.sessionId === sessionId };
}

async function setTracking(userId, sourceId, sessionId, token, enabled) {
  const id = key(userId, sourceId);
  if (!enabled) {
    await tracking.remove(id);
    return;
  }
  const source = await spotify.getPlaylist(sourceId, token);
  if (!spotify.isEligiblePlaylist(source, userId)) {
    const error = new Error('Spotify has restricted access to this playlist.');
    error.archiveStatus = 403;
    throw error;
  }
  await tracking.enable(id, userId, sourceId, sessionId);
}

async function runDue(collection, limit = 5) {
  const sessions = storage.sessions(collection);
  const jobs = await tracking.due(limit);
  for (const job of jobs) {
    if (!await tracking.claim(job, new Date(Date.now() + interval))) continue;
    try {
      const original = await sessions.read(job.sessionId);
      const session = original && JSON.parse(original);
      if (session?.user?.id !== job.userId) {
        await tracking.pause(job);
        continue;
      }
      const previousExpiry = session.expiresAt;
      const token = await refreshSession(job.sessionId, session);
      // Compare and update the existing session only. A concurrent logout must not recreate it.
      if (session.expiresAt !== previousExpiry) {
        if (!await sessions.replace(job.sessionId, original, session)) continue;
      }
      const source = await spotify.getPlaylist(job.sourceId, token);
      if (!source.snapshot_id || source.snapshot_id === job.lastSnapshot || !spotify.isEligiblePlaylist(source, job.userId)) continue;
      if (!await tracking.exists(job)) continue;
      try {
        await archives.lock(job.userId, job.sourceId, source.snapshot_id, token);
      } catch (error) {
        if (error.archiveStatus !== 422) throw error;
      }
      await tracking.record(job, source.snapshot_id);
    } catch (error) {
      if (error.response?.data?.error === 'invalid_grant') {
        await tracking.pause(job);
      }
      // Other failures retry at the next scheduled check.
    }
  }
}

function startTracking(sessions) {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runDue(sessions);
    } catch (error) {
      console.error('Playlist tracking check failed:', error.name);
    } finally {
      running = false;
    }
  }, 60000).unref();
}

module.exports = { status, setTracking, runDue, startTracking };

const { createHash } = require('crypto');
const Tracking = require('../models/Tracking');
const archives = require('./archiveService');
const spotify = require('./spotifyService');
const { refreshSession } = require('../session');

const interval = 15 * 60 * 1000;
const key = (userId, sourceId) => createHash('sha256').update(JSON.stringify([userId, sourceId])).digest('hex');

async function status(userId, sourceId, sessionId) {
  const setting = await Tracking.findById(key(userId, sourceId));
  return { enabled: Boolean(setting), connected: setting?.sessionId === sessionId };
}

async function setTracking(userId, sourceId, sessionId, token, enabled) {
  const id = key(userId, sourceId);
  if (!enabled) {
    await Tracking.deleteOne({ _id: id });
    return;
  }
  const source = await spotify.getPlaylist(sourceId, token);
  if (!spotify.isEligiblePlaylist(source, userId)) {
    const error = new Error('Spotify has restricted access to this playlist.');
    error.archiveStatus = 403;
    throw error;
  }
  await Tracking.updateOne({ _id: id }, {
    $set: { sessionId, nextCheck: new Date() },
    $setOnInsert: { userId, sourceId }
  }, { upsert: true });
}

async function runDue(sessions, limit = 5) {
  const jobs = await Tracking.find({ nextCheck: { $lte: new Date() } }).sort({ nextCheck: 1 }).limit(limit);
  for (const job of jobs) {
    const claimed = await Tracking.updateOne({ _id: job.id, nextCheck: job.nextCheck, sessionId: job.sessionId },
      { $set: { nextCheck: new Date(Date.now() + interval) } });
    if (!claimed.modifiedCount) continue;
    const filter = { _id: job.id, sessionId: job.sessionId };
    try {
      const liveSession = { _id: job.sessionId, expires: { $gt: new Date() } };
      const stored = await sessions.findOne(liveSession);
      const session = stored && JSON.parse(stored.session);
      if (session?.user?.id !== job.userId) {
        await Tracking.updateOne(filter, { $unset: { sessionId: 1, nextCheck: 1 } });
        continue;
      }
      const previousExpiry = session.expiresAt;
      const token = await refreshSession(job.sessionId, session);
      // Compare and update the existing session only. A concurrent logout must not recreate it.
      if (session.expiresAt !== previousExpiry) {
        const updated = await sessions.updateOne({ ...liveSession, session: stored.session },
          { $set: { session: JSON.stringify(session) } });
        if (!updated.matchedCount) continue;
      }
      const source = await spotify.getPlaylist(job.sourceId, token);
      if (!source.snapshot_id || source.snapshot_id === job.lastSnapshot || !spotify.isEligiblePlaylist(source, job.userId)) continue;
      if (!await Tracking.exists(filter)) continue;
      try {
        await archives.lock(job.userId, job.sourceId, source.snapshot_id, token);
      } catch (error) {
        if (error.archiveStatus !== 422) throw error;
      }
      await Tracking.updateOne(filter, { $set: { lastSnapshot: source.snapshot_id } });
    } catch (error) {
      if (error.response?.data?.error === 'invalid_grant') {
        await Tracking.updateOne(filter, { $unset: { sessionId: 1, nextCheck: 1 } });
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

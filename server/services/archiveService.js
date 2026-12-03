const { createHash, randomUUID } = require('crypto');
const Archive = require('../models/Archive');
const spotify = require('./spotifyService');

function fail(status, message) {
  return Object.assign(new Error(message), { archiveStatus: status });
}

function summary(job) {
  if (!job) return null;
  return {
    id: job.id, snapshot: job.snapshot, name: job.name, complete: job.complete,
    copied: job.copied, total: job.uris.length, skipped: job.skipped.map(({ position, name }) => ({ position, name })),
    url: job.complete ? 'https://open.spotify.com/playlist/' + job.destinationId : null
  };
}

async function prepare(key, userId, sourceId, snapshot, token) {
  const source = await spotify.getPlaylist(sourceId, token);
  if (!spotify.isEligiblePlaylist(source, userId)) throw fail(403, 'Spotify has restricted access to this playlist.');
  if (source.snapshot_id !== snapshot) throw fail(409, 'The playlist changed. Reload it to lock the latest version.');
  const tracks = await spotify.getPlaylistTracks(sourceId, token);
  const latest = await spotify.getPlaylist(sourceId, token);
  if (latest.snapshot_id !== snapshot) throw fail(409, 'The playlist changed while loading. Reload and try again.');

  const uris = [];
  const skipped = [];
  tracks.forEach((track, index) => {
    if (!track.is_local && !track.is_unavailable && /^spotify:(track|episode):[a-zA-Z0-9]+$/.test(track.uri)) {
      uris.push(track.uri);
    } else {
      skipped.push({ position: index + 1, name: track.name });
    }
  });
  if (!uris.length) throw fail(422, 'This playlist has no items Spotify can copy.');
  // The suffix also identifies a playlist if Spotify creates it but its response is lost.
  const day = new Date().toISOString().slice(0, 10);
  const name = Array.from(source.name).slice(0, 65).join('') + ' · ' + day + ' · ' + key.slice(0, 16);
  try {
    return await Archive.create({ _id: key, userId, sourceId, snapshot, name, uris, skipped });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return Archive.findById(key);
  }
}

async function lock(userId, sourceId, snapshot, token) {
  const key = createHash('sha256').update(JSON.stringify([userId, sourceId, snapshot])).digest('hex');
  let job = await Archive.findById(key);
  if (!job) job = await prepare(key, userId, sourceId, snapshot, token);
  if (job.complete) return summary(job);

  const lease = randomUUID();
  const expiry = () => new Date(Date.now() + 120000);
  job = await Archive.findOneAndUpdate({
    _id: key, complete: false,
    $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }]
  }, { $set: { lease, leaseUntil: expiry() } }, { new: true });
  if (!job) {
    const current = await Archive.findById(key);
    if (current.complete) return summary(current);
    throw fail(409, 'This version is already being saved. Try again shortly.');
  }

  async function checkpoint(fields) {
    const result = await Archive.updateOne({ _id: key, lease }, { $set: { ...fields, leaseUntil: expiry() } });
    if (!result.matchedCount) throw fail(409, 'Another request is resuming this archive.');
    Object.assign(job, fields);
  }

  // Record intent before each external write. A timeout may mean Spotify committed it.
  async function write(kind, operation) {
    await checkpoint({ pending: kind });
    try {
      return await operation();
    } catch (error) {
      const rejected = [400, 401, 403, 404, 429].includes(error.response?.status);
      const neverConnected = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(error.code);
      if (rejected || neverConnected) await checkpoint({ pending: null });
      throw error;
    }
  }

  try {
    if (job.pending === 'create') {
      const library = await spotify.getPlaylists(userId, token);
      const destination = library.find(p => p.owner?.id === userId && p.name === job.name);
      if (!destination) throw fail(409, 'Spotify has not confirmed creation yet. Retry to check for the original copy.');
      await checkpoint({ destinationId: destination.id, pending: null });
    }
    if (!job.destinationId) {
      const destination = await write('create', () => spotify.createPrivatePlaylist(job.name, token));
      await checkpoint({ destinationId: destination.id, pending: null });
    }
    if (job.pending === 'append') {
      const saved = await spotify.getPlaylistTracks(job.destinationId, token);
      const end = Math.min(job.copied + 100, job.uris.length);
      if (saved.length !== end || saved.some((item, index) => item.uri !== job.uris[index])) {
        throw fail(409, 'Spotify has not confirmed the interrupted batch. Retry to check the copy again.');
      }
      await checkpoint({ copied: end, pending: null });
    }
    while (job.copied < job.uris.length) {
      const batch = job.uris.slice(job.copied, job.copied + 100);
      await write('append', () => spotify.appendItems(job.destinationId, batch, token));
      await checkpoint({ copied: job.copied + batch.length, pending: null });
    }
    await checkpoint({ complete: true, savedAt: new Date() });
    return summary(job);
  } finally {
    await Archive.updateOne({ _id: key, lease }, { $unset: { lease: 1, leaseUntil: 1 } });
  }
}

async function forDetail(userId, sourceId, snapshot) {
  const job = await Archive.findOne({
    userId, sourceId, $or: [{ snapshot }, { complete: false }]
  }).sort({ complete: 1, createdAt: -1 });
  return summary(job);
}

async function history(userId, sourceId) {
  const filter = { userId, complete: true };
  if (sourceId) filter.sourceId = sourceId;
  const jobs = await Archive.find(filter).select('sourceId name copied destinationId savedAt createdAt').lean();
  return jobs.map(job => ({
    id: job._id,
    sourceId: job.sourceId,
    name: job.name,
    copied: job.copied,
    date: job.savedAt || job.createdAt,
    url: 'https://open.spotify.com/playlist/' + job.destinationId
  })).sort((a, b) => b.date - a.date || a.id.localeCompare(b.id));
}

module.exports = { lock, forDetail, history };

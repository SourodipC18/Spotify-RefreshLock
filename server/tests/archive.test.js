const mongoose = require('mongoose');
const spotify = require('../services/spotifyService');
const Archive = require('../models/Archive');
const archives = require('../services/archiveService');

const Tracking = require('../models/Tracking');
const tracking = require('../services/trackingService');

jest.mock('../services/spotifyService');
const source = { id: 'source', name: 'Evening', snapshot_id: 'v1', owner: { id: 'user' } };
const tracks = Array.from({ length: 205 }, (_, i) => ({ name: 'Track ' + i, uri: 'spotify:track:' + (i % 40) }));
const lock = () => archives.lock('user', 'source', 'v1', 'token');
let saved;

beforeAll(async () => {
  await mongoose.connect(process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017', {
    dbName: 'refreshlock_phase3_test_' + process.pid
  });
  await Archive.init();
});
beforeEach(async () => {
  jest.resetAllMocks();
  await Archive.deleteMany({});
  await Tracking.deleteMany({});
  saved = [];
  spotify.getPlaylist.mockResolvedValue(source);
  spotify.isEligiblePlaylist.mockReturnValue(true);
  spotify.getPlaylistTracks.mockImplementation(async id => id === 'source'
    ? [...tracks, { is_local: true, name: 'Local song' }, { is_unavailable: true, name: 'Unavailable' }]
    : saved.map(uri => ({ uri })));
  spotify.createPrivatePlaylist.mockResolvedValue({ id: 'destination' });
  spotify.appendItems.mockImplementation(async (id, batch) => saved.push(...batch));
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('one private copy per snapshot, duplicate tracks in order, skipped positions and stable link', async () => {
  const result = await lock();
  expect(result.complete).toBe(true);
  expect(result.url).toBe('https://open.spotify.com/playlist/destination');
  expect(result.skipped.map(item => item.position)).toEqual([206, 207]);
  expect(saved).toEqual(tracks.map(track => track.uri));
  expect(spotify.appendItems.mock.calls.map(call => call[1].length)).toEqual([100, 100, 5]);
  expect(await lock()).toEqual(result);
  expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
});

test('lost create and append responses recover the existing copy even after source changes', async () => {
  spotify.createPrivatePlaylist.mockRejectedValueOnce(new Error('timeout'));
  await expect(lock()).rejects.toThrow('timeout');
  const job = await Archive.findOne({});
  spotify.getPlaylists.mockResolvedValue([{ id: 'destination', owner: source.owner, name: job.name }]);
  spotify.getPlaylist.mockRejectedValue(new Error('Source removed'));
  spotify.appendItems.mockImplementationOnce(async (id, batch) => {
    saved.push(...batch);
    throw new Error('dropped response');
  });
  await expect(lock()).rejects.toThrow('dropped response');
  expect((await lock()).copied).toBe(205);
  expect(saved).toEqual(tracks.map(track => track.uri));
  expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
});

test('concurrent clicks cannot start two writes, and retry resumes a rate-limited batch', async () => {
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  spotify.createPrivatePlaylist.mockImplementationOnce(async () => {
    entered();
    return new Promise(resolve => { release = resolve; });
  });
  spotify.appendItems.mockRejectedValueOnce(Object.assign(new Error('rate limit'), { response: { status: 429 } }));
  const first = lock();
  await started;
  await expect(lock()).rejects.toMatchObject({ archiveStatus: 409 });
  release({ id: 'destination' });
  await expect(first).rejects.toThrow('rate limit');
  expect((await lock()).copied).toBe(205);
  expect(saved).toEqual(tracks.map(track => track.uri));
  expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
});

test('a changing source or an entirely uncopyable source creates no destination', async () => {
  spotify.getPlaylist.mockResolvedValueOnce(source).mockResolvedValueOnce({ ...source, snapshot_id: 'v2' });
  await expect(lock()).rejects.toMatchObject({ archiveStatus: 409 });
  spotify.getPlaylistTracks.mockResolvedValue([{ is_local: true, name: 'Local song' }]);
  await expect(lock()).rejects.toMatchObject({ archiveStatus: 422 });
  expect(spotify.createPrivatePlaylist).not.toHaveBeenCalled();
});

test('history keeps separate versions saved on the same day and isolates accounts', async () => {
  await lock();
  spotify.getPlaylist.mockResolvedValue({ ...source, snapshot_id: 'v2' });
  spotify.createPrivatePlaylist.mockResolvedValue({ id: 'second' });
  await archives.lock('user', 'source', 'v2', 'token');
  const history = await archives.history('user', 'source');
  expect(history).toHaveLength(2);
  expect(new Set(history.map(version => version.id)).size).toBe(2);
  expect(history.map(version => version.url)).toEqual([
    'https://open.spotify.com/playlist/second', 'https://open.spotify.com/playlist/destination'
  ]);
  expect(await archives.history('someone-else')).toEqual([]);
});

test('opt-in tracking saves each observed snapshot once and pauses after logout', async () => {
  const sessions = mongoose.connection.db.collection('test_sessions');
  await sessions.insertOne({
    _id: 'sid', expires: new Date(Date.now() + 3600000),
    session: JSON.stringify({ user: { id: 'user' }, accessToken: 'expired', refreshToken: 'old', expiresAt: 0 })
  });
  spotify.refreshTokens.mockResolvedValue({ access_token: 'fresh', refresh_token: 'rotated', expires_in: 3600 });
  await tracking.setTracking('user', 'source', 'sid', 'token', true);
  await tracking.runDue(sessions);
  const markDue = () => Tracking.updateMany({}, { $set: { nextCheck: new Date(0) } });
  await markDue();
  await tracking.runDue(sessions);
  expect(spotify.createPrivatePlaylist).toHaveBeenCalledTimes(1);
  expect(JSON.parse((await sessions.findOne({ _id: 'sid' })).session).refreshToken).toBe('rotated');

  spotify.getPlaylist.mockResolvedValue({ ...source, snapshot_id: 'v2' });
  await markDue();
  await tracking.runDue(sessions);
  expect(await archives.history('user')).toHaveLength(2);
  await sessions.deleteOne({ _id: 'sid' });
  await markDue();
  await tracking.runDue(sessions);
  expect(await tracking.status('user', 'source', 'new-session')).toEqual({ enabled: true, connected: false });
  await tracking.setTracking('user', 'source', 'new-session', 'token', false);
  expect(await tracking.status('user', 'source', 'new-session')).toEqual({ enabled: false, connected: false });
});

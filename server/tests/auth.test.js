process.env.SPOTIFY_CLIENT_ID = 'test-client';
process.env.SPOTIFY_CLIENT_SECRET = 'test-secret';
process.env.SPOTIFY_REDIRECT_URI = 'http://127.0.0.1:5050/api/auth/callback';
jest.mock('axios');
const axios = require('axios');
const express = require('express');
const mongoose = require('mongoose');
const MongoStore = require('connect-mongo');
const request = require('supertest');
const { createSession, requireUser } = require('../session');
const auth = require('../routes/auth');

let app;
beforeAll(async () => {
  await mongoose.connect(process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017', {
    dbName: 'refreshlock_auth_test_' + process.pid
  });
  app = express();
  app.use(express.json());
  app.use(createSession(MongoStore.create({ client: mongoose.connection.getClient(), dbName: mongoose.connection.name }), 'test-secret', false));
  app.use('/api/auth', auth);
  app.use('/api/playlist', requireUser, require('../routes/playlist'));
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
beforeEach(() => jest.resetAllMocks());

async function login(agent) {
  const res = await agent.get('/api/auth/login').expect(200);
  const url = new URL(res.body.authUrl);
  expect(url.searchParams.get('scope').split(' ')).toContain('playlist-modify-private');
  expect(url.searchParams.get('scope').split(' ')).not.toContain('user-read-private');
  expect(url.searchParams.get('redirect_uri')).toBe(process.env.SPOTIFY_REDIRECT_URI);
  return url.searchParams.get('state');
}

test('cookie session survives redirect and refresh, rotated credentials stay server-side, logout ends access', async () => {
  const agent = request.agent(app);
  const state = await login(agent);
  axios.post.mockResolvedValueOnce({ data: { access_token: 'old', refresh_token: 'original', expires_in: 1 } });
  axios.get.mockResolvedValueOnce({ data: { id: 'alice', display_name: 'Alice' } });
  const result = await agent.get('/api/auth/callback').query({ state, code: 'code' }).expect(302);
  expect(result.headers.location).toMatch(/\/playlists$/);
  expect(result.headers['set-cookie'][0]).toContain('HttpOnly');
  axios.post.mockResolvedValueOnce({ data: { access_token: 'new', refresh_token: 'rotated', expires_in: 3600 } });
  const { body } = await agent.get('/api/auth/session').expect(200);
  expect(body).toEqual({ user: { id: 'alice', display_name: 'Alice' } });
  expect(axios.post.mock.calls[1][1].get('refresh_token')).toBe('original');
  const next = 'https://api.spotify.com/v1/me/playlists?offset=2';
  axios.get.mockResolvedValueOnce({ data: { items: [
    { id: 'private', owner: { id: 'alice' } },
    { id: 'mix', owner: { id: 'spotify' }, items: { total: 25 } },
    { id: 'followed', owner: { id: 'someone-else' } }
  ], next } });
  axios.get.mockResolvedValueOnce({ data: { items: [
    { id: 'collaboration', owner: { id: 'someone-else' }, items: { total: 0 } }
  ] } });
  const list = await agent.get('/api/auth/playlists').expect(200);
  expect(list.body.map(playlist => playlist.id)).toEqual(['private', 'collaboration']);
  expect(axios.get.mock.lastCall[0]).toBe(next);
  expect(axios.get.mock.lastCall[1].headers.Authorization).toBe('Bearer new');

  axios.get.mockResolvedValueOnce({ data: { id: 'private', owner: { id: 'alice' } } });
  const item = index => ({ item: { id: String(index), name: 'Track ' + index } });
  const nextItems = 'https://api.spotify.com/v1/playlists/private/items?offset=100';
  axios.get.mockResolvedValueOnce({
    data: { items: Array.from({ length: 100 }, (_, index) => item(index)), next: nextItems }
  });
  axios.get.mockResolvedValueOnce({ data: { items: [item(100), { item: null }, item(0)] } });
  const detail = await agent.get('/api/auth/playlists/private').expect(200);
  const ids = detail.body.tracks.map(track => track.id);
  expect(ids).toEqual([...Array.from({ length: 101 }, (_, index) => String(index)), null, '0']);
  expect(detail.body.tracks[101].is_unavailable).toBe(true);
  expect(axios.get.mock.lastCall[0]).toBe(nextItems);

  axios.get.mockRejectedValueOnce({ response: { status: 429 } });
  await agent.get('/api/auth/playlists').expect(429);
  await agent.get('/api/playlist/user/bob').expect(403);
  await agent.post('/api/auth/logout').expect(204);
  await agent.get('/api/auth/session').expect(401);
});

test('wrong state, denied consent and callbacks from another browser cannot sign in', async () => {
  const agent = request.agent(app);
  const state = await login(agent);
  await request(app).get('/api/auth/callback').query({ state, code: 'code' }).expect(302);
  await agent.get('/api/auth/callback').query({ state: 'wrong', code: 'code' }).expect(302);
  await agent.get('/api/auth/callback').query({ state, code: 'code' }).expect(302);
  const nextState = await login(agent);
  await agent.get('/api/auth/callback').query({ state: nextState, error: 'access_denied' }).expect(302);
  expect(axios.post).not.toHaveBeenCalled();
  await agent.get('/api/playlist/user/alice').expect(401);
});

test('signed-in lock API creates a private Spotify copy and reopens it after the source changes', async () => {
  const agent = request.agent(app);
  const state = await login(agent);
  axios.post.mockResolvedValueOnce({ data: { access_token: 'a', refresh_token: 'r', expires_in: 3600 } });
  axios.get.mockResolvedValueOnce({ data: { id: 'alice' } });
  await agent.get('/api/auth/callback').query({ state, code: 'code' }).expect(302);
  const source = { id: 'source', owner: { id: 'alice' }, name: 'Evening', snapshot_id: 'first' };
  const page = { items: [{ item: { id: 'song', name: 'Song', uri: 'spotify:track:song' } }] };
  axios.get.mockResolvedValueOnce({ data: source }).mockResolvedValueOnce({ data: page }).mockResolvedValueOnce({ data: source });
  axios.post.mockResolvedValueOnce({ data: { id: 'copy' } }).mockResolvedValueOnce({ data: { snapshot_id: 'copied' } });
  const path = '/api/auth/playlists/source/lock';
  const first = await agent.post(path).send({ snapshot: 'first' }).expect(200);
  expect(first.body.url).toBe('https://open.spotify.com/playlist/copy');
  expect(axios.post.mock.calls[1]).toEqual(['https://api.spotify.com/v1/me/playlists',
    expect.objectContaining({ public: false }), expect.objectContaining({ headers: { Authorization: 'Bearer a' } })]);
  expect(axios.post.mock.calls[2][1]).toEqual({ uris: ['spotify:track:song'] });
  await agent.post(path).send({ snapshot: 'first' }).expect(200, first.body);
  expect(axios.post).toHaveBeenCalledTimes(3);
  const second = request.agent(app);
  const secondState = await login(second);
  axios.post.mockResolvedValueOnce({ data: { access_token: 'b', refresh_token: 'br', expires_in: 3600 } });
  axios.get.mockResolvedValueOnce({ data: { id: 'bob' } });
  await second.get('/api/auth/callback').query({ state: secondState, code: 'bob-code' }).expect(302);
  await second.get('/api/auth/archives').expect(200, []);
  const bobSource = { ...source, owner: { id: 'bob' } };
  axios.get.mockResolvedValueOnce({ data: bobSource }).mockResolvedValueOnce({ data: page }).mockResolvedValueOnce({ data: bobSource });
  axios.post.mockResolvedValueOnce({ data: { id: 'bob-copy' } }).mockResolvedValueOnce({ data: { snapshot_id: 'bob-saved' } });
  await second.post(path).send({ snapshot: 'first' }).expect(200);
  const bobHistory = await second.get('/api/auth/archives').expect(200);
  const aliceHistory = await agent.get('/api/auth/archives').expect(200);
  expect(bobHistory.body.map(row => row.url)).toEqual(['https://open.spotify.com/playlist/bob-copy']);
  expect(aliceHistory.body.map(row => row.url)).toEqual(['https://open.spotify.com/playlist/copy']);
  await request(app).post(path).send({ snapshot: 'first' }).expect(401);
});

test('disconnect clears matching sessions and leaves another account signed in', async () => {
  async function connect(id) {
    const agent = request.agent(app);
    const state = await login(agent);
    axios.post.mockResolvedValueOnce({ data: { access_token: 'a', refresh_token: 'b', expires_in: 3600 } });
    axios.get.mockResolvedValueOnce({ data: { id } });
    await agent.get('/api/auth/callback').query({ state, code: 'code' }).expect(302);
    return agent;
  }
  const first = await connect('one');
  const second = await connect('one');
  const separate = await connect('two');
  await first.delete('/api/auth/account').send({ confirm: 'disconnect', userId: 'two' }).expect(204);
  await second.get('/api/auth/session').expect(401);
  await separate.get('/api/auth/session').expect(200);
});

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
  app.use(createSession(MongoStore.create({ client: mongoose.connection.getClient() }), 'test-secret', false));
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

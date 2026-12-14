const { Pool } = require('pg');
const request = require('supertest');
const axios = require('axios');
jest.mock('axios');

const integration = process.env.TEST_POSTGRES_URL ? describe : describe.skip;
integration('Postgres with simulated Spotify', () => {
  let app, admin, storage, schema;
  const source = { id: 'list', name: 'Evening', snapshot_id: 'v1', owner: { id: 'alice' } };
  const tracks = Array.from({ length: 205 }, (_, i) => ({ item: { uri: 'spotify:track:' + (i % 40) } }));
  beforeAll(async () => {
    const url = new URL(process.env.TEST_POSTGRES_URL);
    admin = new Pool({ connectionString: url.href });
    schema = 'refreshlock_test_' + process.pid;
    await admin.query('CREATE SCHEMA ' + schema);
    url.searchParams.set('options', '-c search_path=' + schema);
    Object.assign(process.env, {
      REFRESHLOCK_DATABASE_URL: url.href, SPOTIFY_CLIENT_ID: 'test', SPOTIFY_CLIENT_SECRET: 'test',
      SESSION_SECRET: 'test', TRACKING_SECRET: 'scheduled', SPOTIFY_REDIRECT_URI: 'http://127.0.0.1:5050/api/auth/callback'
    });
    app = await require('../app')();
    storage = require('../storage');
  });
  afterAll(async () => {
    if (storage) await storage.close();
    if (admin) {
      if (storage) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
      await admin.end();
    }
  });

  async function login(id) {
    const agent = request.agent(app);
    const start = await agent.get('/api/auth/login').expect(200);
    const state = new URL(start.body.authUrl).searchParams.get('state');
    axios.post.mockResolvedValueOnce({ data: { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 } });
    axios.get.mockResolvedValueOnce({ data: { id } });
    await agent.get('/api/auth/callback').query({ state, code: 'fake' }).expect(302);
    await agent.get('/api/auth/session').expect(200, { user: { id } });
    return agent;
  }

  test('private copy resumes after rate limiting, history is isolated, tracking stops at logout', async () => {
    await request(app).get('/api/health').expect(200);
    await request(app).post('/api/jobs/track').expect(401);
    const alice = await login('alice');
    const bob = await login('bob');
    axios.get.mockImplementation(async url => ({ data: url.includes('/items') ? { items: tracks } : source }));
    axios.post.mockReset().mockResolvedValueOnce({ data: { id: 'copy1' } })
      .mockResolvedValueOnce({ data: {} }).mockRejectedValueOnce({ response: { status: 429 } })
      .mockResolvedValue({ data: {} });
    const save = () => alice.post('/api/auth/playlists/list/lock').send({ snapshot: 'v1' });
    await save().expect(429);
    const detail = await alice.get('/api/auth/playlists/list').expect(200);
    expect(detail.body.archive.copied).toBe(100);
    const saved = await save().expect(200);
    expect(saved.body).toMatchObject({ copied: 205, complete: true, url: 'https://open.spotify.com/playlist/copy1' });
    await save().expect(200);
    expect(axios.post.mock.calls.map(call => call[1].uris?.length)).toEqual([undefined, 100, 100, 100, 5]);
    await bob.get('/api/auth/archives').expect(200, []);
    await alice.get('/api/auth/archives?sourceId=other').expect(200, []);
    const check = () => request(app).post('/api/jobs/track').set('Authorization', 'Bearer scheduled').expect(204);
    const enable = () => alice.put('/api/auth/playlists/list/tracking').send({ enabled: true }).expect(200);
    await enable();
    source.snapshot_id = 'v2';
    axios.post.mockResolvedValueOnce({ data: { id: 'copy2' } });
    await Promise.all([check(), check()]);
    const history = await alice.get('/api/auth/archives').expect(200);
    expect(history.body.map(row => row.url.split('/').pop())).toEqual(['copy2', 'copy1']);
    expect(axios.post.mock.calls.filter(call => call[1].public === false)).toHaveLength(2);
    await enable();
    await alice.post('/api/auth/logout').expect(204);
    await alice.get('/api/auth/session').expect(401);
    await check();
    const settings = await admin.query('SELECT session_id FROM ' + schema + '.refreshlock_tracking');
    expect(settings.rows).toEqual([{ session_id: null }]);
    const again = await login('alice');
    const otherDevice = await login('alice');
    const path = '/api/auth/account';
    await request(app).delete(path).expect(401);
    await again.delete(path).send({}).expect(403);
    await again.delete(path).set('Origin', 'https://other.invalid').send({ confirm: 'disconnect' }).expect(403);
    await again.delete(path).send({ confirm: 'disconnect' }).expect(204);
    await otherDevice.get('/api/auth/session').expect(401);
    await bob.get('/api/auth/session').expect(200);
    expect(await storage.archives.history('alice')).toEqual([]);
    expect((await admin.query('SELECT id FROM ' + schema + '.refreshlock_tracking')).rows).toEqual([]);
  });
});

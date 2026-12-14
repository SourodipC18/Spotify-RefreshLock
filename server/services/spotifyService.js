const axios = require('axios');

class SpotifyService {
  constructor() {
    this.clientId = process.env.SPOTIFY_CLIENT_ID;
    this.clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
    this.redirectUri = process.env.SPOTIFY_REDIRECT_URI;
  }

  async getPlaylist(playlistId, accessToken) {
    return this.get('https://api.spotify.com/v1/playlists/' + encodeURIComponent(playlistId), accessToken);
  }

  async getPlaylists(userId, accessToken) {
    const playlists = await this.getPages('https://api.spotify.com/v1/me/playlists', accessToken);
    return playlists.filter(playlist => this.isEligiblePlaylist(playlist, userId));
  }

  isEligiblePlaylist(playlist, userId) {
    // Spotify returns metadata but no readable items for its own mixes.
    return Boolean(playlist?.id && playlist.owner?.id !== 'spotify' &&
      (playlist.owner?.id === userId || playlist.items || playlist.tracks || playlist.collaborative));
  }

  async getPlaylistTracks(playlistId, accessToken) {
    const entries = await this.getPages(
      'https://api.spotify.com/v1/playlists/' + encodeURIComponent(playlistId) + '/items?additional_types=track,episode',
      accessToken
    );
    return entries.map(entry => {
      const item = entry?.item ?? entry?.track;
      return {
        id: item?.id ?? null,
        uri: item?.uri ?? null,
        name: item?.name ?? 'Unavailable item',
        artist: item?.artists?.map(artist => artist.name).join(', ') || item?.show?.publisher || 'Unknown artist',
        album: item?.album?.name || item?.show?.name || 'Unknown album',
        duration_ms: item?.duration_ms ?? 0,
        is_local: Boolean(entry?.is_local || item?.is_local),
        is_unavailable: !item || item.is_playable === false,
        preview_url: item?.preview_url,
        external_urls: { spotify: item?.external_urls?.spotify }
      };
    });
  }

  createPrivatePlaylist(name, token) {
    return this.post('me/playlists', { name, public: false }, token);
  }

  appendItems(id, uris, token) {
    return this.post('playlists/' + encodeURIComponent(id) + '/items', { uris }, token);
  }

  async post(path, body, token) {
    const response = await axios.post('https://api.spotify.com/v1/' + path, body, {
      headers: { Authorization: 'Bearer ' + token }, timeout: 15000, maxRedirects: 0
    });
    return response.data;
  }

  async getPages(firstUrl, accessToken) {
    const items = [];
    const visited = new Set();
    for (let nextUrl = firstUrl; nextUrl;) {
      const url = new URL(nextUrl);
      if (url.origin !== 'https://api.spotify.com' || url.username || url.password || visited.has(url.href)) {
        throw new Error('Invalid Spotify pagination URL');
      }
      visited.add(url.href);
      const page = await this.get(url.href, accessToken);
      items.push(...page.items);
      nextUrl = page.next;
    }
    return items;
  }

  async get(url, accessToken) {
    const response = await axios.get(url, {
      headers: { Authorization: 'Bearer ' + accessToken },
      timeout: 15000,
      maxRedirects: 0
    });
    return response.data;
  }

  // Generate authorization URL for user authentication
  generateAuthUrl(state) {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: 'playlist-read-private playlist-read-collaborative playlist-modify-private user-read-private',
      state: state
    });

    return `https://accounts.spotify.com/authorize?${params.toString()}`;
  }

  exchangeCodeForToken(code) {
    return this.requestTokens({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri });
  }

  refreshTokens(refreshToken) {
    return this.requestTokens({ grant_type: 'refresh_token', refresh_token: refreshToken });
  }

  async requestTokens(params) {
    const response = await axios.post('https://accounts.spotify.com/api/token',
      new URLSearchParams(params), {
        auth: { username: this.clientId, password: this.clientSecret },
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 15000
      });
    return response.data;
  }
}

module.exports = new SpotifyService();

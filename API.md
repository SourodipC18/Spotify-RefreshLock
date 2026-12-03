# Spotify Refresh Lock - API Documentation

## Authentication

The API uses Spotify's OAuth 2.0 flow for authentication. Users must authorize the application to access their Spotify data.

### Authorization Flow

1. `GET /api/auth/login` returns the Spotify authorization URL and sets an HTTP-only session cookie.
2. Spotify redirects to `GET /api/auth/callback`. Express validates the state, exchanges the code and redirects to the web app. Spotify tokens stay on the server.
3. `GET /api/auth/session` returns the signed-in user. Protected requests refresh expiring access tokens automatically.
4. `POST /api/auth/logout` ends the session. Playlist routes use the same session cookie and derive the owner from the signed-in account.

## Playlist Management

### Browse Eligible Spotify Playlists

```
GET /api/auth/playlists
Cookie: refreshlock.sid=<session>
```

Returns playlists the signed-in user owns or that Spotify exposes to them as a collaborator.

`GET /api/auth/playlists/:playlistId` returns the live playlist and its ordered items across all pages.

### Lock a version in Spotify

`POST /api/auth/playlists/:playlistId/lock` accepts the `snapshot` returned by the live detail endpoint. The signed-in account receives a dated private copy. Repeating the request for the same source snapshot returns or resumes the existing archive. The response includes the Spotify URL, copied count and skipped source positions. A 409 can indicate a changed source, a save already in progress, or an unconfirmed Spotify write.

### Saved versions and tracking

`GET /api/auth/archives` lists the signed-in user's completed copies, newest first. Pass `sourceId` to show one source playlist. `PUT /api/auth/playlists/:playlistId/tracking` accepts `{ "enabled": true }` to opt in or `false` to disable. The worker checks for new Spotify snapshots about every 15 minutes while the authorizing session is active. After signing out or letting the session expire, start a new session and resume tracking.

### Get Specific Playlist

```
GET /api/playlist/:playlistId?userId=user_id
```

Returns playlist data with current version and metadata.

### Freeze/Unfreeze Playlist

```
POST /api/playlist/freeze
Body: {
  "playlistId": "playlist_id",
  "userId": "user_id",
  "freeze": true/false
}
```

### Get Version History

```
GET /api/playlist/versions/:playlistId?userId=user_id
```

Returns:
```json
{
  "current_version": { ... },
  "version_history": [
    {
      "date": "2025-01-12T00:00:00Z",
      "tracks": [ ... ],
      "snapshot_id": "spotify_snapshot_id"
    }
  ]
}
```

### Revert to Previous Version

```
POST /api/playlist/revert
Body: {
  "playlistId": "playlist_id",
  "userId": "user_id",
  "targetDate": "2025-01-11T00:00:00Z"
}
```

### Update Playlist (Create New Version)

```
POST /api/playlist/update/:playlistId
Body: { "userId": "user_id" }
```

## Data Models

### Playlist Schema

```json
{
  "playlist_id": "string",
  "user_id": "string",
  "name": "string",
  "description": "string",
  "frozen": boolean,
  "current_version": {
    "date": "ISO_date_string",
    "tracks": [Track],
    "snapshot_id": "string"
  },
  "version_history": [PlaylistVersion],
  "created_at": "ISO_date_string",
  "updated_at": "ISO_date_string"
}
```

### Track Schema

```json
{
  "id": "string",
  "name": "string",
  "artist": "string",
  "album": "string",
  "duration_ms": number,
  "preview_url": "string",
  "external_urls": {
    "spotify": "string"
  }
}
```

## Error Handling

All endpoints return appropriate HTTP status codes:

- `200` - Success
- `400` - Bad Request (invalid parameters)
- `401` - Unauthorized (invalid/missing token)
- `404` - Not Found (playlist doesn't exist)
- `500` - Internal Server Error

Error response format:
```json
{
  "error": "Error message description"
}
```

## Rate Limiting

API endpoints are rate-limited to 100 requests per 15 minutes per IP address.

## Auto-Generated Playlist Detection

The system automatically detects these playlist types:
- Daily Mix (1-6)
- Discover Weekly
- Release Radar
- Made For You
- Your Time Capsule
- On Repeat
- Repeat Rewind

## Version Management

- Versions are automatically created daily for unfrozen playlists
- Up to 7 versions are kept per playlist
- Frozen playlists don't create new versions
- Each version includes a snapshot ID from Spotify for consistency


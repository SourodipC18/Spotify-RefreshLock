# Spotify Refresh Lock - Setup Instructions

**Current web app:** Connect Spotify, browse playlists you own or collaborate on, and view their items in order. Choose **Lock this version** to create a dated private Spotify copy, then **Open in Spotify** to play it. RefreshLock preserves duplicate tracks and reports local or unavailable entries. Reopening the same version lets you resume an interrupted save or open the completed copy. The freeze and revert descriptions below refer to the original database prototype.

## Hosted beta

The Vercel project builds the React client and serves the Express API on the same origin. Set the Production variables `CLIENT_ORIGIN`, `SPOTIFY_REDIRECT_URI`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `MONGODB_URI`, `SESSION_SECRET`, `TRACKING_SECRET` and `TRUST_PROXY_HOPS=1`. Use a dedicated hosted MongoDB database with its database name in the URI. Register the exact HTTPS callback in the Spotify dashboard and allowlist both testers. Redeploy after changing variables.

Check `/api/health` for HTTP 200 and `/api/auth/session` for HTTP 401 before signing in. Each tester should save a small playlist they own, edit the original, reopen the copy from Saved versions and confirm the original track order in Spotify. Sign back in as each account and check the archive history belongs to that account.

On Vercel the tracking job is invoked through `POST /api/jobs/track`. The GitHub Actions schedule runs from the default branch. Configure repository variable `REFRESHLOCK_BETA_ORIGIN` and repository secret `REFRESHLOCK_TRACKING_SECRET` to match the deployment. The standalone Express server continues to use its in-process timer.

## Render beta with restricted Atlas access

Deploy `render.yaml` as a Render Blueprint from the branch containing it. Enter `MONGODB_URI` and `SPOTIFY_CLIENT_SECRET` as Render environment secrets. Render generates `SESSION_SECRET`. The app uses the assigned Render URL for its origin and Spotify callback unless you set those variables explicitly.

In Render, open the web service and select **Connect → Outbound**. Add the listed outbound ranges to the Atlas project's **IP Access List**. Register the assigned Render HTTPS URL followed by `/api/auth/callback` in Spotify. After deployment, check the app's `/api/health` endpoint before testing Spotify sign-in. The free Render service sleeps when idle, so automatic tracking only runs while the server is awake.

## Prerequisites

1. **Node.js** (v16 or higher)
2. **MongoDB** (local installation or MongoDB Atlas)
3. **Spotify Developer Account**

## Spotify App Setup

1. Go to [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Create a new app
3. Note down your `Client ID` and `Client Secret`
4. Add `http://127.0.0.1:5050/api/auth/callback` to your redirect URIs

## Installation

1. **Clone and install dependencies:**
```bash
git clone <your-repo-url>
cd spotify-refresh-lock
npm run install-all
```

2. **Set up environment variables:**

**Backend (`server/.env`):**
```env
PORT=5050
MONGODB_URI=mongodb://127.0.0.1:27017/spotify-refresh-lock
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
SPOTIFY_REDIRECT_URI=http://127.0.0.1:5050/api/auth/callback
CLIENT_ORIGIN=http://127.0.0.1:3000
SESSION_SECRET=<generate a random secret>
```

**Frontend (`client/.env`):**
```env
HOST=127.0.0.1
```

3. **Start MongoDB:**
```bash
# If using local MongoDB
mongod

# Or use MongoDB Atlas (cloud)
```

4. **Start the application:**
```bash
npm run dev
```

This will start both the backend (port 5050) and frontend (port 3000).

Use the same loopback host in the browser and the registered callback so the sign-in cookie reaches both ports. Set `SESSION_SECRET` in the ignored `server/.env` file to a random value (generate one with `openssl rand -hex 32`). Development Mode requires an active Premium app owner and allowlisted testers. For deployment, use HTTPS, set `CLIENT_ORIGIN`, and forward `/api` on that origin to Express. Set `TRUST_PROXY_HOPS` only to match your trusted reverse proxy topology.

## Usage

1. Open `http://127.0.0.1:3000`
2. Click "Connect with Spotify"
3. Authorize the application
4. View your auto-generated playlists
5. Click on any playlist to manage it:
   - **Freeze**: Prevent the playlist from updating
   - **Revert**: Go back to a previous version
   - **Version History**: View all saved versions

## Features

- ✅ **Freeze Playlists**: Stop auto-generated playlists from updating
- ✅ **Revert Functionality**: Go back to previous versions
- ✅ **Version History**: View up to 7 days of playlist history
- ✅ **Auto-Generated Detection**: Automatically detects Daily Mix, Discover Weekly, etc.
- ✅ **Modern UI**: Clean, Spotify-inspired interface
- ✅ **Real-time Updates**: See changes immediately

## API Endpoints

- `GET /api/health` - Health check
- `GET /api/auth/login` - Get Spotify auth URL
- `GET /api/auth/callback` - Handle Spotify callback
- `GET /api/auth/playlists` - Get user's auto-generated playlists
- `GET /api/playlist/:id` - Get specific playlist
- `POST /api/playlist/freeze` - Freeze/unfreeze playlist
- `GET /api/playlist/versions/:id` - Get version history
- `POST /api/playlist/revert` - Revert to previous version
- `POST /api/playlist/update/:id` - Update playlist (create new version)

## Troubleshooting

### Common Issues

1. **MongoDB Connection Error**
   - Ensure MongoDB is running
   - Check your `MONGODB_URI` in `.env`

2. **Spotify Authentication Issues**
   - Verify your Client ID and Secret
   - Check redirect URI matches exactly

3. **CORS Errors**
   - Make sure backend is running on port 5050
   - Check API target in `client/src/setupProxy.js`

### Development Tips

- Use browser dev tools to inspect API calls
- Check server logs for detailed error messages
- Test with different Spotify accounts

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

MIT License - see LICENSE file for details


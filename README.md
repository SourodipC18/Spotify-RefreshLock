# Spotify RefreshLock

[Open the invite-only beta](https://spotify-refreshlock-beta.vercel.app)

1. Connect your Spotify account and select an accessible user playlist.
2. Choose **Lock this version** to create a dated private playlist. Duplicate songs stay in order. RefreshLock reports local or unavailable entries it skips.
3. Go to **Saved versions** to see earlier copies first. Choose **Open in Spotify** to play or edit a copy independently of the original.
4. Optionally select **Track changes automatically**. While your session is active, scheduled checks save newly observed versions. Changes between checks can be missed. Sign back in and resume tracking if your session ends.

Spotify controls when its mixes refresh and [does not expose their items](https://developer.spotify.com/personal/documentation/web-api/concepts/playlists). Copy the songs to your own playlist in Spotify before the mix changes. RefreshLock cannot reconstruct versions from before you saved them. See [Spotify recovery options](https://support.spotify.com/sg-en/article/save-recover-playlists/).

## Development

See [setup and hosting](SETUP.md) for the Spotify callback, PostgreSQL or MongoDB configuration and scheduled worker. The current client uses the session-based endpoints under `/api/auth`. The original `/api/playlist` prototype is available only with MongoDB.

Use Node 22 and run `npm run install-all`, then `npm run dev` after configuring `server/.env`. For integration tests, set `TEST_MONGODB_URI` and `TEST_POSTGRES_URL` to isolated test databases. The Postgres suite creates and drops its own schema and is skipped without its test URL.

```sh
npm test --prefix server -- --runInBand
CI=true npm test --prefix client -- --watchAll=false --runInBand
npm run build --prefix client
```

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

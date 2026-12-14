import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';

export default function PlaylistList() {
  const { logout } = useAuth();
  const [playlists, setPlaylists] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/auth/playlists', { signal: controller.signal })
      .then(({ data }) => setPlaylists(data))
      .catch(failure => {
        if (!controller.signal.aborted) {
          setError(failure.response?.data?.error || 'Could not load your Spotify playlists.');
        }
      });
    return () => controller.abort();
  }, []);

  return (
    <main className="container mx-auto px-4 py-8 text-white">
      <header className="mb-8 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">Your Spotify playlists</h1>
        <button onClick={logout} className="rounded-lg bg-spotify-gray px-4 py-2">Sign out</button>
      </header>
      <Link to="/archives" className="mb-6 inline-block text-spotify-green underline">Saved versions</Link>
      <Link to="/privacy" className="ml-5 inline-block text-white underline">Privacy and account controls</Link>
      {error && <p role="alert">{error}</p>}
      {!playlists && !error && <p role="status">Loading playlists…</p>}
      {playlists?.length === 0 && <p>No accessible playlists found. Create a playlist in Spotify, then reload this page.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {playlists?.map(playlist => {
          const count = playlist.items?.total ?? playlist.tracks?.total;
          return (
            <Link key={playlist.id} to={'/playlist/' + encodeURIComponent(playlist.id)}
              className="rounded-lg bg-spotify-gray p-5 hover:bg-gray-700">
              <h2 className="text-xl font-semibold">{playlist.name}</h2>
              {typeof count === 'number' && <p className="text-spotify-lightgray">{count} items</p>}
            </Link>
          );
        })}
      </div>
    </main>
  );
}

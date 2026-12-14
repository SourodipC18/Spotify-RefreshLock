import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';

export default function Privacy() {
  const { user, loading } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function disconnect() {
    setBusy(true);
    setError('');
    try {
      await axios.delete('/api/auth/account', { data: { confirm: 'disconnect' } });
      window.location.replace('/?disconnected=1');
    } catch {
      setBusy(false);
      setError('Could not confirm deletion. Sign in again and retry.');
    }
  }

  return <main className="mx-auto max-w-2xl space-y-5 px-6 py-10 leading-relaxed text-white">
    <Link className="text-spotify-green underline" to={user ? '/playlists' : '/'}>← Back to RefreshLock</Link>
    <h1 className="text-3xl font-bold">Privacy and account controls</h1>
    <p>Updated December 14, 2026</p>
    <h2 className="text-xl font-semibold">What RefreshLock uses</h2>
    <p>When you connect, RefreshLock uses your Spotify ID and display name to identify your account.
      A browser cookie links you to a server session. Spotify access and refresh tokens stay on the server.
      Sessions expire after 30 days unless renewed.</p>
    <p>RefreshLock reads your playlist library, including private and collaborative playlists.
      Locking a version creates a private copy in Spotify. RefreshLock stores playlist names, IDs,
      version identifiers, ordered item references, skipped items, dates and save progress to resume
      interrupted saves and show your history. Audio stays on Spotify.</p>
    <p>Automatic tracking is optional. When enabled, RefreshLock stores the playlist and session
      identifiers and checks for changes in the background. Stop tracking from the playlist page.</p>
    <h2 className="text-xl font-semibold">Where your data goes</h2>
    <p>Spotify handles authorization, library access and playlist creation. Vercel hosts the beta
      and processes web requests. Neon stores the beta’s sessions and playlist records.
      GitHub Actions sends scheduled checks to the server. RefreshLock keeps saved records
      until you delete your data. Signing out ends the current session and preserves your history.</p>
    <h2 className="text-xl font-semibold">Disconnect your account</h2>
    <p>Disconnecting signs you out on all devices, stops tracking and permanently removes your
      RefreshLock history, saved item references and sessions from the active database.
      Your original playlists and private copies stay in Spotify.</p>
    {!loading && !user && <Link className="block text-spotify-green underline" to="/">Sign in to manage your data</Link>}
    {user && !confirm && <button className="rounded border px-4 py-2" onClick={() => setConfirm(true)}>
      Disconnect and delete my data
    </button>}
    {user && confirm && <section className="space-y-3 rounded bg-spotify-gray p-4">
      <p>Delete all RefreshLock data for {user.display_name || user.id}? This cannot be undone.</p>
      <button disabled={busy} className="mr-4 rounded bg-red-700 px-4 py-2" onClick={disconnect}>
        {busy ? 'Deleting…' : 'Permanently delete my RefreshLock data'}
      </button>
      <button disabled={busy} className="underline" onClick={() => setConfirm(false)}>Cancel</button>
    </section>}
    {error && <p role="alert">{error}</p>}
    <p>After disconnecting, go to <a className="text-spotify-green underline" href="https://www.spotify.com/account/apps/"
      target="_blank" rel="noreferrer">Spotify’s app settings</a> and choose Remove Access for Refresh-Lock to revoke its permission.</p>
  </main>;
}

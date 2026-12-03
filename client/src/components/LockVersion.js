import React, { useRef, useState } from 'react';
import axios from 'axios';

export default function LockVersion({ playlist, onSaved }) {
  const [archive, setArchive] = useState(playlist.archive);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const locked = archive?.complete && archive.snapshot === playlist.snapshot;
  const resuming = archive && !archive.complete;

  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.post('/api/auth/playlists/' + encodeURIComponent(playlist.id) + '/lock', {
        snapshot: resuming ? archive.snapshot : playlist.snapshot
      });
      setArchive(data);
      onSaved?.();
    } catch (failure) {
      setError(failure.response?.data?.error || 'Connection interrupted. Retry to resume this save.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="my-4 space-y-3">
      {!locked && <button type="button" onClick={save} disabled={busy || !playlist.snapshot}
        className="rounded-lg bg-spotify-green px-4 py-2 font-semibold text-black disabled:opacity-60">
        {busy ? 'Saving to Spotify…' : resuming ? 'Resume previous save' : 'Lock this version'}
      </button>}
      {error && <p role="alert">{error}</p>}
      {archive?.complete && <div role="status">
        <p>Saved {archive.copied} items to a private playlist.</p>
        <a className="text-spotify-green underline" href={archive.url} target="_blank" rel="noreferrer">Open in Spotify</a>
        {archive.skipped.length > 0 && <details>
          <summary>{archive.skipped.length} items could not be copied</summary>
          <ul>{archive.skipped.map(item => <li key={item.position}>{item.position}. {item.name}</li>)}</ul>
        </details>}
      </div>}
    </div>
  );
}

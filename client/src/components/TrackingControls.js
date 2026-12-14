import React, { useState } from 'react';
import axios from 'axios';

export default function TrackingControls({ playlist }) {
  const [tracking, setTracking] = useState(playlist.tracking);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(enabled) {
    setBusy(true);
    setError('');
    try {
      const { data } = await axios.put('/api/auth/playlists/' + encodeURIComponent(playlist.id) + '/tracking', { enabled });
      setTracking(data);
    } catch (failure) {
      setError(failure.response?.data?.error || 'Could not update tracking.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="my-4 space-y-2">
    {tracking?.enabled && !tracking.connected && <p>Resume tracking with this sign-in session.</p>}
    <div className="flex flex-wrap gap-3">
      {!tracking?.connected && <button className="underline" disabled={busy} onClick={() => update(true)}>
        {tracking?.enabled ? 'Resume tracking' : 'Track changes automatically'}
      </button>}
      {tracking?.enabled && <button className="underline" disabled={busy} onClick={() => update(false)}>
        Stop tracking
      </button>}
    </div>
    {tracking?.connected && <p role="status">Tracking checks for changes while you stay signed in. Checks are scheduled every 15 minutes and may be delayed.</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

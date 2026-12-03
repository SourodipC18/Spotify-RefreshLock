import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import ArchiveHistory from './ArchiveHistory';
import TrackingControls from './TrackingControls';
import LockVersion from './LockVersion';
import TrackList from './TrackList';

export default function PlaylistDetail() {
  const { id } = useParams();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/auth/playlists/' + encodeURIComponent(id), { signal: controller.signal })
      .then(({ data }) => setResult({ id, playlist: data }))
      .catch(error => {
        if (!controller.signal.aborted) {
          setResult({ id, error: error.response?.data?.error || 'Could not load this playlist.' });
        }
      });
    return () => controller.abort();
  }, [id]);

  const current = result?.id === id ? result : null;
  return (
    <main className="container mx-auto px-4 py-8 text-white">
      <Link to="/playlists" className="text-spotify-green">← Back to playlists</Link>
      {!current && <p role="status" className="mt-6">Loading playlist…</p>}
      {current?.error && <p role="alert" className="mt-6">{current.error}</p>}
      {current?.playlist && (
        <section className="mt-6 rounded-lg bg-spotify-gray p-6">
          <h1 className="text-3xl font-bold">{current.playlist.name}</h1>
          {current.playlist.description && <p className="mt-2">{current.playlist.description}</p>}
          <p className="my-4 text-spotify-lightgray">{current.playlist.tracks.length} items</p>
          <LockVersion key={current.playlist.id} playlist={current.playlist} onSaved={() => setRevision(value => value + 1)} />
          <TrackingControls key={id} playlist={current.playlist} />
          <ArchiveHistory key={id} sourceId={id} revision={revision} />
          <TrackList tracks={current.playlist.tracks} />
        </section>
      )}
    </main>
  );
}

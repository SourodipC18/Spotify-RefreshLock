import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';

export default function ArchiveHistory({ sourceId, revision }) {
  const [oldestFirst, setOldestFirst] = useState(true);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/auth/archives', {
      params: sourceId ? { sourceId } : undefined,
      signal: controller.signal
    }).then(({ data }) => setResult({ versions: data })).catch(() => {
      if (!controller.signal.aborted) setResult({ error: 'Could not load saved versions.' });
    });
    return () => controller.abort();
  }, [sourceId, revision]);

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Saved versions</h2>
      {result?.versions?.length > 1 && <label className="flex items-center gap-3">
        Sort by date
        <select className="rounded bg-spotify-gray p-2" value={oldestFirst ? 'asc' : 'desc'}
          onChange={event => setOldestFirst(event.target.value === 'asc')}>
          <option value="asc">Oldest first</option>
          <option value="desc">Newest first</option>
        </select>
      </label>}
      {!result && <p role="status">Loading saved versions…</p>}
      {result?.error && <p role="alert">{result.error}</p>}
      {result?.versions?.length === 0 && <p>No saved versions yet.</p>}
      <ul className="space-y-3">
        {(oldestFirst ? result?.versions?.slice().reverse() : result?.versions)?.map(version => (
          <li key={version.id} className="rounded-lg border border-gray-600 p-3">
            <p>{version.name}</p>
            <p className="text-spotify-lightgray">
              <time dateTime={version.date}>{new Date(version.date).toLocaleString()}</time>
              {' · '}{version.copied} items
            </p>
            <a className="text-spotify-green underline" href={version.url} target="_blank" rel="noreferrer">Open in Spotify</a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ArchivePage() {
  return <main className="container mx-auto space-y-6 p-4 text-white">
    <Link to="/playlists" className="text-spotify-green">← Back to playlists</Link>
    <ArchiveHistory />
  </main>;
}

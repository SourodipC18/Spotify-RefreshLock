import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { ArchivePage } from './components/ArchiveHistory';
import Privacy from './components/Privacy';
import Login from './components/Login';
import PlaylistList from './components/PlaylistList';
import PlaylistDetail from './components/PlaylistDetail';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlaylistProvider } from './context/PlaylistContext';

function SignedIn({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <p>Connecting to Spotify…</p>;
  return user ? children : <Navigate to="/" replace />;
}

function App() {
  return (
    <AuthProvider>
      <PlaylistProvider>
        <Router>
          <div className="min-h-screen bg-spotify-dark">
            <Routes>
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/" element={<Login />} />
              <Route path="/playlists" element={<SignedIn><PlaylistList /></SignedIn>} />
              <Route path="/archives" element={<SignedIn><ArchivePage /></SignedIn>} />
              <Route path="/playlist/:id" element={<SignedIn><PlaylistDetail /></SignedIn>} />
            </Routes>
          </div>
        </Router>
      </PlaylistProvider>
    </AuthProvider>
  );
}

export default App;

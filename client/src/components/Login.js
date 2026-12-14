import React, { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';

const Login = () => {
  const { user, login, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (user) navigate('/playlists', { replace: true });
  }, [user, navigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-spotify-dark">
        <div className="text-white text-xl">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-spotify-dark">
      <div className="max-w-md w-full bg-spotify-gray rounded-lg p-8 shadow-lg">
        <div className="text-center">
          <h1 className="text-3xl font-bold text-white mb-2">
            Spotify Refresh Lock
          </h1>
          <p className="text-spotify-lightgray mb-6">
            Save a dated, editable Spotify copy of an eligible playlist. Open earlier saved copies from Saved versions.
          </p>

          <button
            onClick={login}
            className="w-full bg-spotify-green hover:bg-green-600 text-white font-bold py-3 px-4 rounded-lg transition duration-200"
          >
            Connect with Spotify
          </button>
          
          <p className="mt-5 text-sm text-spotify-lightgray">
            Spotify controls when its mixes refresh. If a playlist was already deleted, check Spotify’s recovery options.
          </p>
          <a className="mt-2 inline-block text-sm text-spotify-green underline"
            href="https://support.spotify.com/article/save-recover-playlists/">
            Recover a playlist in Spotify
          </a>

          {searchParams.get('login') === 'failed' && (
            <p role="alert">Spotify sign-in did not finish. Please try connecting again.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default Login;

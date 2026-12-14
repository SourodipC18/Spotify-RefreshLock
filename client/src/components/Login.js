import React, { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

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
            Save a dated, private copy of a playlist you can access. Open saved versions to play or edit them in Spotify.
          </p>

          <button
            onClick={login}
            className="w-full bg-spotify-green hover:bg-green-600 text-white font-bold py-3 px-4 rounded-lg transition duration-200"
          >
            Connect with Spotify
          </button>
          
          <p className="mt-5 text-sm text-spotify-lightgray">
            This beta is for invited accounts. To keep a Spotify mix, copy its songs to your own playlist in Spotify before the mix refreshes.
          </p>
          <a className="mt-2 inline-block text-sm text-spotify-green underline"
            href="https://support.spotify.com/article/save-recover-playlists/">
            Recover a playlist in Spotify
          </a>

          <Link className="mt-4 block text-sm text-white underline" to="/privacy">Privacy and account controls</Link>
          {searchParams.get('disconnected') === '1' && (
            <p role="status" className="mt-3 text-white">RefreshLock data deleted. You can also remove access in
              {' '}<a className="underline" href="https://www.spotify.com/account/apps/">Spotify settings</a>.</p>
          )}
          {searchParams.get('login') === 'restricted' && (
            <p role="alert">Spotify denied access. Ask the app owner to add your account to the beta.</p>
          )}
          {searchParams.get('login') === 'failed' && (
            <p role="alert">Spotify sign-in did not finish. Please try connecting again.</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default Login;

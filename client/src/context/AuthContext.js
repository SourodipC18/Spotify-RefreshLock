import React, { createContext, useContext, useEffect, useState } from 'react';
import axios from 'axios';

const AuthContext = createContext();
const serviceUnavailable = 'RefreshLock’s server is unavailable. Try again once service is restored.';
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    for (const key of ['spotify_access_token', 'spotify_refresh_token', 'spotify_user']) {
      localStorage.removeItem(key);
    }
    const interceptor = axios.interceptors.response.use(undefined, failure => {
      if (failure.response?.status === 401) setUser(null);
      return Promise.reject(failure);
    });
    axios.get('/api/auth/session')
      .then(({ data }) => { if (active) setUser(data.user); })
      .catch(failure => {
        if (active && failure.response?.status !== 401) {
          setError(failure.response?.status === 503 ? serviceUnavailable : 'Could not reach RefreshLock. Please try again.');
        }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      axios.interceptors.response.eject(interceptor);
    };
  }, []);

  async function login() {
    try {
      const { data } = await axios.get('/api/auth/login');
      window.location.assign(data.authUrl);
    } catch (failure) {
      setError(failure.response?.status === 503 ? serviceUnavailable : 'Could not start Spotify sign-in. Please try again.');
    }
  }

  async function logout() {
    try {
      await axios.post('/api/auth/logout');
      setUser(null);
    } catch {
      setError('Could not sign out. Please try again.');
    }
  }

  return <AuthContext.Provider value={{ user, loading, login, logout }}>
    {error && <p role="alert">{error}</p>}
    {children}
  </AuthContext.Provider>;
}

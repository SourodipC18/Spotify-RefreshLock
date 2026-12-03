import { render, screen } from '@testing-library/react';
import axios from 'axios';
import App from './App';

jest.mock('axios', () => ({
  get: jest.fn(),
  interceptors: { response: { use: jest.fn(), eject: jest.fn() } }
}));

test('a signed-out visitor to a playlist returns to Spotify sign-in', async () => {
  window.history.replaceState({}, '', '/playlists');
  const get = jest.spyOn(axios, 'get').mockRejectedValue({ response: { status: 401 } });
  try {
    render(<App />);
    await screen.findByRole('button', { name: 'Connect with Spotify' });
    expect(window.location.pathname).toBe('/');
    expect(get).toHaveBeenCalledWith('/api/auth/session');
  } finally {
    get.mockRestore();
  }
});

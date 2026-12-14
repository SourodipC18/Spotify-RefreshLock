import { render, screen, fireEvent } from '@testing-library/react';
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

test('saved versions open oldest first and can be reordered', async () => {
  window.history.replaceState({}, '', '/archives');
  axios.get.mockReset().mockResolvedValueOnce({ data: { user: { id: 'alice' } } })
    .mockResolvedValueOnce({ data: [
      { id: '2', name: 'New copy', date: '2026-03-20', copied: 3 },
      { id: '1', name: 'Old copy', date: '2026-03-01', copied: 2 }
    ] });
  render(<App />);
  const order = await screen.findByRole('combobox');
  expect(screen.getAllByRole('listitem')[0].textContent).toContain('Old copy');
  fireEvent.change(order, { target: { value: 'desc' } });
  expect(screen.getAllByRole('listitem')[0].textContent).toContain('New copy');
});

test('deleting data requires a second action and can be canceled', async () => {
  window.history.replaceState({}, '', '/privacy');
  axios.get.mockReset().mockResolvedValueOnce({ data: { user: { id: 'alice' } } });
  render(<App />);
  const disconnect = await screen.findByRole('button', { name: 'Disconnect and delete my data' });
  fireEvent.click(disconnect);
  screen.getByText(/Delete all RefreshLock data for alice/);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByText(/Permanently delete my RefreshLock data/)).toBeNull();
});

import { fireEvent, render, screen } from '@testing-library/react';
import axios from 'axios';
import LockVersion from './LockVersion';

jest.mock('axios', () => ({ post: jest.fn() }));

test('locking a version shows its Spotify link and identifies skipped items', async () => {
  axios.post.mockResolvedValue({ data: {
    snapshot: 'snap', complete: true, copied: 2, skipped: [{ position: 2, name: 'Local song' }],
    url: 'https://open.spotify.com/playlist/copy'
  } });
  render(<LockVersion playlist={{ id: 'source', snapshot: 'snap' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Lock this version' }));
  expect(axios.post).toHaveBeenCalledWith('/api/auth/playlists/source/lock', { snapshot: 'snap' });
  const link = await screen.findByRole('link', { name: 'Open in Spotify' });
  expect(link.getAttribute('href')).toBe('https://open.spotify.com/playlist/copy');
  expect(screen.getByText('2. Local song')).toBeTruthy();
});

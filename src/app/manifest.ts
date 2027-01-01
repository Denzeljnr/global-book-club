import type { MetadataRoute } from 'next';

/** Enough to "Add to Home Screen". Nothing is kept offline: books and chats stay on the server. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Global Book Club',
    short_name: 'Book Club',
    description: 'Read a book together and talk about it.',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#101d17',
    theme_color: '#17372a',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

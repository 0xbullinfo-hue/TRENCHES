import type { MetadataRoute } from 'next';
import { POST_LAUNCH, tokenConfig } from '@/lib/config/token';

export default function manifest(): MetadataRoute.Manifest {
  const ticker = tokenConfig.ticker;
  return {
    id: '/',
    name: POST_LAUNCH && ticker ? `TRENCHLABS — ${ticker} (EXP01)` : 'TRENCHLABS — EXP01',
    short_name: 'TRENCHLABS',
    description:
      'Meet Greg, join the Herd and explore the TRENCHLABS experiment series. Fifty experiments. One direction: up the rock.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F7F0D9',
    theme_color: '#142015',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-192-maskable.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icons/icon-512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

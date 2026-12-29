import type { Metadata, Viewport } from 'next';
import { POST_LAUNCH, tokenConfig } from '@/lib/config/token';
import { JetBrains_Mono, Luckiest_Guy, Permanent_Marker, Space_Grotesk, Titan_One } from 'next/font/google';
import { Toaster } from 'sonner';
import { ServiceWorkerRegistrar } from '@/components/pwa/ServiceWorkerRegistrar';
import './globals.css';
import { Providers } from './providers';

const luckiestGuy = Luckiest_Guy({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const titanOne = Titan_One({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-heading',
  display: 'swap',
});

const permanentMarker = Permanent_Marker({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-marker',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  weight: ['400', '500', '700'],
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: '#F7F0D9',
};

function resolveMetadataBase(): URL {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL || '').trim();
  if (raw) {
    try {
      return new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    } catch {
      // fall through to canonical default
    }
  }
  return new URL('https://www.trenchlabshq.xyz');
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title:
    POST_LAUNCH && tokenConfig.ticker
      ? `${tokenConfig.ticker} | Greg the Grinding Goat — TRENCHLABS EXP01`
      : 'TRENCHLABS | Greg the Grinding Goat — EXP01–EXP50',
  description:
    'Meet Greg the Grinding Goat, join the Herd, and explore the TRENCHLABS experiment series. Fifty experiments. One direction: up the rock.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: POST_LAUNCH && tokenConfig.ticker ? `TRENCHLABS ${tokenConfig.ticker}` : 'TRENCHLABS EXP01',
    statusBarStyle: 'default',
  },
  other: {
    'apple-mobile-web-app-capable': 'yes',
  },
  icons: {
    icon: [
      { url: '/favicon.png', sizes: '64x64', type: 'image/png' },
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { url: '/icon.png', type: 'image/png' },
    ],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
    shortcut: '/favicon.png',
  },
  openGraph: {
    title:
      POST_LAUNCH && tokenConfig.ticker
        ? `${tokenConfig.ticker} | Greg the Grinding Goat — TRENCHLABS EXP01`
        : 'TRENCHLABS | Greg the Grinding Goat — EXP01–EXP50',
    description:
      'Meet Greg the Grinding Goat, join the Herd, and explore the TRENCHLABS experiment series. Fifty experiments. One direction: up the rock.',
    url: 'https://www.trenchlabshq.xyz',
    siteName: 'TrenchLabsHQ',
    images: [
      {
        url: '/images/brand/banners/hero-desktop.webp',
        width: 1200,
        height: 900,
        alt: 'Greg the Grinding Goat climbing The Rock with Pip and the Herd',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title:
      POST_LAUNCH && tokenConfig.ticker
        ? `${tokenConfig.ticker} | Greg the Grinding Goat — TRENCHLABS EXP01`
        : 'TRENCHLABS | Greg the Grinding Goat — EXP01–EXP50',
    description:
      'Meet Greg the Grinding Goat, join the Herd, and explore the TRENCHLABS experiment series. Fifty experiments. One direction: up the rock.',
    images: ['/images/brand/banners/hero-desktop.webp'],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${luckiestGuy.variable} ${titanOne.variable} ${permanentMarker.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="min-h-screen flex flex-col bg-canvas text-text-primary font-sans antialiased"
      >
        <Providers>{children}</Providers>
        <Toaster theme="light" position="bottom-right" richColors />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}


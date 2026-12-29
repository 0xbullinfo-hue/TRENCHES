import React from 'react';
import { PublicHeader } from '@/components/PublicHeader';
import { Footer } from '@/components/Footer';
import { PublicAnalytics } from '@/components/analytics/PublicAnalytics';

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-canvas text-text-primary overflow-x-clip w-full">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2.5 focus:rounded-input focus:bg-mint-400 focus:text-text-inverse focus:font-sans focus:text-xs focus:font-bold focus:uppercase focus:tracking-wider tl-focus-ring"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>
      <Footer />
      <PublicAnalytics />
    </div>
  );
}


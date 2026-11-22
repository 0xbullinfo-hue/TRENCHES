'use client';

import React, { useEffect } from 'react';
import { HexCubeLogo } from '@/components/HexCubeLogo';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[TrenchLabs Global Error]:', error);
  }, [error]);

  return (
    <html lang="en" className="dark">
      <head>
        <style>{`
          :root {
            --ge-canvas: #0E0E10;
            --ge-surface: #16161A;
            --ge-border: #22222A;
            --ge-text: #E0F5EC;
            --ge-muted: #8DB8A8;
            --ge-brand: #4BE5A8;
            --ge-brand-hover: #2BD696;
            --ge-danger: #F87171;
          }
          body {
            background-color: var(--ge-canvas);
            color: var(--ge-text);
          }
        `}</style>
      </head>
      <body className="font-mono min-h-screen bg-canvas text-text-primary flex flex-col items-center justify-center p-6 text-center antialiased">
        <div className="max-w-md w-full rounded-card border border-default bg-surface p-6 space-y-5">
          <div className="flex justify-center">
            <HexCubeLogo size={42} />
          </div>

          <div className="inline-flex items-center gap-2 px-2 py-0.5 rounded-badge bg-status-error/10 border border-status-error/40 text-status-error text-[10px] font-semibold uppercase tracking-[0.05em]">
            <AlertTriangle className="w-4 h-4" />
            <span>Error</span>
          </div>

          <h2 className="font-sans text-xl font-extrabold text-text-primary">
            Something went wrong
          </h2>

          <p className="font-sans text-xs text-text-secondary leading-relaxed">
            The application encountered an unexpected error. Your data is safe — retry or reload the page.
          </p>

          <button
            type="button"
            onClick={() => reset()}
            className="w-full h-10 px-5 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-black text-xs inline-flex items-center justify-center gap-2 cursor-pointer transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
          >
            <RefreshCw className="w-4 h-4 stroke-[2.5]" />
            <span>Reset lab environment</span>
          </button>
        </div>
      </body>
    </html>
  );
}


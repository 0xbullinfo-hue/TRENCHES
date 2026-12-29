import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { ScannerResultsView } from '@/components/scanner/ScannerResultsView';
import { JsonLd } from '@/components/seo/JsonLd';
import { canonicalUrl } from '@/lib/seo/config';
import { buildScannerJsonLd } from '@/lib/seo/structured-data';

export const metadata: Metadata = {
  title: 'CA Analyst — Multi-Chain Token Scanner | TRENCHLABS',
  description:
    'Public read-only contract, liquidity, holder distribution, and trading-risk checker for Solana, Ethereum, BNB Chain, and Base. Free public access without sign-in.',
  alternates: {
    canonical: canonicalUrl('/scanner'),
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: 'CA Analyst — Multi-Chain Token Scanner | TRENCHLABS',
    description:
      'Public read-only smart-contract, liquidity, and risk scanner built in The Lab by TRENCHLABS.',
    url: canonicalUrl('/scanner'),
    type: 'website',
    images: [
      {
        url: canonicalUrl('/images/brand/banners/hero-desktop.webp'),
        width: 1200,
        height: 900,
        alt: 'TRENCHLABS CA Analyst public multi-chain contract risk scanner',
      },
    ],
  },
};

export default function ScannerPage() {
  return (
    <div className="bg-canvas text-text-primary min-h-[60vh]">
      <JsonLd data={buildScannerJsonLd()} />
      <Suspense
        fallback={
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <div className="rounded-card bg-surface border border-default p-6 font-sans text-sm text-text-secondary">
              Loading CA Security Scanner...
            </div>
          </div>
        }
      >
        <ScannerResultsView />
      </Suspense>
    </div>
  );
}

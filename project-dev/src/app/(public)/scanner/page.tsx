import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { ScannerResultsView } from '@/components/scanner/ScannerResultsView';

export const metadata: Metadata = {
  title: 'CA Security Scanner — TrenchLabsHQ',
  description:
    'Public read-only contract, liquidity, holder, and trading-risk research scanner for Solana, Ethereum, BNB Chain, and Base.',
};

export default function ScannerPage() {
  return (
    <div className="bg-canvas text-text-primary min-h-[60vh]">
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

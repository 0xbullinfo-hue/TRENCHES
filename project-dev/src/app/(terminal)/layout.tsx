import React from 'react';
import type { Metadata } from 'next';
import { TerminalHeader } from '@/components/TerminalHeader';
import { AccountDrawer } from '@/components/account/AccountDrawer';
import { TelegramStatusBanner } from '@/components/telegram/TelegramStatusBanner';
import { CommandPalette } from '@/components/CommandPalette';
import { Footer } from '@/components/Footer';

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
  },
};

export default function TerminalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-canvas text-text-primary overflow-x-clip w-full">
      <TerminalHeader />
      <TelegramStatusBanner />
      <main className="flex-1 flex flex-col">{children}</main>
      <AccountDrawer />
      <CommandPalette />
      <Footer />
    </div>
  );
}



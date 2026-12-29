import Link from 'next/link';
import { HexCubeLogo } from '@/components/HexCubeLogo';
import { ArrowLeft, Terminal } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-canvas text-text-primary flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md w-full rounded-card border border-default bg-surface p-6 space-y-5">
        <div className="flex justify-center">
          <HexCubeLogo size={42} />
        </div>

        <div className="inline-flex items-center gap-2 px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
          <Terminal className="w-4 h-4" />
          <span>404 // ROUTE NOT FOUND</span>
        </div>

        <h2 className="font-sans font-extrabold text-xl text-text-primary uppercase tracking-tight">
          Sector Out of Bounds
        </h2>

        <p className="font-sans text-xs text-text-secondary leading-relaxed">
          The requested path is not recognized by the TrenchLabs operating node.
        </p>

        <Link
          href="/"
          role="button" className="w-full h-10 px-5 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
        >
          <ArrowLeft className="w-4 h-4 stroke-[2.5]" />
          <span>RETURN TO BASE</span>
        </Link>
      </div>
    </div>
  );
}


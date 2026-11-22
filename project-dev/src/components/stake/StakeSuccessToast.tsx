'use client';

import React, { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';

interface StakeSuccessToastProps {
  message?: string;
  onClose: () => void;
}

export function StakeSuccessToast({
  message = 'Stake confirmed. Pro access unlocked.',
  onClose,
}: StakeSuccessToastProps) {
  useEffect(() => {
    const timer = setTimeout(onClose, 5000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div
      role="status"
      data-testid="stake-success-toast"
      className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-ink-850 border border-mint-500 text-tl-primary shadow-none animate-in slide-in-from-bottom-5 duration-150"
    >
      <CheckCircle2 className="w-5 h-5 text-mint-400 shrink-0" aria-hidden="true" />
      <span className="font-sans text-sm font-semibold">{message}</span>
      <button
        type="button"
        onClick={onClose}
        className="ml-2 text-tl-secondary hover:text-tl-primary transition-colors rounded p-1 tl-focus-ring"
        aria-label="Close notification"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}


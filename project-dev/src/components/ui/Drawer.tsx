'use client';

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from './cn';
import { handleFocusTrapKeyDown } from '@/lib/ui/focusTrap';

export interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'left' | 'right';
  children: React.ReactNode;
  className?: string;
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  side = 'right',
  children,
  className,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        handleFocusTrapKeyDown(e, panelRef.current);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex"
      style={{ justifyContent: side === 'left' ? 'flex-start' : 'flex-end' }}
    >
      <button
        type="button"
        aria-label="Close panel backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-[#142015]/55 border-none p-0 cursor-default"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'relative z-10 h-full w-full max-w-md bg-[#FFFDF2] text-[#142015] border-[#263B2A]/40 flex flex-col overflow-y-auto',
          side === 'left' ? 'border-r' : 'border-l',
          className
        )}
      >
        <div className="px-5 py-4 border-b border-[#263B2A]/20 flex items-center justify-between gap-3 bg-[#F7F0D9]">
          <div className="min-w-0">
            <h2 className="heading-section text-lg text-[#142015] truncate">{title}</h2>
            {subtitle ? <p className="font-sans text-xs text-[#667365] truncate">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="w-9 h-9 rounded-[10px] border border-[#263B2A]/30 bg-[#FFFDF2] hover:bg-[#EEE8D4] inline-flex items-center justify-center tl-focus-ring"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 p-5">{children}</div>
      </div>
    </div>
  );
};

import React from 'react';
import { cn } from './cn';
import { Button } from './Button';
import { GregCharacterArtwork } from '@/components/brand/GregCharacterArtwork';

export interface EmptyStateProps {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
  icon?: React.ReactNode;
  showGreg?: boolean;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  message,
  actionLabel,
  onAction,
  className,
  icon,
  showGreg = false,
}) => {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center p-8 text-center rounded-card border border-default bg-surface',
        className
      )}
    >
      {showGreg ? (
        <GregCharacterArtwork
          variant="portrait"
          sizes="80px"
          className="w-20 h-20 mb-3 border-[#5A6340]/70"
        />
      ) : (
        icon && <div className="mb-3 text-text-secondary">{icon}</div>
      )}
      <p className="font-sans text-sm text-text-secondary mb-4">{message}</p>
      {actionLabel && onAction && (
        <Button variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
};

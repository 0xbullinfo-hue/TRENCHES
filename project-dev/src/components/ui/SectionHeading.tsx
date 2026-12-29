import React from 'react';
import { cn } from './cn';

export interface SectionHeadingProps {
  eyebrow?: string;
  title: string;
  accentWord?: string;
  description?: string;
  actions?: React.ReactNode;
  align?: 'left' | 'center';
  inverted?: boolean;
  className?: string;
}

export const SectionHeading: React.FC<SectionHeadingProps> = ({
  eyebrow,
  title,
  accentWord,
  description,
  actions,
  align = 'left',
  inverted = false,
  className,
}) => {
  const isCenter = align === 'center';
  return (
    <div
      className={cn(
        'flex flex-col gap-4',
        !isCenter && actions ? 'md:flex-row md:items-end md:justify-between' : '',
        isCenter ? 'items-center text-center' : 'items-start',
        className
      )}
    >
      <div className={cn('space-y-2', isCenter ? 'max-w-2xl' : 'max-w-2xl')}>
        {eyebrow ? (
          <p
            className={cn(
              'font-mono text-[11px] font-bold uppercase tracking-[0.14em]',
              inverted ? 'text-[#F7D7A8]' : 'text-[#B45309]'
            )}
          >
            {eyebrow}
          </p>
        ) : null}
        <h2
          className={cn(
            'heading-display text-3xl sm:text-4xl lg:text-[42px]',
            inverted ? 'text-[#F7F0D9]' : 'text-[#142015]'
          )}
        >
          {title}{' '}
          {accentWord ? (
            <span className={inverted ? 'text-[#F29C4B]' : 'text-[#E67E22]'}>{accentWord}</span>
          ) : null}
        </h2>
        {description ? (
          <p
            className={cn(
              'font-sans text-sm sm:text-base leading-relaxed',
              inverted ? 'text-[#F7F0D9]/85' : 'text-[#465547]'
            )}
          >
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="shrink-0">{actions}</div> : null}
    </div>
  );
};

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  eyebrow,
  title,
  description,
  badge,
  actions,
  className,
}) => {
  return (
    <div
      className={cn(
        'pb-6 border-b border-[#263B2A]/20 flex flex-col sm:flex-row sm:items-end justify-between gap-4',
        className
      )}
    >
      <div className="space-y-2 max-w-3xl">
        {(eyebrow || badge) && (
          <div className="flex flex-wrap items-center gap-2">
            {badge}
            {eyebrow ? (
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#142015]">
                {eyebrow}
              </span>
            ) : null}
          </div>
        )}
        <h1 className="heading-section text-3xl sm:text-4xl text-[#142015]">{title}</h1>
        {description ? (
          <p className="font-sans text-sm sm:text-base text-[#465547] leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div> : null}
    </div>
  );
};

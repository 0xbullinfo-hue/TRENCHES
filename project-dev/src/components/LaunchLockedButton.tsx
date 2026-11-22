import React from 'react';

/** Disabled stand-in for CTAs that are locked until launch. Pass sizing/layout classes only (no bg-/text-/hover: colours). */
export function LaunchLockedButton({
  className = '',
  theme = 'legacy',
  children,
}: {
  className?: string;
  theme?: 'legacy' | 'ink';
  children: React.ReactNode;
}) {
  const palette =
    theme === 'ink'
      ? 'bg-ink-800 border border-ink-600 text-tl-tertiary tl-focus-ring'
      : 'bg-surface border border-border-default text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand focus-visible:outline-offset-2';

  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      title="Available soon"
      className={`${className} ${palette} cursor-not-allowed opacity-75 select-none`}
    >
      {children}
      <span className="sr-only">(available soon)</span>
    </button>
  );
}

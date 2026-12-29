// Table elements receive display overrides to become stacked cards below `md`. Explicit ARIA
// table roles preserve table semantics for assistive tech when CSS changes `display`, so this
// jsx-a11y rule (which does not understand that case) is disabled for this file only.
/* eslint-disable jsx-a11y/no-redundant-roles */
import React from 'react';

/**
 * One DOM, two presentations.
 *
 * - `md` and up: a compact six-column table (columns stay aligned).
 * - Below `md`: every `<tr>` becomes a stacked card with labelled fields, so the page
 *   never needs horizontal scrolling and records are never duplicated for mobile.
 *
 * Explicit ARIA roles keep table semantics when CSS changes `display`.
 */

const CELL_BASE =
  'block md:table-cell min-w-0 text-left md:px-2.5 lg:px-4 md:py-3.5 md:align-top ' +
  'before:block before:mb-0.5 before:font-sans before:text-[10px] before:font-semibold ' +
  'before:uppercase before:tracking-wider before:text-text-secondary ' +
  'before:content-[attr(data-label)] md:before:hidden';

export const LEDGER_ROW_CLASS =
  'grid grid-cols-2 gap-x-4 gap-y-3 md:table-row p-4 md:p-0 ' +
  'rounded-card border border-default bg-graphite-850 ' +
  'md:rounded-none md:border-x-0 md:border-t-0 md:border-b md:border-subtle md:bg-transparent ' +
  'hover:bg-elevated transition-colors';

export const LEDGER_CELL = {
  identity: `${CELL_BASE} col-span-2 before:hidden md:min-w-[180px] lg:min-w-[260px] md:max-w-xs lg:max-w-md`,
  numeric: `${CELL_BASE} font-mono text-xs sm:text-sm tnum md:text-right lg:whitespace-nowrap`,
  source: `${CELL_BASE} col-span-2 md:col-span-1 md:text-right md:whitespace-nowrap`,
} as const;

const HEADERS: { label: string; align: 'left' | 'right' }[] = [
  { label: 'Ticker', align: 'left' },
  { label: 'Entry MCAP', align: 'right' },
  { label: 'Exit MCAP', align: 'right' },
  { label: 'Multiplier', align: 'right' },
  { label: 'PnL', align: 'right' },
  { label: 'DexScreener', align: 'right' },
];

export function LedgerResponsiveTable({
  children,
  footer,
  label = 'Performance ledger records',
  testId,
}: {
  children: React.ReactNode;
  footer?: React.ReactNode;
  label?: string;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="w-full rounded-card border border-default bg-surface md:overflow-x-auto"
    >
      <table
        role="table"
        aria-label={label}
        className="block md:table w-full md:min-w-[680px] border-collapse text-sm"
      >
        <thead role="rowgroup" className="sr-only md:not-sr-only md:table-header-group">
          <tr
            role="row"
            className="md:table-row border-b border-default bg-canvas text-2xs uppercase tracking-wider font-sans font-bold text-text-secondary"
          >
            {HEADERS.map((h) => (
              <th
                key={h.label}
                role="columnheader"
                scope="col"
                className={`px-2.5 lg:px-4 py-3 ${h.align === 'left' ? 'text-left' : 'text-right'}`}
              >
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          role="rowgroup"
          className="block md:table-row-group p-3 space-y-3 md:p-0 md:space-y-0"
        >
          {children}
        </tbody>
      </table>
      {footer}
    </div>
  );
}

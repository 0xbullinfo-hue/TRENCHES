import React from 'react';
import { ShieldCheck } from 'lucide-react';
import type { ExperimentRecordState } from '@/lib/experiments/resolve';
import type { ExperimentStatus } from '@/lib/experiments/data';

export interface ExperimentFactSheetProps {
  code: string;
  status: ExperimentStatus;
  record: ExperimentRecordState;
}

function formatDateUtc(iso: string | null): string {
  if (!iso) return 'Not recorded';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Not recorded';
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function formatTicker(ticker: string): string {
  const trimmed = ticker.trim();
  if (!trimmed) return 'Not recorded';
  return trimmed.startsWith('$') ? trimmed : `$${trimmed}`;
}

export const ExperimentFactSheet: React.FC<ExperimentFactSheetProps> = ({
  code,
  status,
  record,
}) => {
  if (record.kind === 'NOT_LINKED') {
    return (
      <section
        aria-labelledby="exp-facts-heading"
        className="rounded-[12px] bg-[#EEE8D4] border border-[#263B2A]/25 p-5 space-y-2"
      >
        <h2
          id="exp-facts-heading"
          className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#142015]"
        >
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>Factual Record</span>
        </h2>
        <p className="font-sans text-sm text-[#465547]">
          The factual record publishes when {code} opens on-chain. No numbers until then.
        </p>
      </section>
    );
  }

  if (record.kind === 'NOT_PUBLISHED') {
    return (
      <section
        aria-labelledby="exp-facts-heading"
        className="rounded-[12px] bg-[#EEE8D4] border border-[#263B2A]/25 p-5 space-y-2"
      >
        <h2
          id="exp-facts-heading"
          className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#142015]"
        >
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>Factual Record</span>
        </h2>
        <p className="font-sans text-sm text-[#465547]">Record not yet published.</p>
      </section>
    );
  }

  if (record.kind === 'UNAVAILABLE') {
    return (
      <section
        aria-labelledby="exp-facts-heading"
        className="rounded-[12px] bg-[#FCECD8] border border-[#C96A16]/40 p-5 space-y-2"
      >
        <h2
          id="exp-facts-heading"
          className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#9A420A]"
        >
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>Factual Record</span>
        </h2>
        <p className="font-sans text-sm text-[#6E2F06]">
          Record temporarily unavailable — the record store didn&apos;t answer. Nothing here is a zero.
        </p>
      </section>
    );
  }

  const { data, outcome } = record;
  const targetsSummary =
    data.plannedTakeProfits.length > 0
      ? data.plannedTakeProfits
          .map((tp) => (tp.targetMc ? `${tp.label} (${tp.targetMc})` : tp.label))
          .join(' · ')
      : 'Not defined';

  return (
    <section
      aria-labelledby="exp-facts-heading"
      className="rounded-[14px] bg-[#FFFDF2] border-2 border-[#263B2A]/25 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="exp-facts-heading"
          className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#142015]"
        >
          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          <span>Factual Record — {code}</span>
        </h2>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div className="space-y-0.5">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Token name
          </dt>
          <dd className="font-sans font-semibold text-[#142015]">{data.name || 'Not recorded'}</dd>
        </div>

        <div className="space-y-0.5">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Ticker
          </dt>
          <dd className="font-mono font-bold text-[#142015]">{formatTicker(data.ticker)}</dd>
        </div>

        <div className="space-y-0.5 sm:col-span-2">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Contract address
          </dt>
          <dd className="font-mono text-xs text-[#142015] break-all">
            {data.ca?.trim() ? data.ca : 'Not recorded'}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Chain
          </dt>
          <dd className="font-mono text-xs font-bold uppercase text-[#142015]">
            {data.chain || 'Not recorded'}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Recorded entry (market cap)
          </dt>
          <dd className="font-mono text-xs font-bold text-[#142015] tabular-nums">
            {data.entryMarketCap ?? 'Not recorded'}
          </dd>
        </div>

        <div className="sm:col-span-2 rounded-[10px] bg-[#EEE8D4] border border-[#263B2A]/20 p-4 space-y-3">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#465547]">
            Planned levels (set at entry)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-0.5">
              <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
                Planned take-profit targets
              </dt>
              <dd className="font-sans text-sm text-[#142015]">{targetsSummary}</dd>
            </div>
            <div className="space-y-0.5">
              <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
                Planned stop-loss
              </dt>
              <dd className="font-sans text-sm text-[#142015]">
                {data.plannedStopLoss ?? 'Not defined'}
              </dd>
            </div>
          </div>
        </div>

        <div className="sm:col-span-2 rounded-[10px] bg-[#F7F0D9] border-2 border-[#263B2A]/25 p-4 space-y-3">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#142015]">
            Recorded result
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-0.5">
              <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
                Current status
              </dt>
              <dd className="font-mono text-xs font-bold uppercase text-[#142015]">{status}</dd>
            </div>
            <div className="space-y-0.5">
              <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
                Recorded outcome
              </dt>
              <dd className="font-sans font-bold text-sm text-[#142015]">{outcome.label}</dd>
            </div>
          </div>
        </div>

        <div className="space-y-0.5">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Published
          </dt>
          <dd className="font-mono text-xs text-[#465547] tabular-nums">
            {formatDateUtc(data.publishedAt)}
          </dd>
        </div>

        <div className="space-y-0.5">
          <dt className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-[#667365]">
            Last updated
          </dt>
          <dd className="font-mono text-xs text-[#465547] tabular-nums">
            {formatDateUtc(data.updatedAt)}
          </dd>
        </div>
      </dl>

      <p className="pt-3 border-t border-[#263B2A]/15 font-sans text-xs text-[#667365]">
        Planned levels are set when the experiment opens. Outcomes are recorded when it closes.
        Peaks are never counted as realized results.
      </p>
    </section>
  );
};

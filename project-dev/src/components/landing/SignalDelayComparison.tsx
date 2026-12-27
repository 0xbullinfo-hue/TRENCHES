import React from 'react';
import { Layers, ShieldCheck, Zap } from 'lucide-react';
import { MEMBER_USD_TARGET, PRO_STAKE_MIN_LOCK_DAYS, PRO_USD_TARGET } from '@/lib/tiers';
import { cn } from '@/components/ui/cn';

export interface TierAccessWindow {
  tierId: 'FREE' | 'LAB_MEMBER' | 'PRO';
  tierLabel: string;
  costRequirement: string;
  cohortBadge: string;
  standardAlphaCoverage: string;
  maxAlphaAccess: string;
  submitAlphaAccess: string;
  scannerAccess: string;
  executionNote: string;
}

export const MEMBER_COHORT_COVERAGE_LABEL = 'First & last of each 5-post cohort (40%)';
export const PRO_COVERAGE_LABEL = 'All standard Alpha Calls (100%)';

export function getTierAccessComparison(
  memberUsdTarget = MEMBER_USD_TARGET,
  proUsdTarget = PRO_USD_TARGET,
  proMinLockDays = PRO_STAKE_MIN_LOCK_DAYS
): TierAccessWindow[] {
  return [
    {
      tierId: 'PRO',
      tierLabel: 'Pro',
      costRequirement: `Stake $${proUsdTarget} USD for ${proMinLockDays} days`,
      cohortBadge: '100% + MAX Alpha',
      standardAlphaCoverage: 'All standard Alpha Calls',
      maxAlphaAccess: 'Included',
      submitAlphaAccess: 'Included',
      scannerAccess: 'Free (no membership required)',
      executionNote:
        'Full access to every published Alpha Call, all MAX Alpha calls, Submit Alpha, and matching Telegram alerts.',
    },
    {
      tierId: 'LAB_MEMBER',
      tierLabel: 'Member',
      costRequirement: `Hold $${memberUsdTarget} USD`,
      cohortBadge: '40% Cohort Access',
      standardAlphaCoverage: MEMBER_COHORT_COVERAGE_LABEL,
      maxAlphaAccess: 'Locked',
      submitAlphaAccess: 'Not included',
      scannerAccess: 'Free (no membership required)',
      executionNote:
        'No holding-time requirement. Feed visibility and Telegram notifications follow the exact same first-and-last rule in each consecutive 5-post cohort (e.g., positions 1 and 5).',
    },
    {
      tierId: 'FREE',
      tierLabel: 'Free',
      costRequirement: '$0 (Public access)',
      cohortBadge: 'Public Access',
      standardAlphaCoverage: 'Closed ledger archive only',
      maxAlphaAccess: 'Locked',
      submitAlphaAccess: 'Not included',
      scannerAccess: 'Free (no wallet or token required)',
      executionNote:
        'Use the Public CA Scanner freely without connecting a wallet, holding tokens, staking, or registering. Also includes the public ledger and Social Raids.',
    },
  ];
}

interface SignalDelayComparisonProps {
  className?: string;
}

export const SignalDelayComparison: React.FC<SignalDelayComparisonProps> = ({ className }) => {
  const tiers = getTierAccessComparison();

  return (
    <div
      data-testid="access-coverage-comparison"
      aria-labelledby="access-coverage-heading"
      className={cn(
        'rounded-card bg-surface border border-default p-6 space-y-5',
        className
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-default">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-input bg-graphite-850 flex items-center justify-center text-mint-400 shrink-0">
            <Layers className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h3 id="access-coverage-heading" className="font-sans text-base sm:text-lg font-extrabold text-text-primary">
              Access &amp; Alpha coverage comparison
            </h3>
            <p className="font-sans text-xs text-text-secondary">
              Clear comparison of Member vs. PRO eligibility, 5-post cohort Alpha coverage, and free Public CA Scanner access.
            </p>
          </div>
        </div>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary self-start sm:self-auto">
          Public Scanner: Always Free
        </span>
      </div>

      {/* 5-Post Cohort Visual Rule */}
      <div className="p-3.5 sm:p-4 rounded-input bg-graphite-850 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
          <span className="text-mint-400 font-bold">PRO: A1 · A2 · A3 · A4 · A5 (100%)</span>
          <span className="text-text-primary font-semibold">Member: A1 · — · — · — · A5 (40%)</span>
        </div>
        <div className="grid grid-cols-5 gap-1.5" aria-label="Five-post Alpha cohort example">
          {[1, 2, 3, 4, 5].map((pos) => {
            const memberIncluded = pos === 1 || pos === 5;
            return (
              <div
                key={pos}
                className={cn(
                  'px-2 py-1.5 rounded-input border text-center font-mono text-[11px] font-semibold',
                  memberIncluded
                    ? 'bg-mint-900/40 border-mint-700 text-mint-300'
                    : 'bg-canvas border-default text-text-secondary'
                )}
              >
                Post {pos}
                <div className="text-[9px] uppercase font-bold mt-0.5">
                  {memberIncluded ? 'Member + PRO' : 'PRO only'}
                </div>
              </div>
            );
          })}
        </div>
        <p className="font-sans text-xs text-text-secondary">
          Incomplete cohorts never prematurely select their final position (for example, A1–A4 selects only A1 for Members; A5 unlocks when published). MAX Alpha is excluded from cohort counts.
        </p>
      </div>

      {/* Tier Access Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {tiers.map((tier) => {
          const isPro = tier.tierId === 'PRO';
          const isMember = tier.tierId === 'LAB_MEMBER';
          return (
            <div
              key={tier.tierId}
              data-testid={`access-tier-${tier.tierId.toLowerCase()}`}
              className={cn(
                'p-5 rounded-card bg-surface border flex flex-col justify-between space-y-3',
                isPro ? 'border-accent' : 'border-default'
              )}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-sans text-xs font-bold text-text-primary inline-flex items-center gap-1.5">
                    {isPro ? (
                      <Zap className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
                    ) : isMember ? (
                      <Layers className="w-3.5 h-3.5 text-text-primary" aria-hidden="true" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
                    )}
                    {tier.tierLabel}
                  </span>
                  <span
                    className={cn(
                      'font-mono text-[10px] px-2 py-0.5 rounded-badge font-semibold uppercase tracking-[0.05em] tnum',
                      isPro
                        ? 'bg-mint-900/40 text-mint-300 border border-mint-700'
                        : 'bg-graphite-750 text-text-secondary border border-graphite-600'
                    )}
                  >
                    {tier.cohortBadge}
                  </span>
                </div>

                <div className="font-mono text-xs text-mint-400 font-semibold tnum">
                  {tier.costRequirement}
                </div>

                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  {tier.executionNote}
                </p>
              </div>

              <div className="pt-2.5 border-t border-default space-y-1 font-mono text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">Standard Alpha:</span>
                  <span className="text-text-primary text-right">{tier.standardAlphaCoverage}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">MAX Alpha:</span>
                  <span className={isPro ? 'text-mint-400 font-bold' : 'text-text-secondary'}>
                    {tier.maxAlphaAccess}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">Submit Alpha:</span>
                  <span className={isPro ? 'text-mint-400 font-bold' : 'text-text-secondary'}>
                    {tier.submitAlphaAccess}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

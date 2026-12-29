import React from 'react';
import { TierCard } from './TierCard';
import { MarketDataBadge } from '@/components/dashboard/MarketDataBadge';
import { toGenesisProvenanceItem } from '@/lib/stake/provenance';
import { resolveStakePointConfig } from '@/lib/stakepoint/config';
import { getTierThresholds, TOKEN_DECIMALS } from '@/server/db';
import { BUY_LINKS, BUY_LOCK, GENESIS_MINT, SOCIAL_LINKS } from '@/lib/config';
import { tokenConfig } from '@/lib/config/token';
import { LaunchLockedButton } from '@/components/LaunchLockedButton';
import { TrackedCommunityLink } from '@/components/analytics/PublicAnalytics';
import { getFeaturedExperiment, isPrelaunchBrandMode } from '@/lib/brand/experiments';
import { ExperimentStatus } from '@/components/brand/ExperimentStatus';
import {
  ArrowUpRight,
  Check,
  Minus,
  Send,
} from 'lucide-react';

const activeTicker = tokenConfig.ticker;
const tickerOrToken = activeTicker || 'Access Token';

export function formatTokenAmountDisplay(rawString: string, decimals = TOKEN_DECIMALS): string {
  const tokenLabel = isPrelaunchBrandMode() ? 'EXP01' : activeTicker || 'Tokens';
  try {
    const tokens = Number(BigInt(rawString)) / Math.pow(10, decimals);
    if (tokens >= 1_000_000) {
      const val = tokens / 1_000_000;
      return `${val.toFixed(1)}M ${tokenLabel}`;
    }
    if (tokens >= 1_000) {
      const val = tokens / 1_000;
      return `${val.toFixed(1)}K ${tokenLabel}`;
    }
    return `${tokens.toFixed(1)} ${tokenLabel}`;
  } catch {
    return `1.2M ${tokenLabel}`;
  }
}

function formatDate(isoString?: string): string {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

interface MatrixRow {
  feature: string;
  free: boolean | string;
  member: boolean | string;
  pro: boolean | string;
}

function getComparisonMatrix(prelaunch: boolean): MatrixRow[] {
  const tokenLabel = prelaunch ? 'qualifying access token' : tickerOrToken;
  return [
    {
      feature: prelaunch
        ? 'Public CA Analyst (no wallet or membership required)'
        : `Public CA Analyst (no wallet or ${tickerOrToken} required)`,
      free: true,
      member: true,
      pro: true,
    },
    {
      feature: 'Public Track Record & Performance Ledger',
      free: true,
      member: true,
      pro: true,
    },
    {
      feature: 'Community Reward Social Raids & Airdrops',
      free: true,
      member: true,
      pro: true,
    },
    {
      feature: 'Standard Alpha Calls',
      free: false,
      member: 'First & last of each 5-post cohort (40%)',
      pro: 'All (100%)',
    },
    {
      feature: 'Telegram Signal Delivery',
      free: 'Public Channel',
      member: 'Selected cohort alerts (40%)',
      pro: 'All Alpha & MAX Alpha alerts',
    },
    {
      feature: 'MAX Alpha',
      free: false,
      member: false,
      pro: true,
    },
    {
      feature: 'Submit Alpha',
      free: false,
      member: false,
      pro: true,
    },
    {
      feature: 'Automated Take-Profit & Stop-Loss Push Alerts',
      free: false,
      member: 'Selected cohort alerts',
      pro: true,
    },
    {
      feature: 'Eligibility Requirement',
      free: 'Free ($0)',
      member: prelaunch ? 'Hold $25 USD equivalent' : `Hold $25 ${tokenLabel}`,
      pro: prelaunch ? 'Stake $100 USD for 60 days' : `Stake $100 ${tokenLabel} for 60 days`,
    },
  ];
}

export async function TierSection() {
  let memberTokenFormatted = '';
  let proTokenFormatted = '';
  let recalculatedAt = '';
  let priceSource = 'unavailable';
  let stale = true;
  let showFootnote = false;

  try {
    const res = await getTierThresholds();
    recalculatedAt = res.member.valid_from;
    priceSource = res.priceSource;
    stale = res.stale;
    if (res.priceSource !== 'unavailable' && !res.stale) {
      memberTokenFormatted = formatTokenAmountDisplay(res.member.token_amount, TOKEN_DECIMALS);
      proTokenFormatted = formatTokenAmountDisplay(res.pro.token_amount, TOKEN_DECIMALS);
      showFootnote = true;
    }
  } catch {
    showFootnote = false;
  }

  const hasLiveTokenEstimate = Boolean(showFootnote && memberTokenFormatted && proTokenFormatted);
  const stakePointConfig = resolveStakePointConfig();
  const stakePoolLive = stakePointConfig.status === 'ACTIVE';

  const provenanceItem = toGenesisProvenanceItem({
    twap_source: priceSource,
    stale,
    recalculated_at: recalculatedAt,
  });

  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;
  const prelaunch = isPrelaunchBrandMode();
  const exp01 = getFeaturedExperiment();
  const comparisonMatrix = getComparisonMatrix(prelaunch);
  const freeCtaDisabled = false;

  const freeFeatures = [
    prelaunch
      ? 'Free Public CA Analyst (no wallet or pass required)'
      : `Free Public CA Analyst (no wallet or ${tickerOrToken} required)`,
    'Closed calls + P&L ledger',
    'Public results channel',
    'Community Social Raids',
  ];

  const memberFeatures = [
    'First & last of each 5-post Alpha cohort (40%)',
    'Matching Member Telegram alerts (no holding-time wait)',
    'Member Telegram community group',
    'MAX Alpha remains locked',
  ];

  const proFeatures = [
    'All standard Alpha Calls (100%)',
    'All MAX Alpha calls included',
    'Submit Alpha workspace included',
    'Full Alpha & TP/SL Telegram alerts',
    'Pro community group access',
  ];

  return (
    <section id="choose-your-access" className="bg-canvas py-16 border-b border-default scroll-mt-20 sm:scroll-mt-24">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        {/* Section Header */}
        <div className="pb-6 border-b border-default">
          <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
            MEMBERSHIP REQUIREMENT
          </span>
          <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
            Choose your access
          </h2>
          <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
            {prelaunch
              ? 'The Public CA Analyst is free for everyone — no wallet or membership required. Member access requires a $25 USD qualifying wallet balance and PRO requires a $100 USD 60-day StakePoint lock once EXP01 launches.'
              : `The Public CA Analyst is free for everyone — no wallet, membership, or ${tickerOrToken} required. Hold $25 ${tickerOrToken} for Member access or stake $100 ${tickerOrToken} for 60 days to unlock PRO.`}
          </p>
        </div>

        {/* Unified Cards Grid */}
        <div className="rounded-card bg-surface border border-default p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column (4 cols): EXP01 Expedition Pass Info & Actions */}
            <div className="lg:col-span-4 space-y-6 lg:pr-2">
              <ExperimentStatus id={exp01.id} status={exp01.status} compact />

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-sans text-xs font-bold uppercase tracking-wider text-text-secondary">
                    {prelaunch ? 'EXPERIMENT ACCESS KEY' : 'REQUIRED WALLET BALANCE'}
                  </div>
                  <MarketDataBadge item={provenanceItem} />
                </div>
                <div className="font-sans text-3xl sm:text-4xl font-black text-text-primary tracking-tight tnum">
                  <span className="text-mint-400 font-extrabold">
                    {prelaunch ? 'EXP01 LOCKED' : activeTicker ? `EXP01 ${activeTicker} LIVE` : 'EXP01 LIVE'}
                  </span>
                </div>
                <p className="font-sans text-sm text-text-secondary leading-relaxed pt-1">
                  {prelaunch ? (
                    <>
                      Member access requires holding at least{' '}
                      <strong className="text-mint-400">$25 USD</strong> of the EXP01 access token
                      once unlocked, or staking{' '}
                      <strong className="text-mint-400">$100 USD for 60 days</strong> on StakePoint
                      for full PRO access. Token details publish exclusively at launch.
                    </>
                  ) : (
                    <>
                      Hold at least <strong className="text-mint-400">$25 {tickerOrToken}</strong>{' '}
                      {GENESIS_MINT ? (
                        <>
                          from contract{' '}
                          <span className="font-mono text-xs text-text-primary break-all">
                            {GENESIS_MINT}
                          </span>{' '}
                        </>
                      ) : null}
                      in your wallet for Member access, or stake{' '}
                      <strong className="text-mint-400">$100 {tickerOrToken} for 60 days</strong> on StakePoint
                      for full PRO access.
                    </>
                  )}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 space-y-3">
                {BUY_LOCK || !BUY_LINKS.pump ? (
                  <LaunchLockedButton className="w-full h-12 px-6 rounded-input font-mono font-black text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2">
                    <span>EXP01 LOCKED · AVAILABLE AT LAUNCH</span>
                  </LaunchLockedButton>
                ) : (
                  <a
                    href={BUY_LINKS.pump}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full h-12 px-6 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 text-mint-400 border border-accent hover:border-mint-500 font-sans font-medium text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                  >
                    <span>{activeTicker ? `BUY ${activeTicker} ON PUMP.FUN` : 'BUY ON PUMP.FUN'}</span>
                    <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                  </a>
                )}

                <TrackedCommunityLink
                  href={communityUrl || SOCIAL_LINKS.telegram}
                  placement="membership_panel"
                  className="w-full h-10 px-6 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans font-medium text-xs uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                >
                  <Send className="w-4 h-4 text-mint-400" />
                  <span>JOIN TELEGRAM</span>
                  <ArrowUpRight className="w-4 h-4 text-mint-400 stroke-[2.5]" />
                </TrackedCommunityLink>
              </div>
            </div>

            {/* Right Column (8 cols): 3 Tier Cards */}
            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-4 h-full items-stretch">
              {/* FREE */}
              <TierCard
                name="Free"
                priceLabel="$0"
                subtitle="Watch and learn"
                features={freeFeatures}
                ctaLabel="JOIN COMMUNITY"
                ctaHref={communityUrl || '#'}
                ctaDisabled={freeCtaDisabled}
                ctaTooltip={freeCtaDisabled ? 'Community link coming soon' : undefined}
              />

              {/* MEMBER */}
              <TierCard
                name="Member"
                priceLabel={prelaunch || !activeTicker ? '$25 USD held' : `$25 ${activeTicker} held`}
                subtitle="40% cohort access · No wait"
                thresholdLabel={
                  !prelaunch && hasLiveTokenEstimate
                    ? `≈ ${memberTokenFormatted} (live estimate)`
                    : 'Checked live in USD at verification'
                }
                thresholdNote={
                  prelaunch || !activeTicker
                    ? 'Varies with live market price — verified on-chain from your Solana wallet balance after launch.'
                    : `Varies with live ${activeTicker} market price — verified on-chain from your Solana wallet balance.`
                }
                features={memberFeatures}
                ctaLabel="CHECK ACCESS"
                ctaHref="/dashboard"
                ctaDisabled={false}
                ctaAction="connect-wallet"
              />

              {/* PRO */}
              <TierCard
                name="Pro"
                priceLabel="$100 staked"
                subtitle="60-day StakePoint lock · Full Alpha & MAX Alpha"
                thresholdLabel={
                  !prelaunch && hasLiveTokenEstimate
                    ? `≈ ${proTokenFormatted} at deposit (est.)`
                    : 'Evaluated in USD at deposit time'
                }
                thresholdNote={
                  stakePoolLive
                    ? 'Active StakePoint pool requires $100 deposit-time value and ≥ 60-day lock. Withdrawal or balance reduction revokes PRO.'
                    : prelaunch || !activeTicker
                    ? 'StakePoint pool unlocks once EXP01 launches. Withdrawal, closure, or drop below threshold revokes PRO.'
                    : `StakePoint pool launches alongside ${activeTicker}. Withdrawal, closure, or drop below threshold revokes PRO.`
                }
                features={proFeatures}
                ctaLabel={stakePoolLive ? 'Stake on StakePoint' : 'Check PRO eligibility'}
                ctaHref="/dashboard/stake"
                ctaDisabled={false}
                emphasized={true}
                badge="Recommended"
              />
            </div>
          </div>
        </div>

        {/* Responsive Comparison Matrix Table (Section 3.7) */}
        <div className="space-y-4 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="font-sans text-lg sm:text-xl font-extrabold text-text-primary uppercase tracking-tight">
              TIER FEATURE COMPARISON
            </h3>
            <span className="text-xs font-sans text-text-secondary">
              USD-indexed thresholds evaluated on-chain
            </span>
          </div>

          {/* Desktop Table View */}
          <div className="hidden md:block rounded-card bg-surface border border-default overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-default bg-canvas font-sans text-xs uppercase tracking-wider text-text-secondary">
                  <th scope="col" className="py-3.5 px-6 font-bold">Feature</th>
                  <th scope="col" className="py-3.5 px-4 font-bold text-center w-36">Free</th>
                  <th scope="col" className="py-3.5 px-4 font-bold text-center w-48 text-text-primary">Member</th>
                  <th scope="col" className="py-3.5 px-4 font-bold text-center w-56 text-mint-400">Pro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle font-sans text-xs">
                {comparisonMatrix.map((row, idx) => (
                  <tr key={idx} className="hover:bg-elevated transition-colors">
                    <td className="py-3.5 px-6 font-medium text-text-primary">{row.feature}</td>

                    {/* Free */}
                    <td className="py-3.5 px-4 text-center">
                      {typeof row.free === 'boolean' ? (
                        row.free ? (
                          <>
                            <Check className="w-4 h-4 text-mint-400 mx-auto" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="w-4 h-4 text-text-disabled mx-auto" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        <span className="font-mono text-text-secondary">{row.free}</span>
                      )}
                    </td>

                    {/* Member */}
                    <td className="py-3.5 px-4 text-center">
                      {typeof row.member === 'boolean' ? (
                        row.member ? (
                          <>
                            <Check className="w-4 h-4 text-mint-400 mx-auto" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="w-4 h-4 text-text-disabled mx-auto" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        <span className="font-mono text-text-primary font-semibold">{row.member}</span>
                      )}
                    </td>

                    {/* Pro */}
                    <td className="py-3.5 px-4 text-center bg-mint-900/20">
                      {typeof row.pro === 'boolean' ? (
                        row.pro ? (
                          <>
                            <Check className="w-4 h-4 text-mint-400 mx-auto" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="w-4 h-4 text-text-disabled mx-auto" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        <span className="font-mono text-mint-400 font-bold">{row.pro}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards Comparison */}
          <div className="md:hidden space-y-3">
            {comparisonMatrix.map((row, idx) => (
              <div
                key={idx}
                className="p-5 rounded-card bg-surface border border-default space-y-2.5 font-sans text-xs"
              >
                <div className="font-bold text-text-primary leading-tight">{row.feature}</div>
                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-default font-mono text-[11px] text-center">
                  <div className="p-2 rounded-input bg-graphite-850">
                    <div className="text-[10px] text-text-secondary uppercase font-bold">FREE</div>
                    <div className="mt-1 flex items-center justify-center">
                      {typeof row.free === 'boolean' ? (
                        row.free ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="w-3.5 h-3.5 text-text-disabled" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        <span className="truncate">{row.free}</span>
                      )}
                    </div>
                  </div>
                  <div className="p-2 rounded-input bg-graphite-850">
                    <div className="text-[10px] text-text-primary uppercase font-bold">MEMBER</div>
                    <div className="mt-1 flex items-center justify-center">
                      {typeof row.member === 'boolean' ? (
                        row.member ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="w-3.5 h-3.5 text-text-disabled" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        <span className="truncate text-text-primary font-semibold">{row.member}</span>
                      )}
                    </div>
                  </div>
                  <div className="p-2 rounded-input bg-mint-900/40 border border-mint-700">
                    <div className="text-[10px] text-mint-300 uppercase font-bold">PRO</div>
                    <div className="mt-1 flex items-center justify-center">
                      {typeof row.pro === 'boolean' ? (
                        row.pro ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
                            <span className="sr-only">Included</span>
                          </>
                        ) : (
                          <>
                            <Minus className="w-3.5 h-3.5 text-text-disabled" aria-hidden="true" />
                            <span className="sr-only">Not included</span>
                          </>
                        )
                      ) : (
                        <span className="truncate text-mint-300 font-bold">{row.pro}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footnote */}
        {!prelaunch && hasLiveTokenEstimate && recalculatedAt ? (
          <p className="text-center font-sans text-xs text-text-secondary max-w-xl mx-auto pt-2 leading-relaxed">
            Estimated {tickerOrToken} token quantities reflect the latest available oracle quote ({priceSource.toUpperCase()} · updated{' '}
            {formatDate(recalculatedAt)}), are not fixed token amounts, and are verified in USD on-chain at check or deposit time.
          </p>
        ) : (
          <p className="text-center font-sans text-xs text-text-secondary max-w-xl mx-auto pt-2 leading-relaxed">
            {prelaunch || !activeTicker
              ? 'Token quantities are never fixed in advance. Access thresholds are evaluated live in USD on-chain at eligibility check or StakePoint deposit time once EXP01 launches.'
              : `Live ${activeTicker} market pricing is currently unavailable. Token quantities are never fixed in advance and require live on-chain/oracle USD verification at eligibility check or StakePoint deposit time.`}
          </p>
        )}
      </div>
    </section>
  );
}

'use client';

import React from 'react';
import Link from 'next/link';
import { Lock, ShieldAlert, ArrowRight, Sparkles, CheckCircle2 } from 'lucide-react';

export type RestrictedCategory = 'ALPHA' | 'ALPHA_FEED' | 'WATCHLIST' | 'MAX_ALPHA' | 'SUBMIT_ALPHA';
export type UserMembershipTier = 'FREE' | 'MEMBER' | 'PRO';

export interface MembershipRestrictionScreenProps {
  category: RestrictedCategory;
  userTier: UserMembershipTier;
  onUpgradeClick?: () => void;
  /** @deprecated Verification UI renders exclusively on Overview (Amendment 04 §6.3). */
  onVerifyClick?: () => void;
  /** @deprecated Verification UI renders exclusively on Overview (Amendment 04 §6.3). */
  needsVerification?: boolean;
}

interface RestrictionContent {
  categoryName: string;
  categoryDescription: string;
  requiredTier: 'MEMBER' | 'PRO';
  restrictionMessage: string;
  recommendation: string;
  ctaLabel: string;
  ctaHref: string;
  badgeText: string;
}

function getRestrictionContent(
  category: RestrictedCategory,
  userTier: UserMembershipTier
): RestrictionContent {
  if (category === 'ALPHA' || category === 'ALPHA_FEED') {
    // 4.1 FREE user opening ALPHA FEED
    return {
      categoryName: 'ALPHA FEED',
      categoryDescription:
        'Access curated Alpha Calls, including token entries, market intelligence and trading opportunities.',
      requiredTier: 'MEMBER',
      restrictionMessage: 'Alpha Calls are available to verified Members and PRO users.',
      recommendation: 'Upgrade to Member or PRO to unlock Alpha Calls.',
      ctaLabel: 'BECOME A MEMBER',
      ctaHref: '/dashboard?tab=STAKE',
      badgeText: 'MEMBER TIER REQUIRED',
    };
  }

  if (category === 'WATCHLIST') {
    // FREE user opening WATCHLIST
    return {
      categoryName: 'PERSONAL WATCHLIST',
      categoryDescription:
        'Save Alpha Calls and Max Alpha setups to your personal watchlist with custom per-token Telegram TP/SL alerts.',
      requiredTier: userTier === 'MEMBER' ? 'PRO' : 'MEMBER',
      restrictionMessage: 'Unlock Member or PRO access via qualifying token balance or StakePoint to save calls into your personal Watchlist.',
      recommendation: 'Hold ~$25 in the qualifying access token for Member access or stake $100 for 60 days on StakePoint for full PRO access.',
      ctaLabel: 'UNLOCK WATCHLIST ACCESS',
      ctaHref: '/dashboard?tab=STAKE',
      badgeText: 'MEMBER+ ACCESS REQUIRED',
    };
  }

  if (category === 'SUBMIT_ALPHA') {
    return {
      categoryName: 'SUBMIT ALPHA',
      categoryDescription:
        'Submit curated community trade calls for editorial review and ranking inside TRENCHLABS.',
      requiredTier: 'PRO',
      restrictionMessage:
        userTier === 'MEMBER'
          ? 'Your current membership does not include Submit Alpha access.'
          : 'Submit Alpha is a PRO-exclusive workspace.',
      recommendation: 'Upgrade to PRO to submit community Alpha Calls.',
      ctaLabel: 'UPGRADE TO PRO',
      ctaHref: '/dashboard?tab=STAKE',
      badgeText: 'PRO EXCLUSIVE',
    };
  }

  // category === 'MAX_ALPHA'
  if (userTier === 'MEMBER') {
    // 4.5 MEMBER user opening MAX ALPHA
    return {
      categoryName: 'MAX ALPHA',
      categoryDescription:
        'Access premium Alpha Calls reserved for TRENCHLABS PRO members.',
      requiredTier: 'PRO',
      restrictionMessage: 'Your current membership does not include MAX ALPHA access.',
      recommendation: 'Upgrade to PRO to unlock this category.',
      ctaLabel: 'UPGRADE TO PRO',
      ctaHref: '/dashboard?tab=STAKE',
      badgeText: 'PRO EXCLUSIVE',
    };
  }

  // 4.4 FREE user opening MAX ALPHA
  return {
    categoryName: 'MAX ALPHA',
    categoryDescription:
      'Access premium Alpha Calls reserved for TRENCHLABS PRO members.',
    requiredTier: 'PRO',
    restrictionMessage: 'MAX ALPHA is a PRO-exclusive category.',
    recommendation: 'Upgrade to PRO to unlock premium Alpha Calls.',
    ctaLabel: 'UPGRADE TO PRO',
    ctaHref: '/dashboard?tab=STAKE',
    badgeText: 'PRO EXCLUSIVE',
  };
}

export const MembershipRestrictionScreen: React.FC<MembershipRestrictionScreenProps> = ({
  category,
  userTier,
  onUpgradeClick,
  onVerifyClick: _onVerifyClick,
  needsVerification: _needsVerification,
}) => {
  const content = getRestrictionContent(category, userTier);

  return (
    <div
      data-testid="membership-restriction-screen"
      data-category={category}
      data-tier={userTier}
      className="bg-surface border border-default rounded-card p-6 text-center max-w-3xl mx-auto space-y-6 my-4"
    >
      {/* Category Header Badge & Icon */}
      <div className="flex flex-col items-center gap-3">
        <div className="w-14 h-14 rounded-card bg-graphite-850 flex items-center justify-center text-text-secondary">
          <Lock className="w-6 h-6 text-mint-400" />
        </div>
        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 font-mono text-[10px] font-semibold text-mint-300 uppercase tracking-[0.05em]">
          <ShieldAlert className="w-3.5 h-3.5 text-mint-400" />
          <span>{content.badgeText}</span>
        </div>
      </div>

      {/* Category Name & Description */}
      <div className="space-y-2">
        <h2 className="font-sans text-2xl sm:text-3xl font-black text-text-primary uppercase tracking-tight">
          {content.categoryName}
        </h2>
        <p className="font-sans text-sm sm:text-base text-text-secondary max-w-xl mx-auto leading-relaxed">
          {content.categoryDescription}
        </p>
      </div>

      {/* Restriction Message Box */}
      <div className="rounded-input bg-graphite-850 p-5 max-w-xl mx-auto space-y-3 text-left font-sans">
        <div className="space-y-1">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-text-tertiary">
            ACCESS RESTRICTION
          </div>
          <p className="text-sm font-semibold text-text-primary">
            {content.restrictionMessage}
          </p>
        </div>

        <div className="pt-2 border-t border-default space-y-1">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-mint-400">
            RECOMMENDED ACTION
          </div>
          <p className="text-xs text-text-secondary">
            {content.recommendation}
          </p>
        </div>
      </div>

      {/* Locked Format Preview (structural anatomy only — never exposes gated call data) */}
      <div
        data-testid="locked-format-preview"
        className="rounded-input bg-graphite-850 border border-default p-4 max-w-xl mx-auto text-left space-y-2"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-text-secondary">
          <span>WHAT {content.categoryName} UNLOCKS</span>
          <span className="text-mint-400">FORMAT PREVIEW</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
          <div className="p-2 rounded-input bg-surface border border-default">
            <div className="text-text-tertiary">ENTRY &amp; TARGETS</div>
            <div className="text-text-primary font-semibold">MC + TP1–TP3</div>
          </div>
          <div className="p-2 rounded-input bg-surface border border-default">
            <div className="text-text-tertiary">RISK CONTROL</div>
            <div className="text-text-primary font-semibold">Rating + Stop-Loss</div>
          </div>
          <div className="p-2 rounded-input bg-surface border border-default">
            <div className="text-text-tertiary">CONTRACT</div>
            <div className="text-text-primary font-semibold">Chain + Copy CA</div>
          </div>
          <div className="p-2 rounded-input bg-surface border border-default">
            <div className="text-text-tertiary">TELEMETRY</div>
            <div className="text-text-primary font-semibold">Provider Freshness</div>
          </div>
        </div>
      </div>

      {/* Tier Requirement Details */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl mx-auto text-left font-sans text-xs">
        <div className="p-5 rounded-input bg-graphite-850">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-text-secondary">
            <CheckCircle2 className={`w-3.5 h-3.5 ${content.requiredTier === 'MEMBER' ? 'text-mint-400' : 'text-text-tertiary'}`} />
            <span>MEMBER ACCESS</span>
          </div>
          <p className="text-text-secondary text-[11px] mt-1 leading-relaxed">
            Hold at least <strong className="text-text-primary">$25 worth of the qualifying access token</strong> in your connected wallet to unlock Member access (first &amp; last of each 5-post Alpha cohort).
          </p>
        </div>

        <div className="p-5 rounded-input bg-graphite-850">
          <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-text-secondary">
            <Sparkles className={`w-3.5 h-3.5 ${content.requiredTier === 'PRO' ? 'text-mint-400' : 'text-text-tertiary'}`} />
            <span>PRO ACCESS</span>
          </div>
          <p className="text-text-secondary text-[11px] mt-1 leading-relaxed">
            Stake at least <strong className="text-text-primary">$100 worth of the qualifying access token for 60 days</strong> through StakePoint to unlock Pro access. Qualifying stakes are verified independently of your liquid wallet balance.
          </p>
        </div>
      </div>

      {/* Action CTA Button (Overview holds the sole verification UI per Amendment 04 §6.3) */}
      <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
        {onUpgradeClick ? (
          <button type="button" onClick={onUpgradeClick} className="w-full sm:w-auto h-10 px-8 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2">
            <span>{content.ctaLabel}</span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </button>
        ) : (
          <Link
            href={content.ctaHref}
            role="button" className="w-full sm:w-auto h-10 px-8 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans text-xs sm:text-sm font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
          >
            <span>{content.ctaLabel}</span>
            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
          </Link>
        )}
        <Link
          href="/ledger"
          className="w-full sm:w-auto h-10 px-5 rounded-input bg-transparent hover:bg-elevated border border-default hover:border-strong text-text-secondary hover:text-text-primary font-sans text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors tl-focus-ring"
        >
          <span>View Public Ledger</span>
        </Link>
      </div>
    </div>
  );
};


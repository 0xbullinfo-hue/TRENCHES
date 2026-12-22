'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useGenesisBalance } from '@/context/GenesisContext';
import { WALLET_LOCK } from '@/lib/config';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { Button, getButtonClass } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';
import { TierCardProps } from './TierCard.types';

export function TierCard({
  name,
  priceLabel,
  subtitle,
  thresholdLabel,
  thresholdNote,
  features,
  ctaLabel,
  ctaHref,
  ctaDisabled = false,
  ctaTooltip,
  ctaAction = 'link',
  emphasized = false,
  badge,
}: TierCardProps) {
  const trackActiveCta = () => {
    if (name === 'Free') {
      trackPublicEvent('community_click', { placement: 'tier_free' });
    } else if (name === 'Member') {
      trackPublicEvent('membership_cta_click', { tier: 'member', placement: 'tier_cards' });
    } else if (name === 'Pro') {
      trackPublicEvent('membership_cta_click', { tier: 'pro', placement: 'tier_cards' });
    }
  };
  const { connectWallet } = useGenesisBalance();
  const [isLocalhost, setIsLocalhost] = useState(false);

  useEffect(() => {
    const host = window.location.hostname;
    const local = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
    queueMicrotask(() => {
      setIsLocalhost(local);
    });
  }, []);

  const isDirectWalletAction =
    !WALLET_LOCK &&
    !ctaDisabled &&
    ctaAction === 'connect-wallet';
  const isLocalWalletCta =
    !WALLET_LOCK &&
    isLocalhost &&
    ctaDisabled &&
    ctaLabel.toUpperCase().includes('CONNECT WALLET');
  const isExternal = ctaHref.startsWith('http');

  return (
    <div
      className={`relative rounded-card h-full flex flex-col justify-between p-5 transition-colors duration-150 bg-surface ${emphasized
        ? 'border border-accent hover:border-mint-500'
        : 'border border-default hover:bg-elevated hover:border-strong'
        }`}
    >
      {/* Top Header & Badge */}
      <div>
        <div className="flex items-center justify-between min-h-[24px] mb-3">
          <span className="font-sans text-xs font-bold uppercase tracking-wider text-text-secondary">
            {name}
          </span>
          {badge && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-badge text-[10px] font-semibold bg-mint-900/40 text-mint-300 border border-mint-700 uppercase tracking-[0.05em]">
              {badge}
            </span>
          )}
        </div>

        {/* Price & Subtitle (Consistent alignment) */}
        <div className="space-y-1 mb-4 min-h-[88px] flex flex-col justify-start">
          <div className="font-sans text-2xl font-black text-text-primary tracking-tight tnum">
            {priceLabel}
          </div>
          <div className="font-sans text-xs text-text-secondary font-medium">{subtitle}</div>
          {thresholdLabel ? (
            <div className="font-mono text-[11px] text-mint-400 font-semibold pt-0.5 tnum">
              {thresholdLabel}
            </div>
          ) : (
            <div aria-hidden="true" className="font-mono text-[11px] text-text-secondary font-medium pt-0.5 select-none">
              —
            </div>
          )}
          {thresholdNote && (
            <p className="font-sans text-[11px] text-text-secondary leading-snug pt-0.5">
              {thresholdNote}
            </p>
          )}
        </div>

        {/* Feature List */}
        <ul className="space-y-2.5 pt-4 border-t border-default">
          {features.map((feature, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span aria-hidden="true" className="text-mint-400 font-bold text-xs select-none leading-none pt-0.5">✓</span>
              <span className="font-sans text-xs text-text-primary leading-tight">{feature}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* CTA Button (Secondary variant to preserve single-primary-button rule on Landing) */}
      <div className="pt-6 mt-auto">
        {isLocalWalletCta || isDirectWalletAction ? (
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => {
              trackActiveCta();
              connectWallet();
            }}
            className="w-full uppercase font-bold tracking-wide"
          >
            {isLocalWalletCta ? 'CONNECT WALLET' : ctaLabel.toUpperCase()}
          </Button>
        ) : ctaDisabled ? (
          <div data-target-href={ctaHref}>
            <Tooltip content={ctaTooltip}>
              <Button
                type="button"
                disabled
                aria-disabled="true"
                title={ctaTooltip || 'Available at launch'}
                variant="secondary"
                size="md"
                className="w-full text-text-disabled uppercase font-black tracking-wide cursor-not-allowed"
              >
                {ctaLabel.toUpperCase()}
              </Button>
            </Tooltip>
          </div>
        ) : isExternal ? (
          <a
            href={ctaHref}
            target="_blank"
            rel="noreferrer"
            onClick={trackActiveCta}
            className={getButtonClass({
              variant: 'secondary',
              size: 'md',
              className: 'w-full uppercase font-bold tracking-wide',
            })}
          >
            {ctaLabel.toUpperCase()}
          </a>
        ) : (
          <Link
            href={ctaHref}
            prefetch={ctaHref.startsWith('/dashboard') ? false : undefined}
            onClick={trackActiveCta}
            className={getButtonClass({
              variant: 'secondary',
              size: 'md',
              className: 'w-full uppercase font-bold tracking-wide',
            })}
          >
            {ctaLabel.toUpperCase()}
          </Link>
        )}
      </div>
    </div>
  );
}

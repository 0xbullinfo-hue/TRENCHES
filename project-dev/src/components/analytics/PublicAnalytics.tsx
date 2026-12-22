'use client';

import React from 'react';
import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';
import {
  APPROVED_PUBLIC_EVENT_NAMES,
  isAllowedPublicAnalyticsPath,
  trackPublicEvent,
  type CommunityPlacement,
} from '@/lib/analytics/public-events';

const APPROVED_EVENT_NAME_SET = new Set<string>(APPROVED_PUBLIC_EVENT_NAMES);

/**
 * Pure filter for Vercel Web Analytics on public TRENCHLABS routes.
 * Permits page-view and approved custom interaction events strictly for `/`
 * and `/ledger`, rejects private/terminal/admin paths and unapproved event
 * names, and strips query strings and fragments.
 */
export function sanitizePublicAnalyticsEvent(
  event: BeforeSendEvent
): BeforeSendEvent | null {
  try {
    if (
      !event ||
      (event.type !== 'pageview' && event.type !== 'event') ||
      typeof event.url !== 'string'
    ) {
      return null;
    }

    if (event.type === 'event') {
      const candidateName = (event as BeforeSendEvent & { name?: unknown }).name;
      if (
        typeof candidateName === 'string' &&
        !APPROVED_EVENT_NAME_SET.has(candidateName)
      ) {
        return null;
      }
    }

    const fallbackOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://trenchlabshq.xyz';
    const parsed = new URL(event.url, fallbackOrigin);

    if (!isAllowedPublicAnalyticsPath(parsed.pathname)) {
      return null;
    }

    return {
      ...event,
      url: `${parsed.origin}${parsed.pathname}`,
    };
  } catch {
    return null;
  }
}

/**
 * Mounts Vercel Web Analytics exclusively inside `(public)/layout.tsx`
 * for `/` and `/ledger`, with defense-in-depth `beforeSend` route filtering.
 */
export function PublicAnalytics(): React.ReactElement {
  return <Analytics beforeSend={sanitizePublicAnalyticsEvent} />;
}

/** Client anchor wrapper for tracking community_click inside Server Components. */
export function TrackedCommunityLink({
  href,
  placement,
  className,
  children,
}: {
  href: string;
  placement: CommunityPlacement;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={() => trackPublicEvent('community_click', { placement })}
      className={className}
    >
      {children}
    </a>
  );
}

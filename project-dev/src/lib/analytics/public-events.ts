'use client';

import { track as vercelTrack } from '@vercel/analytics';

export const ALLOWED_PUBLIC_ANALYTICS_PATHS = new Set<string>(['/', '/experiments', '/ledger']);

export const MAX_ANALYTICS_PROPERTIES = 2;

export const APPROVED_PUBLIC_EVENT_NAMES = [
  'hero_cta_click',
  'community_click',
  'membership_cta_click',
  'ledger_filter_change',
  'ledger_sort_change',
  'ledger_methodology_open',
  'ledger_ca_copy',
  'ledger_external_click',
] as const;

export type PublicAnalyticsEventName = (typeof APPROVED_PUBLIC_EVENT_NAMES)[number];

export type CommunityPlacement =
  | 'hero'
  | 'header'
  | 'mobile_nav'
  | 'membership_panel'
  | 'tier_free'
  | 'community_section'
  | 'footer';

export type MembershipTierValue = 'member' | 'pro';
export type MembershipPlacement = 'tier_cards';

export type LedgerFilterChain = 'all' | 'solana' | 'ethereum' | 'base' | 'bsc';
export type LedgerRecordChain = 'solana' | 'ethereum' | 'base' | 'bsc' | 'unknown';
export type LedgerSortOrder = 'newest' | 'highest_multiple';

export interface PublicAnalyticsEventMap {
  hero_cta_click: { placement: 'hero' };
  community_click: { placement: CommunityPlacement };
  membership_cta_click: { tier: MembershipTierValue; placement: MembershipPlacement };
  ledger_filter_change: { chain: LedgerFilterChain };
  ledger_sort_change: { sort_order: LedgerSortOrder };
  ledger_methodology_open: undefined;
  ledger_ca_copy: { chain: LedgerRecordChain };
  ledger_external_click: { chain: LedgerRecordChain };
}

type AllowedPropValue = string | number | boolean | null;

const COMMUNITY_PLACEMENTS = new Set<string>([
  'hero',
  'header',
  'mobile_nav',
  'membership_panel',
  'tier_free',
  'community_section',
  'footer',
]);

const MEMBERSHIP_TIERS = new Set<string>(['member', 'pro']);
const MEMBERSHIP_PLACEMENTS = new Set<string>(['tier_cards']);
const FILTER_CHAINS = new Set<string>(['all', 'solana', 'ethereum', 'base', 'bsc']);
const RECORD_CHAINS = new Set<string>(['solana', 'ethereum', 'base', 'bsc', 'unknown']);
const SORT_ORDERS = new Set<string>(['newest', 'highest_multiple']);

export function isAllowedPublicAnalyticsPath(pathname: string | null | undefined): boolean {
  return typeof pathname === 'string' && ALLOWED_PUBLIC_ANALYTICS_PATHS.has(pathname);
}

export function normalizeLedgerRecordChain(raw?: string | null): LedgerRecordChain {
  const c = (raw || '').trim().toLowerCase();
  if (c === 'sol' || c === 'solana') return 'solana';
  if (c === 'eth' || c === 'ethereum') return 'ethereum';
  if (c === 'base') return 'base';
  if (c === 'bsc' || c === 'bnb') return 'bsc';
  return 'unknown';
}

export function normalizeLedgerFilterChain(raw?: string | null): LedgerFilterChain | null {
  const c = (raw || '').trim().toLowerCase();
  if (c === 'all') return 'all';
  const normalized = normalizeLedgerRecordChain(c);
  return normalized === 'unknown' ? null : normalized;
}

export function normalizeLedgerSortOrder(sort: string): LedgerSortOrder | null {
  if (sort === 'newest') return 'newest';
  if (sort === 'multi' || sort === 'highest_multiple') return 'highest_multiple';
  return null;
}

function hasExactKeys(obj: Record<string, unknown>, allowedKeys: string[]): boolean {
  const keys = Object.keys(obj);
  if (keys.length !== allowedKeys.length || keys.length > MAX_ANALYTICS_PROPERTIES) {
    return false;
  }
  return allowedKeys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

export interface ValidatedPublicEvent {
  name: PublicAnalyticsEventName;
  properties?: Record<string, AllowedPropValue>;
}

/**
 * Pure validation guard enforcing route allowlist, approved event names,
 * exact fixed property allowlists, and Vercel's <=2 custom-property cap.
 * Fails closed (returns null) if pathname is missing or private, or payload is invalid.
 */
export function validatePublicAnalyticsEvent(
  name: string,
  properties?: unknown,
  pathnameOverride?: string | null
): ValidatedPublicEvent | null {
  const activePath =
    pathnameOverride !== undefined
      ? pathnameOverride
      : typeof window !== 'undefined' && window.location
        ? window.location.pathname
        : null;

  if (!isAllowedPublicAnalyticsPath(activePath)) {
    return null;
  }

  if (name === 'ledger_methodology_open') {
    if (
      properties !== undefined &&
      (typeof properties !== 'object' ||
        properties === null ||
        Object.keys(properties as Record<string, unknown>).length > 0)
    ) {
      return null;
    }
    return { name };
  }

  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) {
    return null;
  }
  const props = properties as Record<string, unknown>;

  switch (name) {
    case 'hero_cta_click': {
      if (!hasExactKeys(props, ['placement']) || props.placement !== 'hero') return null;
      return { name, properties: { placement: 'hero' } };
    }
    case 'community_click': {
      if (
        !hasExactKeys(props, ['placement']) ||
        typeof props.placement !== 'string' ||
        !COMMUNITY_PLACEMENTS.has(props.placement)
      ) {
        return null;
      }
      return { name, properties: { placement: props.placement } };
    }
    case 'membership_cta_click': {
      if (
        !hasExactKeys(props, ['tier', 'placement']) ||
        typeof props.tier !== 'string' ||
        typeof props.placement !== 'string' ||
        !MEMBERSHIP_TIERS.has(props.tier) ||
        !MEMBERSHIP_PLACEMENTS.has(props.placement)
      ) {
        return null;
      }
      return {
        name,
        properties: { tier: props.tier, placement: props.placement },
      };
    }
    case 'ledger_filter_change': {
      if (
        !hasExactKeys(props, ['chain']) ||
        typeof props.chain !== 'string' ||
        !FILTER_CHAINS.has(props.chain)
      ) {
        return null;
      }
      return { name, properties: { chain: props.chain } };
    }
    case 'ledger_sort_change': {
      if (
        !hasExactKeys(props, ['sort_order']) ||
        typeof props.sort_order !== 'string' ||
        !SORT_ORDERS.has(props.sort_order)
      ) {
        return null;
      }
      return { name, properties: { sort_order: props.sort_order } };
    }
    case 'ledger_ca_copy':
    case 'ledger_external_click': {
      if (
        !hasExactKeys(props, ['chain']) ||
        typeof props.chain !== 'string' ||
        !RECORD_CHAINS.has(props.chain)
      ) {
        return null;
      }
      return { name, properties: { chain: props.chain } };
    }
    default:
      return null;
  }
}

type TrackFn = (
  name: string,
  properties?: Record<string, AllowedPropValue>
) => void;

export interface TrackOptions {
  pathname?: string | null;
  trackFn?: TrackFn;
}

/**
 * Emits an allowlisted public interaction event via Vercel Web Analytics `track()`.
 * Fails closed on private/missing routes and catches all errors so user interactions
 * are never blocked or broken.
 */
export function trackPublicEvent<E extends PublicAnalyticsEventName>(
  ...args: PublicAnalyticsEventMap[E] extends undefined
    ? [name: E, properties?: undefined, options?: TrackOptions]
    : [name: E, properties: PublicAnalyticsEventMap[E], options?: TrackOptions]
): boolean {
  try {
    const [name, properties, options] = args;
    const validated = validatePublicAnalyticsEvent(
      name,
      properties,
      options?.pathname
    );
    if (!validated) {
      return false;
    }

    const emit = options?.trackFn ?? vercelTrack;
    if (validated.properties) {
      emit(validated.name, validated.properties);
    } else {
      emit(validated.name);
    }
    return true;
  } catch {
    return false;
  }
}

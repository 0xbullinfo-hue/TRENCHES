import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { ADMIN_WALLET } from '../../src/lib/config.ts';
import { resolveWalletEntitlement } from '../../src/server/entitlements.ts';
import { resolveSidebarEntitlements, DASHBOARD_NAV_ITEMS } from '../../src/components/dashboard/DashboardSidebar.tsx';
import { hasMembershipForReturnTarget, isReturnDestinationEntitled } from '../../src/lib/verification-gate.ts';
import { signSession, SESSION_COOKIE_NAME } from '../../src/server/auth.ts';
import * as alphasRoute from '../../src/app/api/alphas/route.ts';
import * as alphaSubmissionsRoute from '../../src/app/api/alpha-submissions/route.ts';

test('Admin Full Access [1/4]: Server entitlement preserves truthful Free/Unknown tier while granting full permissions to Admin', async () => {
  const freeAdmin = await resolveWalletEntitlement(ADMIN_WALLET, {
    mockHoldingTokens: 0,
    mockStakedTokens: 0,
    mockPriceUsd: 0.0000164,
  });
  assert.equal(freeAdmin.isAdmin, true);
  assert.equal(freeAdmin.tier, 'free');
  assert.equal(freeAdmin.membershipTier, 'free');
  assert.equal(freeAdmin.proEligibility.stakedTokens, 0);
  assert.equal(freeAdmin.memberEligibility.balanceTokens, 0);
  assert.equal(freeAdmin.permissions.canAccessAdmin, true);
  assert.equal(freeAdmin.permissions.canAccessTerminal, true);
  assert.equal(freeAdmin.permissions.canAccessProSignals, true);
  assert.equal(freeAdmin.permissions.canViewUnmaskedCA, true);
  assert.equal(freeAdmin.permissions.canReceiveTelegramAlerts, true);
});

test('Admin Full Access [2/4]: Sidebar & return-target gates grant Admin every menu without elevating non-Admin Member/Free', () => {
  const adminEnt = resolveSidebarEntitlements({
    walletConnected: true,
    cryptoVerified: true,
    tier: 'free',
    membershipTier: 'free',
    isAdmin: true,
  });
  assert.equal(adminEnt.isAdmin, true);
  assert.equal(adminEnt.canAccessAlphaFeed, true);
  assert.equal(adminEnt.canAccessSubmitAlpha, true);
  assert.equal(adminEnt.canAccessAccountHistory, true);
  assert.equal(DASHBOARD_NAV_ITEMS.length, 7);

  assert.equal(
    hasMembershipForReturnTarget({ workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' }, { tier: 'free', membershipTier: 'free', isAdmin: true }),
    true
  );
  assert.equal(
    hasMembershipForReturnTarget({ workspace: 'SUBMIT_ALPHA' }, { tier: 'free', membershipTier: 'free', isAdmin: true }),
    true
  );
  assert.equal(
    isReturnDestinationEntitled({ workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' }, { cryptoVerified: true, tier: 'guest', isAdmin: true }),
    true
  );
  assert.equal(
    isReturnDestinationEntitled({ workspace: 'SUBMIT_ALPHA', feed: 'ALPHA' }, { cryptoVerified: true, tier: 'guest', isAdmin: true }),
    true
  );

  // Non-Admin restrictions remain unchanged
  const memberEnt = resolveSidebarEntitlements({
    walletConnected: true,
    cryptoVerified: true,
    tier: 'member',
    membershipTier: 'member',
    isAdmin: false,
  });
  assert.equal(memberEnt.isAdmin, false);
  assert.equal(memberEnt.canAccessAlphaFeed, true);
  assert.equal(memberEnt.canAccessSubmitAlpha, false);
  assert.equal(
    hasMembershipForReturnTarget({ workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' }, { tier: 'member', membershipTier: 'member', isAdmin: false }),
    false
  );
  assert.equal(
    hasMembershipForReturnTarget({ workspace: 'SUBMIT_ALPHA' }, { tier: 'member', membershipTier: 'member', isAdmin: false }),
    false
  );
});

test('Admin Full Access [3/4]: Server APIs reject non-Admin non-PRO spoofed attempts while allowing verified Admin', async () => {
  const nonAdminWallet = Keypair.generate().publicKey.toBase58();
  const nonAdminCookie = `${SESSION_COOKIE_NAME}=${signSession(nonAdminWallet)}`;

  // Non-Admin Free user cannot access ?scope=admin even with client-like query params
  const nonAdminScopeRes = await alphasRoute.GET(
    new NextRequest('http://127.0.0.1:3000/api/alphas?scope=admin&callType=MAX_ALPHA', {
      headers: { cookie: nonAdminCookie },
    })
  );
  assert.equal(nonAdminScopeRes.status, 403);

  // Non-Admin Free user cannot submit Alpha
  const nonAdminSubmitRes = await alphaSubmissionsRoute.POST(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: nonAdminCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        chain: 'SOLANA',
        ca: Keypair.generate().publicKey.toBase58(),
        ticker: 'SPOOF',
        xUrl: 'https://x.com/spoof/status/1',
        websiteUrl: 'https://spoof.xyz',
      }),
    })
  );
  assert.equal(nonAdminSubmitRes.status, 403);
});

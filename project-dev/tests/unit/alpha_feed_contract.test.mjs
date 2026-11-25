import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { alphasForTier } from '../../src/server/alphas-data.ts';
import { resolveSidebarEntitlements, DASHBOARD_NAV_ITEMS } from '../../src/components/dashboard/DashboardSidebar.tsx';

test('Alpha Feed Contract [1/3]: Sidebar has exactly one Alpha Feed item and enforces D1 visibility', () => {
  const alphaEntries = DASHBOARD_NAV_ITEMS.filter((item) => item.id === 'ALPHA_FEED' || /alpha\s*calls|max\s*alpha/i.test(item.label));
  assert.equal(alphaEntries.length, 1);
  assert.equal(alphaEntries[0].label, 'Alpha Feed');

  assert.equal(resolveSidebarEntitlements({ walletConnected: false, cryptoVerified: false, tier: 'free', membershipTier: 'free', isAdmin: false }).canAccessAlphaFeed, false);
  assert.equal(resolveSidebarEntitlements({ walletConnected: true, cryptoVerified: true, tier: 'free', membershipTier: 'free', isAdmin: false }).canAccessAlphaFeed, false);
  assert.equal(resolveSidebarEntitlements({ walletConnected: true, cryptoVerified: true, tier: 'free', membershipTier: 'free', isAdmin: true }).canAccessAlphaFeed, false);
  assert.equal(resolveSidebarEntitlements({ walletConnected: true, cryptoVerified: true, tier: 'member', membershipTier: 'member', isAdmin: false }).canAccessAlphaFeed, true);
  assert.equal(resolveSidebarEntitlements({ walletConnected: true, cryptoVerified: true, tier: 'pro', membershipTier: 'pro', isAdmin: false }).canAccessAlphaFeed, true);
});

test('Alpha Feed Contract [2/3]: Server-side alphasForTier strips MAX_ALPHA for Member and Free, and returns both for PRO', async () => {
  const fixtureRegistry = [
    {
      id: 'pub-alpha-1',
      name: 'Alpha Pub',
      ticker: '$ALPH',
      chain: 'SOL',
      quoteToken: 'SOL',
      status: 'LIVE',
      category: 'MOVERS',
      allocationLabel: 'Alloc',
      allocation: '1 SOL',
      endsAt: null,
      risk: 2,
      pinned: false,
      entryMarketCap: '$100K',
      entryMarketCapUsd: 100000,
      minTier: 'LAB_MEMBER',
      ca: 'So11111111111111111111111111111111111111112',
      links: [],
      summary: 'Alpha call',
      marketCap: '$120K',
      marketCapUsd: 120000,
      volume24h: '$10K',
      netInflow24h: '$5K',
      change24hPct: 5,
      age: '5m',
      ageMinutes: 5,
      caller: 'Desk',
      deployedVia: 'Pump.fun',
      callType: 'ALPHA',
      destinations: ['ALPHA'],
      publishStatus: 'PUBLISHED',
      sparkline: [],
    },
    {
      id: 'pub-max-1',
      name: 'Max Pub',
      ticker: '$MAXP',
      chain: 'BASE',
      quoteToken: 'ETH',
      status: 'LIVE',
      category: 'MOVERS',
      allocationLabel: 'Alloc',
      allocation: '2 ETH',
      endsAt: null,
      risk: 3,
      pinned: false,
      entryMarketCap: '$500K',
      entryMarketCapUsd: 500000,
      minTier: 'PRO',
      ca: '0x0000000000000000000000000000000000000001',
      links: [],
      summary: 'Secret PRO call',
      marketCap: '$600K',
      marketCapUsd: 600000,
      volume24h: '$50K',
      netInflow24h: '$20K',
      change24hPct: 15,
      age: '3m',
      ageMinutes: 3,
      caller: 'Desk',
      deployedVia: 'Uniswap',
      callType: 'MAX_ALPHA',
      isMaxAlpha: true,
      destinations: ['MAX_ALPHA'],
      publishStatus: 'PUBLISHED',
      sparkline: [],
    },
  ];

  const lockedItems = await alphasForTier('LOCKED', Date.now(), fixtureRegistry, false, false);
  assert.equal(lockedItems.length, 0);

  const memberItems = await alphasForTier('LAB_MEMBER', Date.now(), fixtureRegistry, false, false);
  assert.deepEqual(memberItems.map((i) => i.id), ['pub-alpha-1']);

  const proItems = await alphasForTier('PRO', Date.now(), fixtureRegistry, false, false);
  assert.deepEqual(proItems.map((i) => i.id), ['pub-max-1', 'pub-alpha-1']);
});

test('Alpha Feed Contract [3/3]: IncubatorHub renders exact Alpha Calls and MAX Alpha tab labels', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/components/dashboard/IncubatorHub.tsx'), 'utf8');
  assert.ok(src.includes('data-testid="alpha-feed-tab-alpha"'));
  assert.ok(src.includes('Alpha Calls'));
  assert.ok(src.includes('data-testid="alpha-feed-tab-max-alpha"'));
  assert.ok(src.includes('MAX Alpha'));
});

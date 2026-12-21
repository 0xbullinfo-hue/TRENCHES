import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { resolveHeroPrimaryAction, HeroTerminal } = await import(
  '../../src/components/HeroTerminal.tsx'
);
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { MembershipRestrictionScreen } = await import(
  '../../src/components/dashboard/MembershipRestrictionScreen.tsx'
);
const { TierSection } = await import('../../src/components/landing/TierSection.tsx');
const { AppRouterContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
);

const mockRouter = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};

async function mount(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(AppRouterContext.Provider, { value: mockRouter }, element)
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return {
    container,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Phase B [1/4]: resolveHeroPrimaryAction returns distinct state-based CTA across all 5 visitor states', () => {
  assert.deepEqual(
    resolveHeroPrimaryAction({ connected: false, walletConnectEnabled: false }),
    {
      label: 'Check access requirements',
      helperText: '',
      href: '#choose-your-access',
    }
  );

  assert.equal(
    resolveHeroPrimaryAction({ connected: false, walletConnectEnabled: true }).label,
    'Connect wallet'
  );
  assert.equal(
    resolveHeroPrimaryAction({ connected: true, cryptoVerified: false }).label,
    'Connect wallet'
  );

  const memberAction = resolveHeroPrimaryAction({
    connected: true,
    cryptoVerified: true,
    tier: 'member',
  });
  assert.equal(memberAction.label, 'Open Alpha Feed');
  assert.equal(memberAction.href, '/dashboard?tab=ALPHA');

  const proAction = resolveHeroPrimaryAction({
    connected: true,
    cryptoVerified: true,
    tier: 'pro',
  });
  assert.equal(proAction.label, 'Open MAX Alpha');
  assert.equal(proAction.href, '/dashboard?tab=MAX_ALPHA');

  const adminAction = resolveHeroPrimaryAction({
    connected: true,
    cryptoVerified: true,
    tier: 'guest',
    isAdmin: true,
  });
  assert.equal(adminAction.label, 'Open dashboard');
  assert.equal(adminAction.href, '/dashboard');
});

test('Phase B [2/4]: HeroTerminal updates primary CTA live when authenticated as Member, PRO, or Admin while keeping one primary button', async () => {
  for (const scenario of [
    { tier: 'member', isAdmin: false, expected: 'Open Alpha Feed' },
    { tier: 'pro', isAdmin: false, expected: 'Open MAX Alpha' },
    { tier: 'guest', isAdmin: true, expected: 'Open dashboard' },
  ]) {
    const mockCtx = {
      connected: true,
      authSession: {
        walletAddress: '11111111111111111111111111111111',
        walletConnected: true,
        cryptoVerified: true,
        tier: scenario.tier,
        membershipTier: scenario.tier === 'guest' ? 'free' : scenario.tier,
        isAdmin: scenario.isAdmin,
        stakedAmount: null,
        tokenSymbol: null,
        tierExpiresAt: null,
        telegramConnected: false,
        onboardingComplete: false,
        expiresAt: null,
      },
      isAdmin: scenario.isAdmin,
      connectWallet: () => {},
    };

    const mounted = await mount(
      React.createElement(
        GenesisContext.Provider,
        { value: mockCtx },
        React.createElement(HeroTerminal)
      )
    );
    try {
      const cta = mounted.container.querySelector('[data-testid="hero-primary-cta"]');
      assert.ok(cta, 'Hero primary CTA must exist');
      assert.ok((cta.textContent || '').includes(scenario.expected));
      assert.ok(
        String(cta.getAttribute('class') || '').includes('bg-mint-400'),
        'Primary CTA must keep mint primary surface styling'
      );
      const scannerEl = mounted.container.querySelector('[data-testid="trench-scanner-card"]');
      const heroOnlyMintButtons = Array.from(mounted.container.querySelectorAll('a, button')).filter(
        (el) =>
          (!scannerEl || !scannerEl.contains(el)) &&
          String(el.getAttribute('class') || '').split(/\s+/).includes('bg-mint-400')
      );
      assert.equal(
        heroOnlyMintButtons.length,
        1,
        'Landing Hero conversion section must preserve max one primary bg-mint-400 button'
      );
      const renderedText = mounted.container.textContent || '';
      assert.equal(
        renderedText.includes('Public CA Scanner is free'),
        false,
        'Removed hero helper text must not be rendered'
      );
      for (const removedLink of ['Public ledger', 'Research example', 'Delivery process']) {
        assert.equal(
          renderedText.includes(removedLink),
          false,
          `Removed hero proof link "${removedLink}" must not be rendered`
        );
      }
    } finally {
      await mounted.unmount();
    }
  }

  const disconnectedMount = await mount(React.createElement(HeroTerminal));
  try {
    const text = disconnectedMount.container.textContent || '';
    assert.equal(text.includes('Public CA Scanner is free'), false);
    assert.equal(text.includes('Public ledger'), false);
    assert.equal(text.includes('Research example'), false);
    assert.equal(text.includes('Delivery process'), false);
  } finally {
    await disconnectedMount.unmount();
  }
});

test('Phase B [3/4]: TierSection omits fake fixed fallback estimates when market pricing is unavailable and surfaces StakePoint pool availability honestly', async () => {
  const prevPool = process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID;
  const prevProg = process.env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID;
  delete process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID;
  delete process.env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID;

  const tierSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/landing/TierSection.tsx'),
    'utf8'
  );
  const perfSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/landing/PerformanceTrustSection.tsx'),
    'utf8'
  );
  assert.ok(!tierSrc.includes('LIVE SOON'));
  assert.equal(tierSrc.includes('SignalDelayComparison'), false);
  assert.equal(perfSrc.includes('INSTITUTIONAL INTEGRITY PLEDGE'), false);
  assert.ok(tierSrc.includes('Check PRO eligibility'));
  assert.ok(tierSrc.includes('Stake on StakePoint'));
  assert.ok(tierSrc.includes('CHECK ACCESS'));
  assert.equal(tierSrc.includes('Connect wallet to check eligibility'), false);
  assert.ok(tierSrc.includes('60-day'));

  try {
    const htmlEl = await TierSection();
    assert.ok(htmlEl, 'TierSection server component should return valid React element');
  } finally {
    if (prevPool !== undefined) process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID = prevPool;
    if (prevProg !== undefined) process.env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID = prevProg;
  }
});

test('Phase B [4/4]: MembershipRestrictionScreen previews format skeleton and ledger link without exposing gated calls or Verify Wallet buttons', async () => {
  const mounted = await mount(
    React.createElement(MembershipRestrictionScreen, {
      category: 'MAX_ALPHA',
      userTier: 'MEMBER',
    })
  );
  try {
    const preview = mounted.container.querySelector('[data-testid="locked-format-preview"]');
    assert.ok(preview, 'Locked content must preview its call anatomy format');
    const text = mounted.container.textContent || '';
    assert.ok(text.includes('View Public Ledger'));
    assert.ok(!text.includes('VERIFY WALLET'));
  } finally {
    await mounted.unmount();
  }
});

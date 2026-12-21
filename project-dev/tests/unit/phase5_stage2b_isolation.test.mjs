import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { AuthProvider, useAuthState } = await import('../../src/context/AuthContext.tsx');
const { WalletContext } = await import('../../src/context/WalletContext.tsx');

const ROOT = path.resolve(process.cwd());

function makeWalletContext(overrides = {}) {
  return {
    connected: false,
    publicKeyBase58: null,
    shortAddress: '',
    ataAddress: null,
    genesisMint: 'EM9M8RaxSjSf2UT2e2xndaBjjC1ijkT2nH5U3j6epump',
    balance: 0,
    formattedBalance: '0',
    tier: { id: 'free', name: 'Free', minTokens: 0 },
    multiplier: 0,
    capSol: 0,
    points: 0,
    isZeroBalance: true,
    isAdmin: false,
    demoPreset: 'disconnected',
    setDemoPreset() {},
    connectWallet() {},
    async switchWallet() {},
    async disconnectDemoOrWallet() {},
    demoEnabled: false,
    boundEvmAddress: '',
    setBoundEvmAddress() {
      return false;
    },
    serverTier: null,
    setOnChainBalance() {},
    setServerTier() {},
    ...overrides,
  };
}

test('Phase 5 Stage 2B [1/4]: providers.tsx removes unused @solana/wallet-adapter-react-ui CSS & WalletModalProvider while preserving core providers', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'app', 'providers.tsx'), 'utf8');

  assert.equal(
    src.includes('@solana/wallet-adapter-react-ui'),
    false,
    'providers.tsx must not import @solana/wallet-adapter-react-ui or its styles.css'
  );
  assert.equal(
    src.includes('WalletModalProvider'),
    false,
    'providers.tsx must not mount unused WalletModalProvider'
  );

  for (const required of [
    'ConnectionProvider',
    'WalletProvider',
    'GenesisProvider',
    'AccountDrawerProvider',
  ]) {
    assert.ok(src.includes(required), `providers.tsx must preserve ${required}`);
  }
});

test('Phase 5 Stage 2B [2/4]: AuthContext skips guest /api/auth/session probe on / and /ledger when pathname is available and retains fallback when pathname is null', async () => {
  const hooksCtx = await import(
    'next/dist/shared/lib/hooks-client-context.shared-runtime.js'
  );
  const PathnameContext = hooksCtx.PathnameContext;
  assert.ok(PathnameContext, 'PathnameContext must be available for route-aware unit testing');

  const origFetch = globalThis.fetch;
  let sessionGets = 0;
  globalThis.fetch = async (url, init) => {
    const method = String(init?.method || 'GET').toUpperCase();
    if (String(url).includes('/api/auth/session') && method === 'GET') {
      sessionGets += 1;
      return {
        ok: false,
        status: 401,
        json: async () => ({
          authenticated: false,
          cryptoVerified: false,
          hasPublishedAlpha: true,
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  let latestAuth = null;
  function ProbeReader() {
    latestAuth = useAuthState();
    return null;
  }

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  try {
    // 1. Public "/" -> 0 anonymous session probes
    sessionGets = 0;
    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(
          PathnameContext.Provider,
          { value: '/' },
          React.createElement(
            WalletContext.Provider,
            { value: makeWalletContext() },
            React.createElement(AuthProvider, null, React.createElement(ProbeReader))
          )
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(sessionGets, 0, 'Unauthenticated guest on "/" must not call GET /api/auth/session');

    // 2. Public "/ledger" -> still 0 anonymous session probes
    await act(async () => {
      root.render(
        React.createElement(
          PathnameContext.Provider,
          { value: '/ledger' },
          React.createElement(
            WalletContext.Provider,
            { value: makeWalletContext() },
            React.createElement(AuthProvider, null, React.createElement(ProbeReader))
          )
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(sessionGets, 0, 'Unauthenticated guest on "/ledger" must not call GET /api/auth/session');

    // 3. Navigate to "/dashboard" -> hydrates guest hasPublishedAlpha cleanly
    await act(async () => {
      root.render(
        React.createElement(
          PathnameContext.Provider,
          { value: '/dashboard' },
          React.createElement(
            WalletContext.Provider,
            { value: makeWalletContext() },
            React.createElement(AuthProvider, null, React.createElement(ProbeReader))
          )
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(sessionGets, 1, 'Navigating to "/dashboard" must probe GET /api/auth/session');
    assert.equal(latestAuth.hasPublishedAlpha, true);
    assert.equal(latestAuth.authSession.cryptoVerified, false);

    // 4. Null pathname fallback (test harness without App Router) -> retains probe
    await act(async () => {
      root.unmount();
    });
    sessionGets = 0;
    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(
          PathnameContext.Provider,
          { value: null },
          React.createElement(
            WalletContext.Provider,
            { value: makeWalletContext() },
            React.createElement(AuthProvider, null, React.createElement(ProbeReader))
          )
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(sessionGets, 1, 'Null pathname must preserve existing guest /api/auth/session probe');
  } finally {
    globalThis.fetch = origFetch;
    await act(async () => {
      if (root) root.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});

test('Phase 5 Stage 2B [3/4]: Connected wallet on "/" still consults GET /api/auth/session', async () => {
  const hooksCtx = await import(
    'next/dist/shared/lib/hooks-client-context.shared-runtime.js'
  );
  const PathnameContext = hooksCtx.PathnameContext;

  const origFetch = globalThis.fetch;
  let sessionGets = 0;
  globalThis.fetch = async (url, init) => {
    const method = String(init?.method || 'GET').toUpperCase();
    if (String(url).includes('/api/auth/session') && method === 'GET') {
      sessionGets += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          authenticated: true,
          cryptoVerified: true,
          wallet: '11111111111111111111111111111111',
          tier: 'member',
          membershipTier: 'member',
          dashboardTier: 'member',
          isAdmin: false,
          hasPublishedAlpha: false,
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ items: [] }) };
  };

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  try {
    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(
          PathnameContext.Provider,
          { value: '/' },
          React.createElement(
            WalletContext.Provider,
            {
              value: makeWalletContext({
                connected: true,
                publicKeyBase58: '11111111111111111111111111111111',
                shortAddress: '1111...1111',
                demoPreset: 'live',
              }),
            },
            React.createElement(AuthProvider, null, React.createElement('div'))
          )
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(
      sessionGets,
      1,
      'Connected wallet on "/" must continue consulting authoritative GET /api/auth/session'
    );
  } finally {
    globalThis.fetch = origFetch;
    await act(async () => {
      if (root) root.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});

test('Phase 5 Stage 2B [4/4]: /api/auth/session still returns HTTP 401 for unauthenticated requests', async () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.SESSION_SECRET = 'stage2b-test-secret-01234567890123456789';
  process.env.NODE_ENV = 'test';
  try {
    const route = await import('../../src/app/api/auth/session/route.ts');
    const res = await route.GET(
      new NextRequest('http://localhost:3008/api/auth/session', { method: 'GET' })
    );
    assert.equal(res.status, 401);
    const json = await res.json();
    assert.equal(json.authenticated, false);
    assert.equal(typeof json.hasPublishedAlpha, 'boolean');
  } finally {
    process.env.SESSION_SECRET = prevSecret;
    process.env.NODE_ENV = prevNodeEnv;
  }
});

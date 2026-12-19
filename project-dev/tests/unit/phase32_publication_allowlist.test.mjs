import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const ORIG_CWD = process.cwd();
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-phase32-'));
fs.mkdirSync(path.join(TEMP_DIR, 'data'), { recursive: true });

const adminKp = Keypair.generate();
const ADMIN_PUB = adminKp.publicKey.toBase58();
process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.ADMIN_WALLET = ADMIN_PUB;
process.env.SESSION_SECRET = 'phase32-allowlist-test-secret-32-chars!!';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.chdir(TEMP_DIR);

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { ILLUSTRATIVE_PIPELINE_EXAMPLES } = await import(
  '../../src/lib/ledger/illustrative-preview.ts'
);
const {
  isExplicitlyPublishedAlphaRecord,
  isEligibleClosedAlphaForLedger,
  isEligiblePublicLedgerEntry,
  mapPublishedClosedCallToLedgerEntry,
  mergeAuthoritativeLedgerEntries,
  normalizeLedgerChain,
} = await import('../../src/lib/ledger/eligibility.ts');
const { computePerformanceStats } = await import('../../src/lib/ledger/performance-stats.ts');
const { getLedgerRecordStatus } = await import('../../src/lib/ledger/record-status.ts');
const { loadDb, saveDb, withDbLock, createLedgerEntry } = await import('../../src/server/db.ts');
const { loadCallsRegistry, saveCallsRegistry, withRegistryLock } = await import(
  '../../src/server/alphas-data.ts'
);
const { getPublicLedgerData } = await import('../../src/server/ledger.ts');
const { GET: ledgerGet } = await import('../../src/app/api/ledger/route.ts');
const { GET: ledgerStatsGet } = await import('../../src/app/api/ledger/stats/route.ts');
const { POST: alphasPost, PATCH: alphasPatch } = await import('../../src/app/api/alphas/route.ts');
const { AdminWorkspace } = await import('../../src/components/admin/AdminWorkspace.tsx');

const VALID_SOL_CA = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const VALID_EVM_CA = '0x1234567890123456789012345678901234567890';

function makeClosedAlpha(overrides = {}) {
  return {
    id: 'alpha-closed-base',
    name: 'Allowlist Alpha',
    ticker: '$ALW',
    chain: 'SOL',
    ca: VALID_SOL_CA,
    status: 'CLOSED',
    callType: 'ALPHA',
    publishStatus: 'PUBLISHED',
    outcome: 'PROFIT',
    lifecycleState: 'CLOSED_PROFIT',
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    marketCap: '$500K',
    marketCapUsd: 500000,
    takeProfits: [
      { label: '2x', multiple: 2, hit: true },
      { label: '5x', multiple: 5, hit: true },
    ],
    stopLoss: '-25% SL',
    summary: 'Closed alpha candidate.',
    publishedAt: '2026-11-18T12:00:00.000Z',
    updatedAt: '2026-11-19T12:00:00.000Z',
    sourceSubmissionId: 'sub-32-1',
    ...overrides,
  };
}

function signAdminRequest(method, pathnameAndSearch, rawBody, tsOffset = 0) {
  const ts = Date.now() + tsOffset;
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const msg = ['TrenchLabs Admin', method, pathnameAndSearch, ts, bodyHash].join('|');
  const pkcs8 = Buffer.concat([
    Buffer.from('302e020100300506032b657004220420', 'hex'),
    Buffer.from(adminKp.secretKey.slice(0, 32)),
  ]);
  const privKey = crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  const sigBytes = crypto.sign(null, Buffer.from(msg, 'utf8'), privKey);
  return {
    'x-admin-wallet': ADMIN_PUB,
    'x-admin-timestamp': String(ts),
    'x-admin-signature': sigBytes.toString('hex'),
  };
}

async function resetStores(calls = [], ledgerEntries = []) {
  await withDbLock(async () => {
    const db = await loadDb();
    db.ledger_entries = ledgerEntries;
    await saveDb(db);
  });
  await withRegistryLock(async () => {
    await saveCallsRegistry(calls);
  });
}

async function mountNode(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(element);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return {
    container,
    async cleanup() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

const origFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ pairs: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  await resetStores([], []);
});

after(() => {
  globalThis.fetch = origFetch;
  process.chdir(ORIG_CWD);
  try {
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore temp cleanup errors
  }
});

test('Phase 3.2 [1/6]: explicit PUBLISHED allowlist accepts only PUBLISHED+CLOSED+resolved records', () => {
  const valid = makeClosedAlpha();
  assert.equal(isExplicitlyPublishedAlphaRecord(valid), true);
  assert.equal(isExplicitlyPublishedAlphaRecord({ publishStatus: ' published ' }), true);
  assert.equal(isEligibleClosedAlphaForLedger(valid), true);

  const mapped = mapPublishedClosedCallToLedgerEntry(valid);
  assert.ok(mapped);
  assert.equal(mapped.publishStatus, 'PUBLISHED');
  assert.equal(mapped.resolution_status, 'RESOLVED');
  assert.equal(mapped.source_type, 'ALPHA_CALL');
  assert.equal(mapped.sourceCallId, valid.id);
  assert.equal(isEligiblePublicLedgerEntry(mapped), true);

  const missing = makeClosedAlpha({ id: 'missing-pub' });
  delete missing.publishStatus;
  const nullPub = makeClosedAlpha({ id: 'null-pub', publishStatus: null });
  const emptyPub = makeClosedAlpha({ id: 'empty-pub', publishStatus: '' });
  const spacePub = makeClosedAlpha({ id: 'space-pub', publishStatus: '   ' });
  const numPub = makeClosedAlpha({ id: 'num-pub', publishStatus: 123 });
  const rejectedStatuses = ['PENDING', 'REVIEW', 'UNPUBLISHED', 'DRAFT', 'ARCHIVED', 'QUEUED'];

  for (const bad of [
    missing,
    nullPub,
    emptyPub,
    spacePub,
    numPub,
    ...rejectedStatuses.map((s) => makeClosedAlpha({ id: `bad-${s}`, publishStatus: s })),
  ]) {
    assert.equal(isExplicitlyPublishedAlphaRecord(bad), false, `${bad.id} must fail allowlist`);
    assert.equal(isEligibleClosedAlphaForLedger(bad), false, `${bad.id} must not enter ledger`);
    assert.equal(mapPublishedClosedCallToLedgerEntry(bad), null, `${bad.id} must not map`);
  }
});

test('Phase 3.2 [2/6]: isEligiblePublicLedgerEntry enforces explicit publication on Alpha-derived records while preserving admin ledger rows', async () => {
  // Alpha-derived records missing publishStatus or with non-PUBLISHED status must be rejected
  assert.equal(
    isEligiblePublicLedgerEntry({
      id: 'alpha-derived-missing',
      ticker: 'MISS',
      chain: 'solana',
      contract_address: VALID_SOL_CA,
      multiplier: '3.0000',
      source_type: 'ALPHA_CALL',
      sourceCallId: 'c-1',
    }),
    false
  );
  assert.equal(
    isEligiblePublicLedgerEntry({
      id: 'alpha-derived-pending',
      ticker: 'PEND',
      chain: 'solana',
      contract_address: VALID_SOL_CA,
      multiplier: '3.0000',
      source_type: 'ALPHA_CALL',
      sourceCallId: 'c-2',
      publishStatus: 'PENDING',
    }),
    false
  );
  assert.equal(
    isEligiblePublicLedgerEntry({
      id: 'alpha-derived-null',
      ticker: 'NULLP',
      chain: 'solana',
      contract_address: VALID_SOL_CA,
      multiplier: '3.0000',
      sourceCallId: 'c-3',
      publishStatus: null,
    }),
    false
  );
  assert.equal(
    isEligiblePublicLedgerEntry({
      id: 'explicit-empty-pub',
      ticker: 'EMPT',
      chain: 'solana',
      contract_address: VALID_SOL_CA,
      multiplier: '3.0000',
      publishStatus: '',
    }),
    false
  );
  assert.equal(
    isEligiblePublicLedgerEntry({
      id: 'alpha-derived-published',
      ticker: 'PUBD',
      chain: 'solana',
      contract_address: VALID_SOL_CA,
      multiplier: '3.0000',
      source_type: 'ALPHA_CALL',
      sourceCallId: 'c-4',
      publishStatus: 'PUBLISHED',
    }),
    true
  );

  // Direct Admin ledger entry (no source_type=ALPHA_CALL, no sourceCallId, no publishStatus) still works
  await resetStores([], []);
  const adminEntry = await createLedgerEntry({
    ticker: 'ADMINLEG',
    chain: 'base',
    contract_address: VALID_EVM_CA,
    multiplier: '2.5',
    entry_price: '$100K',
    exit_price: '$250K',
    closed_at: '2026-11-20T09:00:00.000Z',
    posted_by: ADMIN_PUB,
  });
  assert.equal(isEligiblePublicLedgerEntry(adminEntry), true);
});

test('Phase 3.2 [3/6]: getPublicLedgerData, /api/ledger, /api/ledger/stats and computePerformanceStats exclude all non-PUBLISHED CLOSED records', async () => {
  const missingPub = makeClosedAlpha({ id: 'reg-missing', ticker: '$MISS' });
  delete missingPub.publishStatus;
  const nullPub = makeClosedAlpha({ id: 'reg-null', ticker: '$NULL', publishStatus: null });
  const emptyPub = makeClosedAlpha({ id: 'reg-empty', ticker: '$EMPT', publishStatus: '' });
  const pendingPub = makeClosedAlpha({ id: 'reg-pending', ticker: '$PEND', publishStatus: 'PENDING' });
  const reviewPub = makeClosedAlpha({ id: 'reg-review', ticker: '$REV', publishStatus: 'REVIEW' });
  const unpub = makeClosedAlpha({ id: 'reg-unpub', ticker: '$UNPB', publishStatus: 'UNPUBLISHED' });
  const draftPub = makeClosedAlpha({ id: 'reg-draft', ticker: '$DRFT', publishStatus: 'DRAFT' });
  const archPub = makeClosedAlpha({ id: 'reg-arch', ticker: '$ARCH', publishStatus: 'ARCHIVED' });
  const activePublished = makeClosedAlpha({
    id: 'reg-active-pub',
    ticker: '$ACTV',
    status: 'LIVE',
    outcome: 'PENDING',
    lifecycleState: 'ACTIVE',
    publishStatus: 'PUBLISHED',
  });
  const activeUnpublished = makeClosedAlpha({
    id: 'reg-active-unpub',
    ticker: '$ACTU',
    status: 'LIVE',
    outcome: 'PENDING',
    lifecycleState: 'ACTIVE',
    publishStatus: 'REVIEW',
  });
  const illustrativeStamped = {
    ...makeClosedAlpha({
      id: ILLUSTRATIVE_PIPELINE_EXAMPLES[0].id,
      ticker: '$LITY',
      chain: 'BSC',
      ca: ILLUSTRATIVE_PIPELINE_EXAMPLES[0].contractAddress,
      publishStatus: 'PUBLISHED',
    }),
    isIllustrative: true,
  };
  const validPublished = makeClosedAlpha({
    id: 'reg-valid-pub',
    ticker: '$VPUB',
    chain: 'BSC',
    ca: VALID_EVM_CA,
    publishStatus: 'PUBLISHED',
    sourceSubmissionId: 'sub-valid-32',
  });

  const allCalls = [
    missingPub,
    nullPub,
    emptyPub,
    pendingPub,
    reviewPub,
    unpub,
    draftPub,
    archPub,
    activePublished,
    activeUnpublished,
    illustrativeStamped,
    validPublished,
  ];

  await resetStores(allCalls, []);

  const ledgerData = await getPublicLedgerData({ chain: 'all', sort: 'newest', limit: 20, offset: 0 });
  assert.deepEqual(
    ledgerData.entries.map((e) => e.id),
    ['reg-valid-pub']
  );
  assert.equal(ledgerData.resolvedTotal, 1);
  assert.equal(ledgerData.activeCallsCount, 1, 'Only ACTIVE+PUBLISHED counts as active');
  assert.equal(ledgerData.stats.resolvedCalls, 1);
  assert.equal(ledgerData.stats.profitableCalls, 1);
  assert.equal(ledgerData.stats.losses, 0);
  assert.equal(ledgerData.stats.winRate, 100);

  const apiRes = await ledgerGet(new Request('http://127.0.0.1:3008/api/ledger?chain=all&sort=newest'));
  assert.equal(apiRes.status, 200);
  const apiJson = await apiRes.json();
  assert.deepEqual(
    apiJson.entries.map((e) => e.id),
    ['reg-valid-pub']
  );
  assert.equal(apiJson.resolved_total, 1);
  assert.equal(apiJson.active_calls_count, 1);

  const statsRes = await ledgerStatsGet();
  assert.equal(statsRes.status, 200);
  const statsJson = await statsRes.json();
  assert.equal(statsJson.stats.resolvedCalls, 1);
  assert.equal(statsJson.stats.openCalls, 1);
  assert.equal(statsJson.stats.winRate, 100);

  // Direct computePerformanceStats rejects all non-PUBLISHED closed calls & illustrative items
  const directStats = computePerformanceStats(
    [
      {
        id: 'bad-alpha-row',
        ticker: 'BADROW',
        multiplier: '9.0',
        source_type: 'ALPHA_CALL',
        sourceCallId: 'c-bad',
        publishStatus: 'PENDING',
      },
    ],
    allCalls
  );
  assert.equal(directStats.resolvedCalls, 1);
  assert.equal(directStats.totalRecordedCalls, 1);
  assert.equal(directStats.openCalls, 1);
});

test('Phase 3.2 [4/6]: peak valuation/multiplier never implies resolution and deduplication + chain normalization remain intact', () => {
  const peakOnlyNoPub = {
    id: 'peak-only-no-pub',
    ticker: '$PKO',
    chain: 'SOL',
    ca: VALID_SOL_CA,
    status: 'LIVE',
    outcome: 'PENDING',
    marketCap: '$2.5M',
    marketCapUsd: 2_500_000,
    entryMarketCapUsd: 100_000,
    publishStatus: 'PUBLISHED',
  };
  assert.equal(isEligibleClosedAlphaForLedger(peakOnlyNoPub), false);
  assert.equal(getLedgerRecordStatus({ ...peakOnlyNoPub, multiplier: '25x', exit_price: '$2.5M' }), 'ACTIVE');
  assert.equal(
    getLedgerRecordStatus({ id: 'unconfirmed-peak', ticker: 'PK', multiplier: '10x', exit_price: '$1M', valuation_kind: 'PEAK' }),
    null
  );

  // Duplicate protection + chain normalization + provenance preservation
  const pubCall = makeClosedAlpha({
    id: 'dup-pub-1',
    chain: 'BNB',
    ca: VALID_EVM_CA,
    publishStatus: 'PUBLISHED',
    sourceSubmissionId: 'sub-dup-32',
  });
  const mapped = mapPublishedClosedCallToLedgerEntry(pubCall);
  assert.ok(mapped);
  assert.equal(mapped.chain, 'bsc');
  assert.equal(normalizeLedgerChain('SOL'), 'solana');
  assert.equal(normalizeLedgerChain('Binance'), 'bsc');
  assert.equal(mapped.sourceSubmissionId, 'sub-dup-32');

  const merged = mergeAuthoritativeLedgerEntries(
    [
      { ...mapped, id: 'db-dup-a', sourceCallId: 'dup-pub-1' },
      { ...mapped, id: 'db-dup-b', sourceCallId: 'dup-pub-1' },
    ],
    [pubCall, pubCall]
  );
  assert.equal(merged.length, 1);
});

test('Phase 3.2 [5/6]: Draft creation/saving via API & Admin Call Editor never establishes PUBLISHED status or enters Ledger', async () => {
  await resetStores([], []);

  // 1. Admin Call Editor "Save Draft" submits publishStatus='DRAFT'
  let capturedDraftPayload = null;
  let capturedPublishPayload = null;
  const view = await mountNode(
    React.createElement(AdminWorkspace, {
      items: [],
      campaigns: [],
      onCreateCall: async (payload) => {
        if (payload.publishStatus === 'DRAFT') capturedDraftPayload = payload;
        if (payload.publishStatus === 'PUBLISHED') capturedPublishPayload = payload;
        return true;
      },
      onUpdateCall: async () => true,
      onDeleteCall: async () => true,
      onTogglePin: async () => true,
      onSetOutcome: async () => true,
      onInspect: () => {},
      onToast: () => {},
    })
  );

  try {
    const createBtn = view.container.querySelector('[data-testid="admin-create-call-btn"]');
    await act(async () => {
      createBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    const fill = (selector, val) => {
      const el = view.container.querySelector(selector);
      setter.call(el, val);
      el.dispatchEvent(new dom.Event('input', { bubbles: true }));
      el.dispatchEvent(new dom.Event('change', { bubbles: true }));
    };
    await act(async () => {
      fill('#admin-form-ca', VALID_SOL_CA);
      fill('#admin-form-name', 'Editor Test Token');
      fill('#admin-form-ticker', '$EDT');
    });

    await act(async () => {
      view.container
        .querySelector('[data-testid="admin-save-draft-btn"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(capturedDraftPayload?.publishStatus, 'DRAFT');

    // Reopen studio and click "Publish Immediately"
    await act(async () => {
      view.container
        .querySelector('[data-testid="admin-create-call-btn"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await act(async () => {
      fill('#admin-form-ca', VALID_SOL_CA);
      fill('#admin-form-name', 'Editor Test Token');
      fill('#admin-form-ticker', '$EDT');
    });
    await act(async () => {
      view.container
        .querySelector('[data-testid="admin-publish-now-btn"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(capturedPublishPayload?.publishStatus, 'PUBLISHED');
  } finally {
    await view.cleanup();
  }

  // 2. POST DRAFT via /api/alphas + PATCH CLOSE while still DRAFT -> excluded from Ledger
  const draftBody = JSON.stringify({
    name: 'Draft API Token',
    ticker: 'DRFT32',
    chain: 'SOL',
    ca: VALID_SOL_CA,
    marketCapUsd: 300000,
    entryMarketCapUsd: 100000,
    multipliers: [2, 3],
    stopLoss: '-25%',
    publishStatus: 'DRAFT',
  });
  const postDraftRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', draftBody, 1),
      },
      body: draftBody,
    })
  );
  assert.equal(postDraftRes.status, 200);

  let registry = await loadCallsRegistry();
  const createdDraft = registry.find((c) => c.ticker === '$DRFT32');
  assert.ok(createdDraft);
  assert.equal(createdDraft.publishStatus, 'DRAFT');
  assert.equal(createdDraft.publishedAt, null);

  // Close draft without publishing
  const closeDraftBody = JSON.stringify({
    id: createdDraft.id,
    status: 'CLOSED',
    outcome: 'PROFIT',
    lifecycleState: 'CLOSED_PROFIT',
  });
  const patchCloseRes = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', closeDraftBody, 2),
      },
      body: closeDraftBody,
    })
  );
  assert.equal(patchCloseRes.status, 200);

  let ledgerNow = await getPublicLedgerData();
  assert.equal(ledgerNow.entries.length, 0, 'Closed DRAFT must stay out of Ledger');
  assert.equal(ledgerNow.stats.resolvedCalls, 0);

  // Explicit Admin publication moves the closed call into the public Ledger
  const pubDraftBody = JSON.stringify({
    id: createdDraft.id,
    publishStatus: 'PUBLISHED',
  });
  const patchPubRes = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', pubDraftBody, 3),
      },
      body: pubDraftBody,
    })
  );
  assert.equal(patchPubRes.status, 200);

  ledgerNow = await getPublicLedgerData();
  assert.deepEqual(
    ledgerNow.entries.map((e) => e.id),
    [createdDraft.id]
  );
  assert.equal(ledgerNow.stats.resolvedCalls, 1);
  assert.equal(ledgerNow.stats.winRate, 100);
});

test('Phase 3.2 [6/6]: /api/alphas rejects malformed publishStatus instead of silently defaulting to PUBLISHED', async () => {
  await resetStores([], []);

  for (const [i, badStatus] of ['PENDING', 'REVIEW', '', null].entries()) {
    const badBody = JSON.stringify({
      name: 'Malformed Status Token',
      ticker: `BAD${i}`,
      chain: 'SOL',
      ca: VALID_SOL_CA,
      marketCapUsd: 100000,
      entryMarketCapUsd: 100000,
      multipliers: [2],
      stopLoss: '-25%',
      publishStatus: badStatus,
    });
    const res = await alphasPost(
      new NextRequest('http://127.0.0.1:3008/api/alphas', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...signAdminRequest('POST', '/api/alphas', badBody, 10 + i),
        },
        body: badBody,
      })
    );
    assert.equal(res.status, 400, `Expected 400 for publishStatus=${JSON.stringify(badStatus)}`);
  }

  const registry = await loadCallsRegistry();
  assert.equal(registry.length, 0);
});

test('Phase 3.3 [1/4]: POST with omitted publishStatus defaults to DRAFT, requires explicit Admin PUBLISHED, and stays out of Ledger', async () => {
  await resetStores([], []);

  // 1. Unauthorized POST without admin signature is rejected with 403
  const unauthBody = JSON.stringify({
    name: 'Unauthorized Token',
    ticker: 'UNAUTH33',
    chain: 'SOL',
    ca: VALID_SOL_CA,
    marketCapUsd: 100000,
    entryMarketCapUsd: 100000,
    multipliers: [2],
    stopLoss: '-25%',
    publishStatus: 'PUBLISHED',
  });
  const unauthRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: unauthBody,
    })
  );
  assert.equal(unauthRes.status, 403);

  // 2. Authorized POST with omitted publishStatus defaults to DRAFT (never PUBLISHED)
  const omittedBody = JSON.stringify({
    name: 'Omitted Status Token',
    ticker: 'OMIT33',
    chain: 'SOL',
    ca: VALID_SOL_CA,
    marketCapUsd: 400000,
    entryMarketCapUsd: 100000,
    multipliers: [2, 4],
    stopLoss: '-25%',
  });
  const postOmittedRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', omittedBody, 20),
      },
      body: omittedBody,
    })
  );
  assert.equal(postOmittedRes.status, 200);

  let registry = await loadCallsRegistry();
  const omittedCall = registry.find((c) => c.ticker === '$OMIT33');
  assert.ok(omittedCall);
  assert.equal(omittedCall.publishStatus, 'DRAFT');
  assert.equal(omittedCall.statusLabel, 'DRAFT');
  assert.equal(omittedCall.publishedAt, null);

  // Even if marked CLOSED + PROFIT without publishing, it remains excluded from Ledger & stats
  const closeOmittedBody = JSON.stringify({
    id: omittedCall.id,
    status: 'CLOSED',
    outcome: 'PROFIT',
    lifecycleState: 'CLOSED_PROFIT',
  });
  const closeOmittedRes = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', closeOmittedBody, 21),
      },
      body: closeOmittedBody,
    })
  );
  assert.equal(closeOmittedRes.status, 200);

  let ledgerNow = await getPublicLedgerData();
  assert.equal(ledgerNow.entries.length, 0);
  assert.equal(ledgerNow.resolvedTotal, 0);
  assert.equal(ledgerNow.stats.resolvedCalls, 0);
  assert.equal(ledgerNow.stats.openCalls, 0);

  // 3. Authorized POST with explicit publishStatus: 'PUBLISHED' publishes immediately
  const explicitPubBody = JSON.stringify({
    name: 'Explicit Published Token',
    ticker: 'XPUB33',
    chain: 'BSC',
    ca: VALID_EVM_CA,
    marketCapUsd: 500000,
    entryMarketCapUsd: 100000,
    multipliers: [2, 5],
    stopLoss: '-25%',
    publishStatus: 'PUBLISHED',
  });
  const postPubRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', explicitPubBody, 22),
      },
      body: explicitPubBody,
    })
  );
  assert.equal(postPubRes.status, 200);

  registry = await loadCallsRegistry();
  const publishedCall = registry.find((c) => c.ticker === '$XPUB33');
  assert.ok(publishedCall);
  assert.equal(publishedCall.publishStatus, 'PUBLISHED');
  assert.ok(publishedCall.publishedAt);

  // Open published call counts as active, not resolved; omitted draft stays excluded
  ledgerNow = await getPublicLedgerData();
  assert.equal(ledgerNow.entries.length, 0);
  assert.equal(ledgerNow.activeCallsCount, 1);
});

test('Phase 3.3 [2/4]: POST fails closed (400) for null, empty, malformed, PENDING, or REVIEW status', async () => {
  await resetStores([], []);

  for (const [i, badStatus] of [null, '', '   ', 42, 'MALFORMED', 'PENDING', 'REVIEW'].entries()) {
    const body = JSON.stringify({
      name: 'Invalid Status Token',
      ticker: `INV${i}`,
      chain: 'SOL',
      ca: VALID_SOL_CA,
      marketCapUsd: 100000,
      entryMarketCapUsd: 100000,
      multipliers: [2],
      stopLoss: '-25%',
      publishStatus: badStatus,
    });
    const res = await alphasPost(
      new NextRequest('http://127.0.0.1:3008/api/alphas', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...signAdminRequest('POST', '/api/alphas', body, 30 + i),
        },
        body,
      })
    );
    assert.equal(res.status, 400, `POST must reject publishStatus=${JSON.stringify(badStatus)}`);
  }

  assert.equal((await loadCallsRegistry()).length, 0);
});

test('Phase 3.3 [3/4]: PATCH preserves status when omitted, keeps DRAFT unpublished, and publishes only on authorized PUBLISHED', async () => {
  await resetStores([], []);

  // Create one DRAFT (via omitted publishStatus) and one ARCHIVED record
  const createDraftBody = JSON.stringify({
    name: 'Patch Draft',
    ticker: 'PDRFT',
    chain: 'SOL',
    ca: VALID_SOL_CA,
    marketCapUsd: 300000,
    entryMarketCapUsd: 100000,
    multipliers: [2, 3],
    stopLoss: '-25%',
  });
  await alphasPost(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', createDraftBody, 40),
      },
      body: createDraftBody,
    })
  );

  const createArchBody = JSON.stringify({
    name: 'Patch Archived',
    ticker: 'PARCH',
    chain: 'BSC',
    ca: VALID_EVM_CA,
    marketCapUsd: 200000,
    entryMarketCapUsd: 100000,
    multipliers: [2],
    stopLoss: '-25%',
    publishStatus: 'ARCHIVED',
  });
  await alphasPost(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', createArchBody, 41),
      },
      body: createArchBody,
    })
  );

  let registry = await loadCallsRegistry();
  const draftRec = registry.find((c) => c.ticker === '$PDRFT');
  const archRec = registry.find((c) => c.ticker === '$PARCH');
  assert.equal(draftRec.publishStatus, 'DRAFT');
  assert.equal(archRec.publishStatus, 'ARCHIVED');

  // PATCH with omitted publishStatus preserves DRAFT and ARCHIVED
  const patchDraftOmit = JSON.stringify({
    id: draftRec.id,
    summary: 'Updated draft summary',
    status: 'CLOSED',
    outcome: 'PROFIT',
    lifecycleState: 'CLOSED_PROFIT',
  });
  const res1 = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', patchDraftOmit, 42),
      },
      body: patchDraftOmit,
    })
  );
  assert.equal(res1.status, 200);

  const patchArchOmit = JSON.stringify({
    id: archRec.id,
    summary: 'Updated archived summary',
  });
  const res2 = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', patchArchOmit, 43),
      },
      body: patchArchOmit,
    })
  );
  assert.equal(res2.status, 200);

  registry = await loadCallsRegistry();
  assert.equal(registry.find((c) => c.id === draftRec.id).publishStatus, 'DRAFT');
  assert.equal(registry.find((c) => c.id === draftRec.id).publishedAt, null);
  assert.equal(registry.find((c) => c.id === archRec.id).publishStatus, 'ARCHIVED');
  assert.equal((await getPublicLedgerData()).entries.length, 0);

  // PATCH with explicit DRAFT keeps it unpublished
  const patchExplicitDraft = JSON.stringify({
    id: draftRec.id,
    publishStatus: 'DRAFT',
    summary: 'Still a draft',
  });
  const res3 = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', patchExplicitDraft, 44),
      },
      body: patchExplicitDraft,
    })
  );
  assert.equal(res3.status, 200);
  registry = await loadCallsRegistry();
  assert.equal(registry.find((c) => c.id === draftRec.id).publishStatus, 'DRAFT');
  assert.equal((await getPublicLedgerData()).entries.length, 0);

  // Unauthorized PATCH with explicit PUBLISHED fails closed (403)
  const unauthPatch = JSON.stringify({
    id: draftRec.id,
    publishStatus: 'PUBLISHED',
  });
  const resUnauth = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: unauthPatch,
    })
  );
  assert.equal(resUnauth.status, 403);
  registry = await loadCallsRegistry();
  assert.equal(registry.find((c) => c.id === draftRec.id).publishStatus, 'DRAFT');

  // Authorized Admin PATCH with explicit PUBLISHED transitions DRAFT -> PUBLISHED and enters Ledger
  const resPub = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', unauthPatch, 45),
      },
      body: unauthPatch,
    })
  );
  assert.equal(resPub.status, 200);

  registry = await loadCallsRegistry();
  const nowPub = registry.find((c) => c.id === draftRec.id);
  assert.equal(nowPub.publishStatus, 'PUBLISHED');
  assert.ok(nowPub.publishedAt);

  // PATCH with omitted publishStatus preserves PUBLISHED
  const patchPubOmit = JSON.stringify({
    id: draftRec.id,
    summary: 'Edited published summary',
  });
  const resPubOmit = await alphasPatch(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', '/api/alphas', patchPubOmit, 46),
      },
      body: patchPubOmit,
    })
  );
  assert.equal(resPubOmit.status, 200);
  registry = await loadCallsRegistry();
  assert.equal(registry.find((c) => c.id === draftRec.id).publishStatus, 'PUBLISHED');

  const ledgerNow = await getPublicLedgerData();
  assert.deepEqual(
    ledgerNow.entries.map((e) => e.id),
    [draftRec.id]
  );
  assert.equal(ledgerNow.stats.resolvedCalls, 1);
  assert.equal(ledgerNow.stats.winRate, 100);
});

test('Phase 3.3 [4/4]: Admin Call Editor Save & Publish workflow explicitly submits PUBLISHED on edit', async () => {
  const draftItem = {
    id: 'edit-draft-33',
    name: 'Edit Draft Token',
    ticker: '$ED33',
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'DRAFT',
    category: 'NEW',
    allocationLabel: 'Allocation',
    allocation: '15.0 SOL',
    risk: 3,
    riskRewardRatio: 'Risk Lvl 3/5',
    stopLoss: '-25% SL',
    takeProfits: [{ label: '2x', multiple: 2, hit: false }],
    pinned: false,
    pinnedAt: null,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    minTier: 'LAB_MEMBER',
    minTierLabel: 'Lab Member',
    minBalanceRequired: 1,
    locked: false,
    endsAt: null,
    ca: VALID_SOL_CA,
    links: [],
    summary: 'Draft summary',
    marketCap: '$100K',
    marketCapUsd: 100000,
    volume24h: '—',
    netInflow24h: '—',
    change24hPct: null,
    age: '10m',
    ageMinutes: 10,
    caller: '@TrenchLabsAdmin',
    callerWinRate: '—',
    deployedVia: 'https://trenchlabshq.xyz',
    callType: 'ALPHA',
    isMaxAlpha: false,
    destinations: ['ALPHA'],
    publishStatus: 'DRAFT',
    sparkline: [],
    art: {
      bgFrom: '#161C24',
      bgTo: '#0A0E13',
      accent: '#34D399',
      secondary: '#6EE7B7',
      motif: 'pill',
      badgeText: 'SOL',
    },
  };

  let capturedUpdate = null;
  const view = await mountNode(
    React.createElement(AdminWorkspace, {
      items: [draftItem],
      campaigns: [],
      onCreateCall: async () => true,
      onUpdateCall: async (id, updates) => {
        capturedUpdate = { id, updates };
        return true;
      },
      onDeleteCall: async () => true,
      onTogglePin: async () => true,
      onSetOutcome: async () => true,
      onInspect: () => {},
      onToast: () => {},
    })
  );

  try {
    await act(async () => {
      view.container
        .querySelector('[data-testid="admin-status-tab-draft"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await act(async () => {
      view.container
        .querySelector('button[aria-label="Edit $ED33"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    const pubBtn = view.container.querySelector('[data-testid="admin-publish-now-btn"]');
    assert.ok(pubBtn);
    assert.ok(pubBtn.textContent.includes('Save & Publish'));
    await act(async () => {
      pubBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(capturedUpdate?.id, 'edit-draft-33');
    assert.equal(capturedUpdate?.updates?.publishStatus, 'PUBLISHED');
  } finally {
    await view.cleanup();
  }
});

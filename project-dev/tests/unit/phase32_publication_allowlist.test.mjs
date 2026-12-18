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

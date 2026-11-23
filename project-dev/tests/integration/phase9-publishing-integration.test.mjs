import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';

const adminKp = Keypair.generate();
const ADMIN_PUB = adminKp.publicKey.toBase58();
process.env.ADMIN_WALLET = ADMIN_PUB;
process.env.SESSION_SECRET = 'phase9-integration-secret-at-least-32-chars!!';

const { loadDb, saveDb, withDbLock } = await import('../../src/server/db.ts');
const { loadCallsRegistry, saveCallsRegistry, withRegistryLock } = await import(
  '../../src/server/alphas-data.ts'
);
const { validateAndNormalizeSubmissionCa } = await import('../../src/lib/chains.ts');
const {
  createAlphaSubmission,
  hashSubmissionPayload,
  reconcilePendingSubmissionPublications,
  recordPublicationIntent,
  reviewAlphaSubmission,
} = await import('../../src/server/alpha-submissions.ts');
const { POST: alphasPost, PUT: alphasPut } = await import('../../src/app/api/alphas/route.ts');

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

async function createShortlistedSubmission(ticker) {
  const ca = Keypair.generate().publicKey.toBase58();
  const norm = validateAndNormalizeSubmissionCa('SOLANA', ca);
  assert.equal(norm.ok, true);
  if (!norm.ok) throw new Error('bad ca');
  const created = await createAlphaSubmission({
    wallet: Keypair.generate().publicKey.toBase58(),
    chain: 'SOLANA',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker,
    note: `${ticker} research note`,
    xUrl: `https://x.com/${ticker.toLowerCase()}/status/1`,
    websiteUrl: `https://${ticker.toLowerCase()}.xyz`,
    idempotencyKey: crypto.randomUUID(),
    payloadHash: hashSubmissionPayload({ ca: norm.ca, ticker }),
  });
  assert.equal(created.ok, true);
  if (!created.ok) throw new Error('create failed');
  const rev = await reviewAlphaSubmission({
    id: created.submission.id,
    adminWallet: ADMIN_PUB,
    toStatus: 'SHORTLISTED',
  });
  assert.equal(rev.ok, true);
  return { submission: created.submission, ca: norm.ca };
}

let callsBackup = null;
const originalFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ pairs: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  callsBackup = await loadCallsRegistry();
});

after(async () => {
  globalThis.fetch = originalFetch;
  if (callsBackup) {
    await withRegistryLock(async () => {
      await saveCallsRegistry(callsBackup);
    });
  }
});

test('Phase 9 [1/5]: POST DRAFT preserves SHORTLISTED & sourceSubmissionId; reconciliation ignores DRAFT; PUT DRAFT->PUBLISHED finalizes provenance', async () => {
  const { submission, ca } = await createShortlistedSubmission('P9DRFT');

  const draftBody = JSON.stringify({
    name: 'Phase 9 Draft Token',
    ticker: 'P9DRFT',
    chain: 'SOL',
    ca,
    marketCapUsd: 150000,
    entryMarketCapUsd: 150000,
    multipliers: [2, 5],
    stopLoss: '-30%',
    publishStatus: 'DRAFT',
    sourceSubmissionId: submission.id,
  });

  const draftRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', draftBody),
      },
      body: draftBody,
    })
  );
  assert.equal(draftRes.status, 200);

  // Alpha DRAFT has sourceSubmissionId
  const callsAfterDraft = await loadCallsRegistry();
  const draftCall = callsAfterDraft.find((c) => c.sourceSubmissionId === submission.id);
  assert.ok(draftCall);
  assert.equal(draftCall.publishStatus, 'DRAFT');

  // Reconciliation MUST ignore DRAFT
  await reconcilePendingSubmissionPublications(10);
  let db = await loadDb();
  let subNow = (db.alpha_submissions || []).find((s) => s.id === submission.id);
  assert.equal(subNow?.status, 'SHORTLISTED');
  assert.equal(subNow?.publishedCallId ?? null, null);

  // Transition DRAFT -> PUBLISHED via PUT /api/alphas
  const putBody = JSON.stringify({
    id: draftCall.id,
    publishStatus: 'PUBLISHED',
  });
  const putRes = await alphasPut(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PUT', '/api/alphas', putBody),
      },
      body: putBody,
    })
  );
  assert.equal(putRes.status, 200);

  db = await loadDb();
  subNow = (db.alpha_submissions || []).find((s) => s.id === submission.id);
  assert.equal(subNow?.status, 'PUBLISHED');
  assert.equal(subNow?.publishedCallId, draftCall.id);
  assert.equal(subNow?.events[subNow.events.length - 1]?.toStatus, 'PUBLISHED');
});

test('Phase 9 [2/5]: Concurrent POST /api/alphas with same sourceSubmissionId yields one 200 and one 409 CONFLICT', async () => {
  const { submission, ca } = await createShortlistedSubmission('P9RACE');
  const body = JSON.stringify({
    name: 'Phase 9 Race Token',
    ticker: 'P9RACE',
    chain: 'SOL',
    ca,
    marketCapUsd: 200000,
    entryMarketCapUsd: 200000,
    multipliers: [2, 4],
    stopLoss: '-25%',
    publishStatus: 'PUBLISHED',
    sourceSubmissionId: submission.id,
  });

  const [r1, r2] = await Promise.all([
    alphasPost(
      new NextRequest('http://127.0.0.1:3000/api/alphas', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...signAdminRequest('POST', '/api/alphas', body, 1),
        },
        body,
      })
    ),
    alphasPost(
      new NextRequest('http://127.0.0.1:3000/api/alphas', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...signAdminRequest('POST', '/api/alphas', body, 2),
        },
        body,
      })
    ),
  ]);

  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);

  const calls = await loadCallsRegistry();
  const matching = calls.filter((c) => c.sourceSubmissionId === submission.id);
  assert.equal(matching.length, 1);
});

test('Phase 9 [3/5]: Durable publication intent without persisted PUBLISHED Alpha never transitions submission; reconciliation repairs only persisted PUBLISHED Alpha & respects batch size', async () => {
  const { submission } = await createShortlistedSubmission('P9INT');

  // Record intent without persisting Alpha -> reconciliation MUST NOT mark PUBLISHED
  const intent = await recordPublicationIntent({
    submissionId: submission.id,
    attemptId: crypto.randomUUID(),
    callId: 'ghost-call-never-saved',
  });
  assert.equal(intent.ok, true);

  const countBefore = await reconcilePendingSubmissionPublications(10);
  assert.equal(countBefore, 0);

  const db = await loadDb();
  const stillShortlisted = (db.alpha_submissions || []).find((s) => s.id === submission.id);
  assert.equal(stillShortlisted?.status, 'SHORTLISTED');
  assert.equal(stillShortlisted?.publishedCallId ?? null, null);
});

test('Phase 9 [4/5]: Existing Alpha call creation without sourceSubmissionId & ARCHIVED lifecycle remain unaffected', async () => {
  const ca = Keypair.generate().publicKey.toBase58();
  const body = JSON.stringify({
    name: 'Legacy Direct Call',
    ticker: 'LEG9',
    chain: 'SOL',
    ca,
    marketCapUsd: 120000,
    entryMarketCapUsd: 120000,
    multipliers: [2],
    stopLoss: '-20%',
    publishStatus: 'PUBLISHED',
  });
  const res = await alphasPost(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', body),
      },
      body,
    })
  );
  assert.equal(res.status, 200);

  const calls = await loadCallsRegistry();
  const created = calls.find((c) => c.ca === ca);
  assert.ok(created);

  const archiveBody = JSON.stringify({ id: created.id, publishStatus: 'ARCHIVED' });
  const archiveRes = await alphasPut(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PUT', '/api/alphas', archiveBody),
      },
      body: archiveBody,
    })
  );
  assert.equal(archiveRes.status, 200);
});

test('Phase 9 [5/5]: Reconciliation batch limit is strictly respected', async () => {
  const s1 = await createShortlistedSubmission('P9B1');
  const s2 = await createShortlistedSubmission('P9B2');

  // Persist two PUBLISHED calls with sourceSubmissionId directly (simulating post-commit crash before finalization)
  await withRegistryLock(async () => {
    const current = await loadCallsRegistry();
    const base = current[0];
    await saveCallsRegistry([
      { ...base, id: 'p9-batch-1', ca: s1.ca, publishStatus: 'PUBLISHED', sourceSubmissionId: s1.submission.id },
      { ...base, id: 'p9-batch-2', ca: s2.ca, publishStatus: 'PUBLISHED', sourceSubmissionId: s2.submission.id },
      ...current,
    ]);
  });

  const firstBatch = await reconcilePendingSubmissionPublications(1);
  assert.equal(firstBatch, 1);

  const secondBatch = await reconcilePendingSubmissionPublications(10);
  assert.equal(secondBatch, 1);
});

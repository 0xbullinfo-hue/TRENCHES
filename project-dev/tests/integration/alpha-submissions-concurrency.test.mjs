import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Keypair } from '@solana/web3.js';

const { ADMIN_WALLET } = await import('../../src/lib/config.ts');
const { validateAndNormalizeSubmissionCa } = await import('../../src/lib/chains.ts');
const { loadDb, saveDb, withDbLock } = await import('../../src/server/db.ts');
const {
  createAlphaSubmission,
  finalizeSubmissionPublication,
  hashSubmissionPayload,
  reconcilePendingSubmissionPublications,
  recordSubmissionReconcileMarker,
  reviewAlphaSubmission,
  verifySourceSubmissionForPublish,
} = await import('../../src/server/alpha-submissions.ts');

test('Phase 6 Concurrency [1/3]: 20 concurrent duplicate submissions yield exactly 1 created and 19 conflicts', async () => {
  await withDbLock(async () => {
    const db = await loadDb();
    db.alpha_submissions = [];
    db.alpha_submission_dedup_index = {};
    db.alpha_submission_idempotency = [];
    db.alpha_submission_reconcile_markers = {};
    await saveDb(db);
  });

  const solCa = Keypair.generate().publicKey.toBase58();
  const norm = validateAndNormalizeSubmissionCa('SOLANA', solCa);
  assert.equal(norm.ok, true);
  if (!norm.ok) return;

  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      createAlphaSubmission({
        wallet: Keypair.generate().publicKey.toBase58(),
        chain: 'SOLANA',
        ca: norm.ca,
        normalizedCa: norm.normalizedCa,
        dedupKey: norm.dedupKey,
        ticker: 'RACE',
        xUrl: `https://x.com/race/status/${i}`,
        websiteUrl: 'https://race.xyz',
        idempotencyKey: crypto.randomUUID(),
        payloadHash: hashSubmissionPayload({ ca: norm.ca, i }),
      })
    )
  );

  const created = results.filter((r) => r.ok && r.statusCode === 201);
  const rejected = results.filter((r) => !r.ok && r.statusCode === 409);
  assert.equal(created.length, 1);
  assert.equal(rejected.length, 19);
});

test('Phase 6 Concurrency [2/3]: 1-to-1 publication provenance prevents double publication & enforces SHORTLISTED', async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const solCa = Keypair.generate().publicKey.toBase58();
  const norm = validateAndNormalizeSubmissionCa('SOLANA', solCa);
  assert.equal(norm.ok, true);
  if (!norm.ok) return;

  const created = await createAlphaSubmission({
    wallet,
    chain: 'SOLANA',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'PROV',
    xUrl: 'https://x.com/prov/status/1',
    websiteUrl: 'https://prov.xyz',
    idempotencyKey: crypto.randomUUID(),
    payloadHash: hashSubmissionPayload({ ca: norm.ca }),
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Not yet SHORTLISTED -> ineligible
  const notShortlisted = await verifySourceSubmissionForPublish(created.submission.id);
  assert.equal(notShortlisted.ok, false);

  await reviewAlphaSubmission({
    id: created.submission.id,
    adminWallet: ADMIN_WALLET,
    toStatus: 'SHORTLISTED',
  });

  const eligible = await verifySourceSubmissionForPublish(created.submission.id);
  assert.equal(eligible.ok, true);

  await finalizeSubmissionPublication({
    submissionId: created.submission.id,
    callId: 'alpha-call-999',
    adminWallet: ADMIN_WALLET,
  });

  // Second publish attempt fails closed (409)
  const doublePub = await verifySourceSubmissionForPublish(created.submission.id);
  assert.equal(doublePub.ok, false);
  if (!doublePub.ok) assert.equal(doublePub.statusCode, 409);
});

test('Phase 6 Concurrency [3/3]: Partial-failure reconciliation repairs SHORTLISTED -> PUBLISHED with SYSTEM event', async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const solCa = Keypair.generate().publicKey.toBase58();
  const norm = validateAndNormalizeSubmissionCa('SOLANA', solCa);
  assert.equal(norm.ok, true);
  if (!norm.ok) return;

  const created = await createAlphaSubmission({
    wallet,
    chain: 'SOLANA',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'RECON',
    xUrl: 'https://x.com/recon/status/1',
    websiteUrl: 'https://recon.xyz',
    idempotencyKey: crypto.randomUUID(),
    payloadHash: hashSubmissionPayload({ ca: norm.ca }),
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  await reviewAlphaSubmission({
    id: created.submission.id,
    adminWallet: ADMIN_WALLET,
    toStatus: 'SHORTLISTED',
  });

  // Simulate partial failure where PUBLISHED Alpha call + marker were persisted before finalizeSubmissionPublication
  const { loadCallsRegistry, saveCallsRegistry, withRegistryLock } = await import(
    '../../src/server/alphas-data.ts'
  );
  const callsBackup = await loadCallsRegistry();
  try {
    await withRegistryLock(async () => {
      const current = await loadCallsRegistry();
      const base = current[0];
      await saveCallsRegistry([
        {
          ...base,
          id: 'alpha-call-reconciled-1',
          ca: norm.ca,
          publishStatus: 'PUBLISHED',
          sourceSubmissionId: created.submission.id,
        },
        ...current,
      ]);
    });
    await recordSubmissionReconcileMarker(created.submission.id, 'alpha-call-reconciled-1');
    const count = await reconcilePendingSubmissionPublications(10);
    assert.equal(count, 1);

    const db = await loadDb();
    const repaired = (db.alpha_submissions ?? []).find((s) => s.id === created.submission.id);
    assert.equal(repaired?.status, 'PUBLISHED');
    assert.equal(repaired?.publishedCallId, 'alpha-call-reconciled-1');
    assert.equal(repaired?.events[repaired.events.length - 1]?.actor, 'SYSTEM');
  } finally {
    await withRegistryLock(async () => {
      await saveCallsRegistry(callsBackup);
    });
  }
});

test('Phase 6 Concurrency [4/4]: 10 concurrent identical idempotency requests return the exact same stored submission', async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const solCa = Keypair.generate().publicKey.toBase58();
  const norm = validateAndNormalizeSubmissionCa('SOLANA', solCa);
  assert.equal(norm.ok, true);
  if (!norm.ok) return;

  const idemKey = crypto.randomUUID();
  const payloadHash = hashSubmissionPayload({ ca: norm.ca, ticker: 'IDEM10' });
  const results = await Promise.all(
    Array.from({ length: 10 }, () =>
      createAlphaSubmission({
        wallet,
        chain: 'SOLANA',
        ca: norm.ca,
        normalizedCa: norm.normalizedCa,
        dedupKey: norm.dedupKey,
        ticker: 'IDEM10',
        xUrl: 'https://x.com/idem10/status/1',
        websiteUrl: 'https://idem10.xyz',
        idempotencyKey: idemKey,
        payloadHash,
      })
    )
  );

  assert.equal(results.every((r) => r.ok), true);
  const ids = new Set(results.map((r) => (r.ok ? r.submission.id : null)));
  assert.equal(ids.size, 1);
  const createdCount = results.filter((r) => r.ok && r.statusCode === 201).length;
  const replayedCount = results.filter((r) => r.ok && r.statusCode === 200 && r.replayed).length;
  assert.equal(createdCount, 1);
  assert.equal(replayedCount, 9);
});

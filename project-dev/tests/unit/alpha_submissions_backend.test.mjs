import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';

const {
  normalizeSubmissionChain,
  toInternalAlphaChain,
  validateAndNormalizeSubmissionCa,
} = await import('../../src/lib/chains.ts');

const {
  isAdminTransitionPermitted,
  isUuidV4,
  normalizeSubmissionTicker,
  toAdminSubmissionDto,
  toContributorSubmissionDto,
  validateHttpsWebsiteUrl,
  validateSubmissionNote,
  validateXUrl,
} = await import('../../src/lib/alpha-submissions.ts');

const { signSession } = await import('../../src/server/auth.ts');
const { ADMIN_WALLET } = await import('../../src/lib/config.ts');
const { loadDb, saveDb, withDbLock } = await import('../../src/server/db.ts');
const {
  createAlphaSubmission,
  hashSubmissionPayload,
  listAdminSubmissions,
  listContributorSubmissions,
  respondToMoreInfoSubmission,
  reviewAlphaSubmission,
} = await import('../../src/server/alpha-submissions.ts');

const { GET: submitGet, POST: submitPost } = await import(
  '../../src/app/api/alpha-submissions/route.ts'
);
const { GET: lookupGet } = await import(
  '../../src/app/api/alpha-submissions/lookup/route.ts'
);

test('Phase 6 [1/6]: Canonical chain & contract address normalization (Solana case-sensitive, EVM lowercase)', () => {
  assert.equal(normalizeSubmissionChain('SOLANA'), 'SOLANA');
  assert.equal(normalizeSubmissionChain('sol'), 'SOLANA');
  assert.equal(normalizeSubmissionChain('eth'), 'ETHEREUM');
  assert.equal(normalizeSubmissionChain('BASE'), 'BASE');
  assert.equal(normalizeSubmissionChain('bsc'), 'BSC');
  assert.equal(normalizeSubmissionChain('UNKNOWN'), null);

  assert.equal(toInternalAlphaChain('SOLANA'), 'SOL');
  assert.equal(toInternalAlphaChain('ETHEREUM'), 'ETH');

  const solCa = 'So11111111111111111111111111111111111111112';
  const solRes = validateAndNormalizeSubmissionCa('SOLANA', solCa);
  assert.equal(solRes.ok, true);
  if (solRes.ok) {
    assert.equal(solRes.normalizedCa, solCa, 'Solana Base58 must never be lowercased');
    assert.equal(solRes.dedupKey, `SOLANA:${solCa}`);
  }

  const evmCa = '0xAbCdEf1234567890AbCdEf1234567890AbCdEf12';
  const ethRes = validateAndNormalizeSubmissionCa('ETHEREUM', evmCa);
  assert.equal(ethRes.ok, true);
  if (ethRes.ok) {
    assert.equal(ethRes.normalizedCa, evmCa.toLowerCase());
    assert.equal(ethRes.dedupKey, `ETHEREUM:${evmCa.toLowerCase()}`);
  }

  assert.equal(validateAndNormalizeSubmissionCa('ETHEREUM', solCa).ok, false);
  assert.equal(validateAndNormalizeSubmissionCa('SOLANA', evmCa).ok, false);
});

test('Phase 6 [2/6]: Ticker, note, and strict HTTPS/X URL validation rejects unsafe schemes & private hosts', () => {
  assert.equal(normalizeSubmissionTicker('$nova'), 'NOVA');
  assert.equal(normalizeSubmissionTicker(''), null);
  assert.equal(normalizeSubmissionTicker('TOOLONGTICKERNAME123'), null);

  assert.equal(validateSubmissionNote('Clean catalyst').ok, true);
  assert.equal(validateSubmissionNote('x'.repeat(281)).ok, false);

  assert.equal(validateHttpsWebsiteUrl('https://novaprotocol.xyz').ok, true);
  assert.equal(validateHttpsWebsiteUrl('http://novaprotocol.xyz').ok, false);
  assert.equal(validateHttpsWebsiteUrl('javascript:alert(1)').ok, false);
  assert.equal(validateHttpsWebsiteUrl('data:text/html,<script>').ok, false);
  assert.equal(validateHttpsWebsiteUrl('https://localhost:3000').ok, false);
  assert.equal(validateHttpsWebsiteUrl('https://127.0.0.1/test').ok, false);
  assert.equal(validateHttpsWebsiteUrl('https://192.168.1.1/test').ok, false);

  assert.equal(validateXUrl('https://x.com/trenchlabs/status/123').ok, true);
  assert.equal(validateXUrl('https://twitter.com/trenchlabs').ok, true);
  assert.equal(validateXUrl('https://evil.com/trenchlabs').ok, false);
  assert.equal(validateXUrl('https://x.com/').ok, false);
});

test('Phase 6 [3/6]: Unauthenticated and Free/Member/Admin-non-PRO requests are rejected fail-closed (401/403)', async () => {
  // Guest -> 401
  const guestReq = new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', { method: 'GET' });
  const guestRes = await submitGet(guestReq);
  assert.equal(guestRes.status, 401);

  // Lookup guest -> 401
  const guestLookup = new NextRequest(
    'http://127.0.0.1:3000/api/alpha-submissions/lookup?chain=SOLANA&ca=So11111111111111111111111111111111111111112'
  );
  assert.equal((await lookupGet(guestLookup)).status, 401);

  // Signed-in Admin wallet without PRO stake/balance -> 403 (D1)
  process.env.SESSION_SECRET = 'phase6-test-secret-key-at-least-32-chars!!';
  const adminToken = signSession(ADMIN_WALLET);
  const adminReq = new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
    method: 'POST',
    headers: {
      cookie: `trenchlabs_session=${adminToken}`,
      'idempotency-key': crypto.randomUUID(),
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      chain: 'SOLANA',
      ca: 'So11111111111111111111111111111111111111112',
      ticker: 'NOVA',
      xUrl: 'https://x.com/trenchlabs/status/1',
      websiteUrl: 'https://novaprotocol.xyz',
    }),
  });
  const adminPostRes = await submitPost(adminReq);
  assert.equal(adminPostRes.status === 403 || adminPostRes.status === 401, true);
});

test('Phase 6 [4/6]: Idempotency 24h replay, payload conflict 409, active duplicate, and 30-day rejection cooldown', async () => {
  const walletA = Keypair.generate().publicKey.toBase58();
  const walletB = Keypair.generate().publicKey.toBase58();
  const evmCa = '0x1111111111111111111111111111111111111111';
  const norm = validateAndNormalizeSubmissionCa('BASE', evmCa);
  assert.equal(norm.ok, true);
  if (!norm.ok) return;

  const idemKey = crypto.randomUUID();
  assert.equal(isUuidV4(idemKey), true);
  const payload = {
    chain: 'BASE',
    normalizedCa: norm.normalizedCa,
    ticker: 'BASEX',
    note: 'Initial thesis',
    xUrl: 'https://x.com/basex/status/1',
    websiteUrl: 'https://basex.xyz',
  };
  const payloadHash = hashSubmissionPayload(payload);

  // Reset submissions for isolated unit run
  await withDbLock(async () => {
    const db = await loadDb();
    db.alpha_submissions = [];
    db.alpha_submission_dedup_index = {};
    db.alpha_submission_idempotency = [];
    await saveDb(db);
  });

  const first = await createAlphaSubmission({
    wallet: walletA,
    chain: 'BASE',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'BASEX',
    note: 'Initial thesis',
    xUrl: 'https://x.com/basex/status/1',
    websiteUrl: 'https://basex.xyz',
    idempotencyKey: idemKey,
    payloadHash,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.statusCode, 201);
  assert.match(first.submission.submissionCode, /^TRN-[A-Z0-9]{6}$/);

  // Exact replay returns 200 with stored submission
  const replay = await createAlphaSubmission({
    wallet: walletA,
    chain: 'BASE',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'BASEX',
    note: 'Initial thesis',
    xUrl: 'https://x.com/basex/status/1',
    websiteUrl: 'https://basex.xyz',
    idempotencyKey: idemKey,
    payloadHash,
  });
  assert.equal(replay.ok, true);
  if (replay.ok) {
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.replayed, true);
    assert.equal(replay.submission.id, first.submission.id);
  }

  // Same key + different payload -> 409 IDEMPOTENCY_CONFLICT
  const conflict = await createAlphaSubmission({
    wallet: walletA,
    chain: 'BASE',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'BASEX2',
    xUrl: 'https://x.com/basex/status/1',
    websiteUrl: 'https://basex.xyz',
    idempotencyKey: idemKey,
    payloadHash: hashSubmissionPayload({ ...payload, ticker: 'BASEX2' }),
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) assert.equal(conflict.error, 'IDEMPOTENCY_CONFLICT');

  // Different wallet submitting same EVM CA (different case) -> 409 DUPLICATE_SUBMISSION
  const dup = await createAlphaSubmission({
    wallet: walletB,
    chain: 'BASE',
    ca: evmCa.toUpperCase().replace('0X', '0x'),
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'BASEX',
    xUrl: 'https://x.com/basex/status/2',
    websiteUrl: 'https://basex.xyz',
    idempotencyKey: crypto.randomUUID(),
    payloadHash,
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.error, 'DUPLICATE_SUBMISSION');

  // Reject submission with reason -> enforces 30-day cooldown for walletA
  const rej = await reviewAlphaSubmission({
    id: first.submission.id,
    adminWallet: ADMIN_WALLET,
    toStatus: 'REJECTED',
    rejectionReason: 'Insufficient liquidity depth',
    internalNotes: 'Private admin note',
  });
  assert.equal(rej.ok, true);
  if (rej.ok) {
    assert.equal(rej.submission.status, 'REJECTED');
    assert.ok(rej.submission.cooldownUntil);
    assert.equal(rej.submission.internalNotes, 'Private admin note');
  }

  const duringCooldown = await createAlphaSubmission({
    wallet: walletA,
    chain: 'BASE',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'BASEX',
    xUrl: 'https://x.com/basex/status/3',
    websiteUrl: 'https://basex.xyz',
    idempotencyKey: crypto.randomUUID(),
    payloadHash,
  });
  assert.equal(duringCooldown.ok, false);
  if (!duringCooldown.ok) {
    assert.equal(duringCooldown.statusCode, 429);
    assert.equal(duringCooldown.error, 'COOLDOWN_ACTIVE');
  }
});

test('Phase 6 [5/6]: MORE_INFO_REQUIRED contributor response, owner-only access, internalNotes isolation & transition guard', async () => {
  const walletA = Keypair.generate().publicKey.toBase58();
  const walletB = Keypair.generate().publicKey.toBase58();
  const solCa = Keypair.generate().publicKey.toBase58();
  const norm = validateAndNormalizeSubmissionCa('SOLANA', solCa);
  assert.equal(norm.ok, true);
  if (!norm.ok) return;

  const created = await createAlphaSubmission({
    wallet: walletA,
    chain: 'SOLANA',
    ca: norm.ca,
    normalizedCa: norm.normalizedCa,
    dedupKey: norm.dedupKey,
    ticker: 'SOLX',
    xUrl: 'https://x.com/solx/status/1',
    websiteUrl: 'https://solx.xyz',
    idempotencyKey: crypto.randomUUID(),
    payloadHash: hashSubmissionPayload({ ca: solCa }),
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  // Direct transition to PUBLISHED is forbidden
  assert.equal(isAdminTransitionPermitted('SUBMITTED', 'PUBLISHED'), false);
  const directPub = await reviewAlphaSubmission({
    id: created.submission.id,
    adminWallet: ADMIN_WALLET,
    toStatus: 'PUBLISHED',
  });
  assert.equal(directPub.ok, false);

  // MORE_INFO_REQUIRED requires message
  const missingMsg = await reviewAlphaSubmission({
    id: created.submission.id,
    adminWallet: ADMIN_WALLET,
    toStatus: 'MORE_INFO_REQUIRED',
  });
  assert.equal(missingMsg.ok, false);

  const moreInfo = await reviewAlphaSubmission({
    id: created.submission.id,
    adminWallet: ADMIN_WALLET,
    toStatus: 'MORE_INFO_REQUIRED',
    moreInfoMessage: 'Provide LP lock link',
    internalNotes: 'Top secret desk note',
  });
  assert.equal(moreInfo.ok, true);

  // Other wallet cannot respond (403)
  const wrongOwner = await respondToMoreInfoSubmission({
    id: created.submission.id,
    wallet: walletB,
    note: 'Spoofed reply',
  });
  assert.equal(wrongOwner.ok, false);
  if (!wrongOwner.ok) assert.equal(wrongOwner.statusCode, 403);

  // Original submitter responds -> UNDER_REVIEW + SUBMITTER event
  const replied = await respondToMoreInfoSubmission({
    id: created.submission.id,
    wallet: walletA,
    note: 'LP locked for 12 months',
  });
  assert.equal(replied.ok, true);
  if (replied.ok) {
    assert.equal(replied.submission.status, 'UNDER_REVIEW');
    assert.equal(replied.submission.events.length, 3);
    assert.equal(replied.submission.events[2].actor, 'SUBMITTER');
    assert.equal('internalNotes' in replied.submission, false);
  }

  // Contributor list excludes internalNotes and other wallets
  const listA = await listContributorSubmissions(walletA);
  assert.equal(listA.some((s) => s.id === created.submission.id), true);
  assert.equal(JSON.stringify(listA).includes('Top secret desk note'), false);
  const listB = await listContributorSubmissions(walletB);
  assert.equal(listB.some((s) => s.id === created.submission.id), false);

  // Admin queue retains internalNotes
  const adminQueue = await listAdminSubmissions({ status: 'UNDER_REVIEW', page: 1, pageSize: 20 });
  const adminItem = adminQueue.items.find((s) => s.id === created.submission.id);
  assert.equal(adminItem?.internalNotes, 'Top secret desk note');
});

test('Phase 6 [6/6]: DTO projections strip internalNotes & reviewedBy from contributor DTO', () => {
  const sample = {
    id: 'sub-1',
    submissionCode: 'TRN-ABC123',
    submitterWallet: 'Wallet111',
    chain: 'SOLANA',
    ca: 'So11111111111111111111111111111111111111112',
    normalizedCa: 'So11111111111111111111111111111111111111112',
    dedupKey: 'SOLANA:So11111111111111111111111111111111111111112',
    ticker: 'NOVA',
    xUrl: 'https://x.com/nova',
    websiteUrl: 'https://nova.xyz',
    status: 'UNDER_REVIEW',
    createdAt: '2026-11-22T00:00:00.000Z',
    updatedAt: '2026-11-22T00:00:00.000Z',
    reviewedBy: ADMIN_WALLET,
    internalNotes: 'Confidential',
    events: [],
  };
  const contrib = toContributorSubmissionDto(sample);
  const admin = toAdminSubmissionDto(sample);
  assert.equal('internalNotes' in contrib, false);
  assert.equal('reviewedBy' in contrib, false);
  assert.equal(admin.internalNotes, 'Confidential');
  assert.equal(admin.reviewedBy, ADMIN_WALLET);
});

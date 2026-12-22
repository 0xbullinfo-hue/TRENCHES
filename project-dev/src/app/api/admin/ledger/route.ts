import { NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { isAdminWallet } from '@/lib/config';
import { createLedgerEntry, getLedgerEntries } from '@/server/db';
import { validateContractAddress, validateMultiplier } from '@/lib/ledger/format';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: Request) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  const { entries, total } = await getLedgerEntries({ limit: 1000, offset: 0, sort: 'newest' });
  return NextResponse.json({ ok: true, entries, total }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'bad_request', message: 'Invalid JSON body' }, { status: 400, headers: NO_STORE });
  }

  const rawTicker = typeof body.ticker === 'string' ? body.ticker.trim() : '';
  const ticker = rawTicker.toUpperCase().replace(/^\$/, '');
  if (!ticker || ticker.length > 20) {
    return NextResponse.json(
      { error: 'validation_error', message: 'Ticker is required and must be at most 20 characters' },
      { status: 400, headers: NO_STORE }
    );
  }

  const rawChain = typeof body.chain === 'string' ? body.chain.trim().toLowerCase() : '';
  const validChains = ['solana', 'ethereum', 'base', 'bsc', 'other'];
  if (!rawChain || !validChains.includes(rawChain)) {
    return NextResponse.json(
      { error: 'validation_error', message: `Chain must be one of: ${validChains.join(', ')}` },
      { status: 400, headers: NO_STORE }
    );
  }

  const contractAddress = typeof body.contract_address === 'string' ? body.contract_address.trim() : '';
  const caValidation = validateContractAddress(rawChain, contractAddress);
  if (!caValidation.valid) {
    return NextResponse.json(
      { error: 'validation_error', message: caValidation.error || 'Invalid contract address' },
      { status: 400, headers: NO_STORE }
    );
  }

  const multValidation = validateMultiplier(body.multiplier as string | number);
  if (!multValidation.valid || multValidation.value === undefined) {
    return NextResponse.json(
      { error: 'validation_error', message: multValidation.error || 'Invalid multiplier' },
      { status: 400, headers: NO_STORE }
    );
  }

  const closedAtRaw = typeof body.closed_at === 'string' ? body.closed_at.trim() : '';
  const closedAtDate = closedAtRaw ? new Date(closedAtRaw) : new Date();
  if (isNaN(closedAtDate.getTime())) {
    return NextResponse.json(
      { error: 'validation_error', message: 'Invalid closed_at date format' },
      { status: 400, headers: NO_STORE }
    );
  }

  const entryPrice = typeof body.entry_price === 'string' ? body.entry_price.trim() : null;
  const exitPrice = typeof body.exit_price === 'string' ? body.exit_price.trim() : null;

  let proofUrl: string | null = null;
  if (typeof body.proof_url === 'string' && body.proof_url.trim()) {
    const p = body.proof_url.trim();
    if (!/^https?:\/\//i.test(p)) {
      return NextResponse.json(
        { error: 'validation_error', message: 'Proof URL must be a valid http(s) URL' },
        { status: 400, headers: NO_STORE }
      );
    }
    proofUrl = p;
  }

  let verificationStatus: 'REPORTED' | 'EVIDENCE_SUPPLIED' | 'ONCHAIN_VERIFIED' | undefined = undefined;
  if (typeof body.verification_status === 'string') {
    const vs = body.verification_status.trim().toUpperCase();
    if (['REPORTED', 'EVIDENCE_SUPPLIED', 'ONCHAIN_VERIFIED'].includes(vs)) {
      verificationStatus = vs as 'REPORTED' | 'EVIDENCE_SUPPLIED' | 'ONCHAIN_VERIFIED';
    } else {
      return NextResponse.json(
        { error: 'validation_error', message: 'verification_status must be REPORTED, EVIDENCE_SUPPLIED, or ONCHAIN_VERIFIED' },
        { status: 400, headers: NO_STORE }
      );
    }
  }

  let notes: string | null = null;
  if (typeof body.notes === 'string' && body.notes.trim()) {
    const n = body.notes.trim();
    if (n.length > 280) {
      return NextResponse.json(
        { error: 'validation_error', message: 'Notes must be at most 280 characters' },
        { status: 400, headers: NO_STORE }
      );
    }
    notes = n;
  }

  try {
    const entry = await createLedgerEntry({
      ticker,
      chain: rawChain,
      contract_address: contractAddress,
      multiplier: multValidation.value.toString(),
      entry_price: entryPrice,
      exit_price: exitPrice,
      proof_url: proofUrl,
      verification_status: verificationStatus,
      notes,
      closed_at: closedAtDate.toISOString(),
      posted_by: session.wallet,
    });

    return NextResponse.json({ ok: true, id: entry.id }, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error('[TrenchLabs Admin Ledger] Error creating entry:', err);
    return NextResponse.json(
      { error: 'internal_error', message: 'Failed to create ledger entry' },
      { status: 500, headers: NO_STORE }
    );
  }
}


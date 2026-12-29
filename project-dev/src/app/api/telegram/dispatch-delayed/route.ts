import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqualStr } from '@/server/telegram';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Legacy cron endpoint retained as an authenticated no-op.
 * The obsolete 5-minute delayed Member delivery queue has been removed;
 * Member Alpha alerts now dispatch immediately for cohort-selected calls
 * (positions 1 and 5 of each consecutive 5-post standard cohort).
 */
async function handle(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error('[Delayed Dispatch] CRON_SECRET is not configured');
    return NextResponse.json({ ok: false, error: 'Cron authentication is not configured' }, { status: 500 });
  }

  const authHeader = req.headers.get('authorization')?.trim() || '';
  if (!authHeader || !timingSafeEqualStr(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  return NextResponse.json({
    ok: true,
    disabled: true,
    reason: 'member_delay_removed',
    dueCalls: 0,
    completedCalls: 0,
    dispatched: 0,
    pending: 0,
    sent: 0,
    skipped: 0,
    deferred: 0,
  });
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}

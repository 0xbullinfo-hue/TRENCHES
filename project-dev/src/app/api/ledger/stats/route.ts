import { NextResponse } from 'next/server';
import { getPublicLedgerData } from '@/server/ledger';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { stats, lastUpdated, publicationState } = await getPublicLedgerData({
      chain: 'all',
      sort: 'newest',
      limit: 1000,
      offset: 0,
    });

    return NextResponse.json(
      {
        ok: true,
        stats,
        lastUpdated,
        publicationState,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=15',
        },
      }
    );
  } catch (err) {
    console.error('[API /api/ledger/stats GET] Error calculating stats:', err);
    return NextResponse.json(
      {
        ok: false,
        error: 'Failed to calculate performance statistics',
      },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}

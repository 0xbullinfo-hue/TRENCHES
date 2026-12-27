import { NextRequest, NextResponse } from 'next/server';
import { ImageResponse } from 'next/og';
import { clientIp, rateLimit } from '@/server/ratelimit';
import { loadCallsRegistry, resolvePublishStatus } from '@/server/alphas-data';
import { getLedgerEntryById } from '@/server/db';

export const runtime = 'nodejs';

function cleanParam(val: string | null, fallback: string, maxLen: number): string {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.replace(/[\r\n<>]/g, '').slice(0, maxLen) || fallback;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const rl = await rateLimit(`share-image:ip:${clientIp(req)}`, 60, 60);
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests', retryAfter: rl.retryAfter },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(rl.retryAfter) } }
    );
  }

  const { id } = await context.params;
  const callId = cleanParam(id, 'signal', 24);
  const [registry, ledgerEntry] = await Promise.all([
    loadCallsRegistry().catch(() => []),
    getLedgerEntryById(id).catch(() => null),
  ]);
  const call = registry.find((c) => c.id === id && resolvePublishStatus(c) === 'PUBLISHED');

  if (!call && !ledgerEntry) {
    return NextResponse.json(
      { error: 'not_found', message: 'Verified signal not found' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const ticker = cleanParam(call?.ticker ?? ledgerEntry?.ticker ?? '', 'SIGNAL', 16).replace(/^\$+/, '');
  const chain = cleanParam(call?.chain ?? ledgerEntry?.chain ?? '', 'SOL', 16).toUpperCase();
  const highestHit = call?.takeProfits?.filter((t) => t.hit).at(-1)?.label;
  const multiplier = cleanParam(
    highestHit ?? (ledgerEntry ? `${Number(ledgerEntry.multiplier).toFixed(2)}x` : '—'),
    '—',
    16
  );
  const entry = cleanParam(call?.entryMarketCap ?? ledgerEntry?.entry_price ?? '—', '—', 24);

  return new ImageResponse(
    (
      <div
        style={{
          width: '1200px',
          height: '630px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: 'rgb(14, 14, 16)',
          color: 'rgb(224, 245, 236)',
          padding: '56px 64px',
          fontFamily: 'sans-serif',
          border: '2px solid rgb(34, 34, 42)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '10px',
                backgroundColor: 'rgb(9, 75, 52)',
                border: '2px solid rgb(75, 229, 168)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'rgb(75, 229, 168)',
                fontSize: '22px',
                fontWeight: 800,
              }}
            >
              TL
            </div>
            <span style={{ fontSize: '28px', fontWeight: 800, letterSpacing: '-0.02em' }}>
              TrenchLabsHQ
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              padding: '8px 18px',
              borderRadius: '9999px',
              backgroundColor: 'rgb(22, 22, 26)',
              border: '1px solid rgb(34, 34, 42)',
              color: 'rgb(141, 184, 168)',
              fontSize: '20px',
              fontWeight: 700,
            }}
          >
            {chain} • VERIFIED CALL
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ display: 'flex', fontSize: '24px', color: 'rgb(141, 184, 168)', fontWeight: 600 }}>
            Token Signal #{callId}
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: '32px',
            }}
          >
            <span style={{ fontSize: '84px', fontWeight: 900, letterSpacing: '-0.03em' }}>
              ${ticker}
            </span>
            <span style={{ fontSize: '76px', fontWeight: 900, color: 'rgb(75, 229, 168)' }}>
              {multiplier.includes('x') || multiplier === '—' ? multiplier : `${multiplier}x`}
            </span>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderTop: '1px solid rgb(34, 34, 42)',
            paddingTop: '24px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '18px', color: 'rgb(141, 184, 168)' }}>Entry Market Cap</span>
            <span style={{ fontSize: '28px', fontWeight: 700, color: 'rgb(224, 245, 236)' }}>{entry}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
            <span style={{ fontSize: '18px', color: 'rgb(141, 184, 168)' }}>TRENCHLABS ALPHA</span>
            <span style={{ fontSize: '24px', fontWeight: 700, color: 'rgb(75, 229, 168)' }}>
              trenchlabshq.xyz
            </span>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      },
    }
  );
}

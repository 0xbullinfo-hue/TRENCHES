import { NextResponse } from 'next/server';
import { handleTokenMarketCapGet } from '@/server/token-market-cap';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET() {
  const result = await handleTokenMarketCapGet();
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

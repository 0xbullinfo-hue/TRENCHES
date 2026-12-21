import type { NextRequest } from 'next/server';
import { handleScanReportGet } from '@/server/scanner/route-handler';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handleScanReportGet(req);
}

import { NextRequest, NextResponse } from 'next/server';
import { validateScannerInput } from '@/lib/scanner/input';
import { rateLimit, trustedClientIp } from '@/server/ratelimit';
import { createScannerService, type ScanDiagnostics } from './scan-service';
import {
  createCorrelationId,
  emitScannerTelemetry,
  type ScannerTelemetrySink,
} from './telemetry';

export const SCAN_RATE_LIMIT = 12;
export const SCAN_RATE_WINDOW_SEC = 60;
export const SCAN_BURST_LIMIT = 4;
export const SCAN_BURST_WINDOW_SEC = 10;
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

const defaultScannerService = createScannerService();

export interface ScanRouteDeps {
  scannerService?: ReturnType<typeof createScannerService>;
  rateLimitFn?: typeof rateLimit;
  clientIpFn?: typeof trustedClientIp;
  telemetry?: ScannerTelemetrySink;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
}

function resolveRouteName(req: NextRequest): '/api/scan' | '/api/scan/report' {
  return req.nextUrl?.pathname?.endsWith('/report') ? '/api/scan/report' : '/api/scan';
}

function buildRateLimitResponse(result: Awaited<ReturnType<typeof rateLimit>>) {
  if (result.unavailable) {
    return NextResponse.json(
      {
        ok: false,
        status: 'provider_unavailable',
        error: 'Scanner rate-limiting protection is temporarily unavailable. Please try again shortly.',
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  const safeRetryAfter =
    typeof result.retryAfter === 'number' && Number.isFinite(result.retryAfter) && result.retryAfter >= 1
      ? Math.ceil(result.retryAfter)
      : 1;
  return NextResponse.json(
    {
      ok: false,
      status: 'rate_limited',
      error: 'Rate limit exceeded for token scans. Please wait before trying again.',
      retryAfter: safeRetryAfter,
    },
    {
      status: 429,
      headers: {
        'Cache-Control': 'no-store',
        'Retry-After': String(safeRetryAfter),
      },
    }
  );
}

/**
 * Shared public handler for both `GET /api/scan` and `GET /api/scan/report`.
 * Enforces identical burst (4/10s) and window (12/60s) rate limits under one namespace,
 * fail-closed distributed rate-limit enforcement in production, strict input validation,
 * `Cache-Control: no-store`, correlation-tagged telemetry, and sanitized public report output only.
 */
export async function handleScanReportGet(req: NextRequest, deps: ScanRouteDeps = {}) {
  const startedMs = (deps.now ?? Date.now)();
  const correlationId = createCorrelationId();
  const route = resolveRouteName(req);
  const telemetryOpts = { sink: deps.telemetry, env: deps.env };

  let phase: 'rate_limit' | 'validation' | 'scan_service' | 'unknown' = 'rate_limit';

  try {
    const ip = (deps.clientIpFn ?? trustedClientIp)(req, deps.env);
    const rlFn = deps.rateLimitFn ?? rateLimit;
    const rlOpts = {
      requireDistributedInProduction: true,
      env: deps.env,
      now: deps.now,
    };

    const burst = await rlFn(`scan:burst:${ip}`, SCAN_BURST_LIMIT, SCAN_BURST_WINDOW_SEC, rlOpts);
    if (!burst.ok) {
      const scope = burst.unavailable ? 'unavailable' : 'burst';
      const httpStatus = burst.unavailable ? 503 : 429;
      emitScannerTelemetry(
        {
          type: 'scanner.rate_limit',
          correlationId,
          route,
          scope,
          httpStatus,
          retryAfter: Math.max(1, Math.ceil(burst.retryAfter || 1)),
        },
        telemetryOpts
      );
      return buildRateLimitResponse(burst);
    }

    const windowRl = await rlFn(`scan:${ip}`, SCAN_RATE_LIMIT, SCAN_RATE_WINDOW_SEC, rlOpts);
    if (!windowRl.ok) {
      const scope = windowRl.unavailable ? 'unavailable' : 'window';
      const httpStatus = windowRl.unavailable ? 503 : 429;
      emitScannerTelemetry(
        {
          type: 'scanner.rate_limit',
          correlationId,
          route,
          scope,
          httpStatus,
          retryAfter: Math.max(1, Math.ceil(windowRl.retryAfter || 1)),
        },
        telemetryOpts
      );
      return buildRateLimitResponse(windowRl);
    }

    phase = 'validation';
    const rawCa = req.nextUrl.searchParams.get('ca');
    const rawChain = req.nextUrl.searchParams.get('chain');
    const validated = validateScannerInput(rawCa, rawChain);

    if (!validated.ok) {
      emitScannerTelemetry(
        {
          type: 'scanner.request',
          correlationId,
          route,
          chain: null,
          httpStatus: 400,
          outcomeStatus: validated.code,
          cacheState: 'bypass',
          durationMs: Math.max(0, (deps.now ?? Date.now)() - startedMs),
        },
        telemetryOpts
      );
      return NextResponse.json(
        {
          ok: false,
          status: validated.code,
          error: validated.error,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    phase = 'scan_service';
    let diagnostics = null as ScanDiagnostics | null;
    const service = deps.scannerService ?? defaultScannerService;
    const result = await service.scanReport(validated.parsed, {
      signal: req.signal,
      telemetry: deps.telemetry,
      onDiagnostics: (diag) => {
        diagnostics = diag;
      },
    });

    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (result.httpStatus === 429 && 'retryAfter' in result.body && result.body.retryAfter) {
      const safeRetry = Math.max(1, Math.ceil(result.body.retryAfter));
      headers['Retry-After'] = String(safeRetry);
    }

    const okBody = result.body.ok ? result.body : null;
    emitScannerTelemetry(
      {
        type: 'scanner.request',
        correlationId,
        route,
        chain:
          diagnostics?.chain ??
          (okBody && okBody.status === 'ok' ? okBody.chain : null),
        httpStatus: result.httpStatus,
        outcomeStatus: result.body.status,
        cacheState:
          diagnostics?.cacheState ??
          (okBody && okBody.status === 'ok' && okBody.cache.hit ? 'hit' : 'miss'),
        classification:
          okBody && okBody.status === 'ok' ? okBody.assessment.classification : null,
        completeness:
          okBody && okBody.status === 'ok' ? okBody.assessment.completeness : null,
        durationMs: Math.max(0, (deps.now ?? Date.now)() - startedMs),
      },
      telemetryOpts
    );

    return NextResponse.json(result.body, { status: result.httpStatus, headers });
  } catch (err) {
    const isAborted =
      Boolean(req.signal?.aborted) ||
      (err instanceof Error && err.name === 'AbortError');
    const httpStatus = 503;

    emitScannerTelemetry(
      {
        type: 'scanner.error',
        correlationId,
        route,
        phase,
        httpStatus,
        message: isAborted ? 'Client request aborted' : err instanceof Error ? err.message : 'Unknown error',
      },
      telemetryOpts
    );

    return NextResponse.json(
      {
        ok: false,
        status: 'provider_unavailable',
        error: isAborted
          ? 'Scan request was cancelled before completion.'
          : 'Unable to complete token scan right now.',
      },
      { status: httpStatus, headers: NO_STORE_HEADERS }
    );
  }
}

/**
 * Legacy compatibility alias — routes directly to the sanitized public report handler.
 * Never exposes internal `service.scan()` observations over HTTP.
 */
export async function handleScanGet(req: NextRequest, deps: ScanRouteDeps = {}) {
  return handleScanReportGet(req, deps);
}

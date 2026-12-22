import crypto from 'node:crypto';
import type { RiskClassificationBand, ScannerChain } from '@/lib/scanner/types';

export type ScannerTelemetryEvent =
  | {
      type: 'scanner.request';
      correlationId: string;
      route: '/api/scan' | '/api/scan/report';
      chain: ScannerChain | null;
      httpStatus: number;
      outcomeStatus: string;
      cacheState:
        | 'hit'
        | 'miss'
        | 'negative_hit'
        | 'bypass_fallback'
        | 'bypass_unverified'
        | 'bypass_conflict'
        | 'bypass_error'
        | 'ambiguous'
        | 'bypass';
      classification?: RiskClassificationBand | null;
      completeness?: 'complete' | 'partial' | null;
      durationMs: number;
    }
  | {
      type: 'scanner.rate_limit';
      correlationId: string;
      route: '/api/scan' | '/api/scan/report';
      scope: 'burst' | 'window' | 'unavailable';
      httpStatus: 429 | 503;
      retryAfter: number;
    }
  | {
      type: 'scanner.cooldown';
      provider: string;
      action: 'entered';
      retryAfter: number;
    }
  | {
      type: 'scanner.error';
      correlationId: string;
      route: '/api/scan' | '/api/scan/report';
      phase: 'rate_limit' | 'validation' | 'scan_service' | 'unknown';
      httpStatus: number;
      message: string;
    };

export type ScannerTelemetrySink = (event: ScannerTelemetryEvent) => void;

const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /https?:\/\/[^\s"']+/gi,
  /\b(?:api[_-]?key|token|secret|password|authorization)\s*[:=]\s*[^\s,;]+/gi,
];

/** Redacts URLs, bearer tokens, and credential-like fragments from diagnostic strings. */
export function redactDiagnosticText(raw: unknown): string {
  const base = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : 'Unexpected error';
  let sanitized = base.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 240);
  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, '[REDACTED]');
  }
  return sanitized || 'Unexpected error';
}

export function createCorrelationId(): string {
  return crypto.randomUUID().slice(0, 12);
}

/**
 * Emits single-line structured JSON telemetry without leaking API keys, headers, URLs,
 * client IPs, or raw upstream payloads. Silent in `NODE_ENV === 'test'` unless an
 * explicit sink or `SCANNER_TELEMETRY_LOG=true` is configured.
 */
export function emitScannerTelemetry(
  event: ScannerTelemetryEvent,
  options?: {
    sink?: ScannerTelemetrySink;
    env?: NodeJS.ProcessEnv;
  }
): void {
  const safeEvent: ScannerTelemetryEvent =
    event.type === 'scanner.error'
      ? { ...event, message: redactDiagnosticText(event.message) }
      : event;

  if (options?.sink) {
    try {
      options.sink(safeEvent);
    } catch {
      // Telemetry failures must never break scanner execution.
    }
    return;
  }

  const env = options?.env ?? process.env;
  const isNodeTestProcess =
    Boolean(process.env.NODE_TEST_CONTEXT) ||
    process.execArgv.some((a) => a === '--test') ||
    process.argv.some((a) => a === '--test');
  if ((env.NODE_ENV === 'test' || isNodeTestProcess) && env.SCANNER_TELEMETRY_LOG !== 'true') {
    return;
  }

  const serialized = JSON.stringify({ ts: new Date().toISOString(), ...safeEvent });
  if (safeEvent.type === 'scanner.error' || (safeEvent.type === 'scanner.rate_limit' && safeEvent.scope === 'unavailable')) {
    console.error('[TrenchLabs Scanner]', serialized);
  } else if (safeEvent.type === 'scanner.cooldown' || safeEvent.type === 'scanner.rate_limit') {
    console.warn('[TrenchLabs Scanner]', serialized);
  } else {
    console.info('[TrenchLabs Scanner]', serialized);
  }
}

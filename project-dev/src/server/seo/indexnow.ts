import {
  CANONICAL_HOSTNAME,
  canonicalUrl,
  getIndexableExperiments,
  isIndexableExperiment,
} from '@/lib/seo/config';
import { getResolvedExperiments } from '@/server/experiments';

const INDEXNOW_KEY_RE = /^[A-Za-z0-9-]{8,128}$/;
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const INDEXNOW_KEY_PATH = '/indexnow-key.txt';

export function getConfiguredIndexNowKey(): string | null {
  const raw =
    typeof process !== 'undefined' ? (process.env.INDEXNOW_KEY || '').trim() : '';
  if (!INDEXNOW_KEY_RE.test(raw)) {
    return null;
  }
  return raw;
}

export function getAllowedIndexNowUrlSet(): Set<string> {
  const urls = new Set<string>([
    canonicalUrl('/'),
    canonicalUrl('/experiments'),
    canonicalUrl('/scanner'),
  ]);
  for (const exp of getIndexableExperiments()) {
    urls.add(canonicalUrl(`/experiments/${exp.slug}`));
  }
  return urls;
}

export async function getAllowedIndexNowUrlSetAsync(): Promise<Set<string>> {
  const urls = new Set<string>([
    canonicalUrl('/'),
    canonicalUrl('/experiments'),
    canonicalUrl('/scanner'),
  ]);
  const resolved = await getResolvedExperiments();
  for (const exp of resolved) {
    if (isIndexableExperiment(exp)) {
      urls.add(canonicalUrl(`/experiments/${exp.slug}`));
    }
  }
  return urls;
}

export function filterPublicIndexNowUrls(
  candidateUrls?: string[],
  allowedOverride?: Set<string>
): string[] {
  const allowed = allowedOverride ?? getAllowedIndexNowUrlSet();
  if (!candidateUrls || candidateUrls.length === 0) {
    return Array.from(allowed);
  }
  const validated: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidateUrls) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let normalized = trimmed;
    if (trimmed.startsWith('/')) {
      normalized = canonicalUrl(trimmed);
    } else {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:' || parsed.hostname !== CANONICAL_HOSTNAME) {
          continue;
        }
        normalized = canonicalUrl(parsed.pathname);
      } catch {
        continue;
      }
    }
    if (allowed.has(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      validated.push(normalized);
    }
  }
  return validated;
}

export interface IndexNowSubmitResult {
  ok: boolean;
  configured: boolean;
  status: 'UNCONFIGURED' | 'NO_VALID_URLS' | 'SUBMITTED' | 'HTTP_ERROR' | 'NETWORK_ERROR';
  httpStatus?: number;
  submittedUrls: string[];
  error?: string;
}

export async function submitIndexNowUrls(
  candidateUrls?: string[],
  fetchFn: typeof fetch = fetch
): Promise<IndexNowSubmitResult> {
  const key = getConfiguredIndexNowKey();
  if (!key) {
    return {
      ok: false,
      configured: false,
      status: 'UNCONFIGURED',
      submittedUrls: [],
      error: 'INDEXNOW_KEY is not configured in server environment.',
    };
  }

  const allowed = await getAllowedIndexNowUrlSetAsync();
  const urlList = filterPublicIndexNowUrls(candidateUrls, allowed);
  if (urlList.length === 0) {
    return {
      ok: false,
      configured: true,
      status: 'NO_VALID_URLS',
      submittedUrls: [],
      error: 'No valid public indexable URLs supplied.',
    };
  }

  try {
    const res = await fetchFn(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        host: CANONICAL_HOSTNAME,
        key,
        keyLocation: canonicalUrl(INDEXNOW_KEY_PATH),
        urlList,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        ok: false,
        configured: true,
        status: 'HTTP_ERROR',
        httpStatus: res.status,
        submittedUrls: urlList,
        error: `IndexNow endpoint returned HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      configured: true,
      status: 'SUBMITTED',
      httpStatus: res.status,
      submittedUrls: urlList,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      status: 'NETWORK_ERROR',
      submittedUrls: urlList,
      error: err instanceof Error ? err.message : 'IndexNow request failed.',
    };
  }
}

'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  normalizeSubmissionTicker,
  validateHttpsWebsiteUrl,
  validateSubmissionNote,
  validateXUrl,
  type AlphaSubmissionStatus,
  type ContributorSubmissionDto,
  type SubmissionMarketSnapshot,
} from '@/lib/alpha-submissions';
import {
  CANONICAL_SUBMISSION_CHAINS,
  validateAndNormalizeSubmissionCa,
  type SubmissionChain,
} from '@/lib/chains';

export interface SubmitAlphaWorkspaceProps {
  /** Whether the user currently holds active PRO entitlement to create new submissions. */
  canSubmit: boolean;
  /** Whether the user has a cryptographically verified wallet session (allows viewing/responding even after PRO expiry). */
  isVerifiedSession: boolean;
  /** Optional callback to navigate to Stake / Upgrade when non-PRO. */
  onUpgradeClick?: () => void;
}

const CHAIN_LABELS: Record<SubmissionChain, string> = {
  SOLANA: 'Solana',
  ETHEREUM: 'Ethereum',
  BASE: 'Base',
  BSC: 'BSC',
};

const STATUS_BADGE_STYLES: Record<
  AlphaSubmissionStatus,
  { label: string; className: string }
> = {
  SUBMITTED: {
    label: 'SUBMITTED',
    className: 'bg-surface-elevated border-default text-text-secondary',
  },
  UNDER_REVIEW: {
    label: 'UNDER REVIEW',
    className: 'bg-mint-500/10 border-mint-500/30 text-mint-300',
  },
  MORE_INFO_REQUIRED: {
    label: 'MORE INFO REQUIRED',
    className: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
  },
  SHORTLISTED: {
    label: 'SHORTLISTED',
    className: 'bg-mint-400/15 border-mint-400/40 text-mint-400',
  },
  PUBLISHED: {
    label: 'PUBLISHED',
    className: 'bg-mint-400/20 border-mint-400/50 text-mint-300',
  },
  REJECTED: {
    label: 'REJECTED',
    className: 'bg-red-500/10 border-red-500/30 text-red-300',
  },
};

function formatCompactUsd(val?: number | null): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return 'Unavailable';
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function formatIsoDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function SubmitAlphaWorkspace({
  canSubmit,
  isVerifiedSession,
}: SubmitAlphaWorkspaceProps) {
  // Form state
  const [chain, setChain] = useState<SubmissionChain>('SOLANA');
  const [ca, setCa] = useState('');
  const [ticker, setTicker] = useState('');
  const [xUrl, setXUrl] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  // Idempotency key — preserved across ambiguous network retries for the same operation
  const idempotencyKeyRef = useRef<string>(generateUuidV4());

  // Lookup preview state
  const [lookupState, setLookupState] = useState<
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'available'; snapshot: SubmissionMarketSnapshot }
    | { status: 'unavailable'; message: string }
  >({ status: 'idle' });

  // Submission mutation state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<{
    submissionCode: string;
    ticker: string;
    chain: SubmissionChain;
    replayed: boolean;
  } | null>(null);

  // My Submissions tracker state
  const [submissions, setSubmissions] = useState<ContributorSubmissionDto[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [expandedTimelineIds, setExpandedTimelineIds] = useState<Record<string, boolean>>({});

  // MORE_INFO_REQUIRED response state per submission id
  const [replyDrafts, setReplyDrafts] = useState<
    Record<string, { note: string; xUrl: string; websiteUrl: string }>
  >({});
  const [replySubmittingId, setReplySubmittingId] = useState<string | null>(null);
  const [replyErrors, setReplyErrors] = useState<Record<string, string | null>>({});

  // Real-time field validation
  const caValidation = useMemo(() => validateAndNormalizeSubmissionCa(chain, ca), [chain, ca]);
  const normalizedTicker = useMemo(() => normalizeSubmissionTicker(ticker), [ticker]);
  const xValidation = useMemo(() => validateXUrl(xUrl), [xUrl]);
  const websiteValidation = useMemo(() => validateHttpsWebsiteUrl(websiteUrl), [websiteUrl]);
  const noteValidation = useMemo(() => validateSubmissionNote(note), [note]);

  const fieldErrors = useMemo(() => {
    return {
      ca: caValidation.ok ? null : caValidation.error,
      ticker: normalizedTicker ? null : 'Ticker is required (1–16 alphanumeric characters).',
      xUrl: xValidation.ok ? null : xValidation.error,
      websiteUrl: websiteValidation.ok ? null : websiteValidation.error,
      note: noteValidation.ok ? null : noteValidation.error,
    };
  }, [caValidation, normalizedTicker, xValidation, websiteValidation, noteValidation]);

  const isFormValid =
    !fieldErrors.ca &&
    !fieldErrors.ticker &&
    !fieldErrors.xUrl &&
    !fieldErrors.websiteUrl &&
    !fieldErrors.note;

  const showError = (field: keyof typeof fieldErrors) =>
    (submitAttempted || touched[field]) && fieldErrors[field];

  // Fetch My Submissions from GET /api/alpha-submissions
  const fetchMySubmissions = useCallback(async () => {
    if (!isVerifiedSession) {
      setSubmissions([]);
      return;
    }
    setLoadingList(true);
    setListError(null);
    try {
      const res = await fetch('/api/alpha-submissions', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setListError(json?.message || 'Unable to load your submissions.');
        return;
      }
      setSubmissions(Array.isArray(json.items) ? json.items : []);
    } catch {
      setListError('Network error while loading your submissions.');
    } finally {
      setLoadingList(false);
    }
  }, [isVerifiedSession]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchMySubmissions();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchMySubmissions]);

  // Read-only contract metadata lookup
  const runContractLookup = useCallback(
    async (targetChain: SubmissionChain, targetCa: string) => {
      const check = validateAndNormalizeSubmissionCa(targetChain, targetCa);
      if (!check.ok) {
        setLookupState({ status: 'idle' });
        return;
      }
      setLookupState({ status: 'loading' });
      try {
        const qs = new URLSearchParams({ chain: targetChain, ca: check.ca });
        const res = await fetch(`/api/alpha-submissions/lookup?${qs.toString()}`, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          setLookupState({
            status: 'unavailable',
            message: json?.message || 'Market preview unavailable — you can still submit.',
          });
          return;
        }
        if (!json.available || !json.snapshot) {
          setLookupState({
            status: 'unavailable',
            message: 'No live market telemetry found for this contract — submission still allowed.',
          });
          return;
        }
        setLookupState({ status: 'available', snapshot: json.snapshot });
      } catch {
        setLookupState({
          status: 'unavailable',
          message: 'Lookup request failed — you can still submit your research.',
        });
      }
    },
    []
  );

  // Auto-lookup when chain + valid CA settles
  useEffect(() => {
    if (!canSubmit || !caValidation.ok) {
      return;
    }
    const timer = setTimeout(() => {
      void runContractLookup(chain, caValidation.ca);
    }, 350);
    return () => clearTimeout(timer);
  }, [canSubmit, chain, caValidation, runContractLookup]);

  const effectiveLookupState =
    !canSubmit || !caValidation.ok ? { status: 'idle' as const } : lookupState;

  const handleFieldEdit = () => {
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    if (!canSubmit || !isFormValid || !caValidation.ok || !normalizedTicker || !xValidation.ok) {
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        chain,
        ca: caValidation.ca,
        ticker: normalizedTicker,
        xUrl: xValidation.url,
        ...(websiteValidation.ok && websiteValidation.url ? { websiteUrl: websiteValidation.url } : {}),
        ...(noteValidation.ok && noteValidation.note ? { note: noteValidation.note } : {}),
      };

      const res = await fetch('/api/alpha-submissions', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);

      if (!res.ok || !json?.ok) {
        const cooldownMsg = json?.cooldownUntil
          ? ` Resubmit available after ${formatIsoDate(json.cooldownUntil)}.`
          : '';
        setSubmitError(
          (json?.message || `Submission failed (HTTP ${res.status}).`) + cooldownMsg
        );
        // Rotate key only on deterministic client/conflict rejections, NOT on 503/5xx so user can retry safely
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          idempotencyKeyRef.current = generateUuidV4();
        }
        return;
      }

      const created = json.submission as ContributorSubmissionDto;
      setSubmitSuccess({
        submissionCode: created.submissionCode,
        ticker: created.ticker,
        chain: created.chain,
        replayed: Boolean(json.replayed),
      });
      setSubmissions((prev) => {
        const withoutDup = prev.filter((item) => item.id !== created.id);
        return [created, ...withoutDup];
      });
      // Reset form & rotate Idempotency-Key for the next distinct submission
      setCa('');
      setTicker('');
      setXUrl('');
      setWebsiteUrl('');
      setNote('');
      setTouched({});
      setSubmitAttempted(false);
      setLookupState({ status: 'idle' });
      idempotencyKeyRef.current = generateUuidV4();
    } catch {
      // Preserve idempotencyKeyRef.current on ambiguous network failure so retry is idempotent
      setSubmitError('Network error while submitting. Click Submit Alpha to safely retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespondMoreInfo = async (submissionId: string) => {
    const draft = replyDrafts[submissionId] ?? { note: '', xUrl: '', websiteUrl: '' };
    const trimmedNote = draft.note.trim();
    const trimmedX = draft.xUrl.trim();
    const trimmedWeb = draft.websiteUrl.trim();

    if (!trimmedNote && !trimmedX && !trimmedWeb) {
      setReplyErrors((prev) => ({
        ...prev,
        [submissionId]: 'Provide an updated note, X URL, or HTTPS website URL.',
      }));
      return;
    }

    if (trimmedNote && trimmedNote.length > 280) {
      setReplyErrors((prev) => ({
        ...prev,
        [submissionId]: 'Response note must not exceed 280 characters.',
      }));
      return;
    }
    if (trimmedX) {
      const checkX = validateXUrl(trimmedX);
      if (!checkX.ok) {
        setReplyErrors((prev) => ({ ...prev, [submissionId]: checkX.error }));
        return;
      }
    }
    if (trimmedWeb) {
      const checkWeb = validateHttpsWebsiteUrl(trimmedWeb);
      if (!checkWeb.ok) {
        setReplyErrors((prev) => ({ ...prev, [submissionId]: checkWeb.error }));
        return;
      }
    }

    setReplySubmittingId(submissionId);
    setReplyErrors((prev) => ({ ...prev, [submissionId]: null }));

    try {
      const res = await fetch(`/api/alpha-submissions/${encodeURIComponent(submissionId)}/respond`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(trimmedNote ? { note: trimmedNote } : {}),
          ...(trimmedX ? { xUrl: trimmedX } : {}),
          ...(trimmedWeb ? { websiteUrl: trimmedWeb } : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setReplyErrors((prev) => ({
          ...prev,
          [submissionId]: json?.message || 'Unable to submit response.',
        }));
        return;
      }
      const updated = json.submission as ContributorSubmissionDto;
      setSubmissions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setReplyDrafts((prev) => {
        const next = { ...prev };
        delete next[submissionId];
        return next;
      });
    } catch {
      setReplyErrors((prev) => ({
        ...prev,
        [submissionId]: 'Network error while sending your response. Please retry.',
      }));
    } finally {
      setReplySubmittingId(null);
    }
  };

  // If user is not PRO and has no persisted submissions, render nothing (IncubatorHub shows MembershipRestrictionScreen)
  if (!canSubmit && !loadingList && submissions.length === 0 && !listError) {
    return null;
  }

  return (
    <div
      data-testid="submit-alpha-workspace"
      className={canSubmit ? 'grid grid-cols-1 lg:grid-cols-12 gap-5' : 'space-y-5'}
    >
      {canSubmit && (
        <section
          aria-labelledby="submit-alpha-heading"
          className="lg:col-span-5 bg-surface border border-default rounded-card p-5 space-y-4 h-fit"
        >
          <div className="space-y-1">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-mint-400">
              PRO Research Submission
            </div>
            <h2
              id="submit-alpha-heading"
              className="font-display text-lg font-bold text-text-primary"
            >
              Submit Alpha
            </h2>
            <p className="font-sans text-xs text-text-secondary">
              Submit a vetted token thesis for desk review. Approved calls are published to the Alpha Feed with traceable provenance.
            </p>
          </div>

          {submitSuccess && (
            <div
              role="status"
              data-testid="submission-confirmation"
              className="p-3 rounded-lg bg-mint-400/10 border border-mint-400/30 text-xs space-y-1"
            >
              <div className="flex items-center gap-2 font-mono font-bold text-mint-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {submitSuccess.replayed ? 'Submission Confirmed' : 'Submission Received'} —{' '}
                  {submitSuccess.submissionCode}
                </span>
              </div>
              <p className="text-text-secondary">
                ${submitSuccess.ticker} on {CHAIN_LABELS[submitSuccess.chain]} is now queued for editorial review.
              </p>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              data-testid="submission-error"
              className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
            {/* Chain */}
            <div className="space-y-1.5">
              <span className="block font-mono text-[11px] font-bold uppercase tracking-wider text-text-secondary">
                Chain <span className="text-mint-400">*</span>
              </span>
              <div
                role="radiogroup"
                aria-label="Blockchain network"
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
              >
                {CANONICAL_SUBMISSION_CHAINS.map((c) => {
                  const selected = chain === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setChain(c);
                        handleFieldEdit();
                      }}
                      className={`px-2.5 py-2 rounded-lg border font-mono text-xs font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-focus ${
                        selected
                          ? 'bg-mint-400/15 border-mint-400/50 text-mint-300'
                          : 'bg-surface-elevated border-default text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {CHAIN_LABELS[c]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Contract Address */}
            <div className="space-y-1">
              <label
                htmlFor="alpha-sub-ca"
                className="block font-mono text-[11px] font-bold uppercase tracking-wider text-text-secondary"
              >
                Contract Address <span className="text-mint-400">*</span>
              </label>
              <input
                id="alpha-sub-ca"
                type="text"
                value={ca}
                onChange={(e) => {
                  setCa(e.target.value);
                  handleFieldEdit();
                }}
                onBlur={() => setTouched((p) => ({ ...p, ca: true }))}
                placeholder={
                  chain === 'SOLANA' ? 'Base58 mint address' : '0x... EVM contract address'
                }
                aria-invalid={Boolean(showError('ca'))}
                aria-describedby={showError('ca') ? 'alpha-sub-ca-err' : undefined}
                className="w-full px-3 py-2 rounded-lg bg-surface-elevated border border-default font-mono text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus"
              />
              {showError('ca') && (
                <p id="alpha-sub-ca-err" className="text-[11px] text-red-300">
                  {showError('ca')}
                </p>
              )}
            </div>

            {/* Read-only Contract Lookup Preview */}
            {effectiveLookupState.status !== 'idle' && (
              <div
                data-testid="contract-lookup-preview"
                aria-live="polite"
                className="p-3 rounded-lg bg-surface-elevated border border-subtle space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                    <Search className="w-3 h-3" />
                    Contract Metadata Preview
                  </span>
                  {caValidation.ok && (
                    <button
                      type="button"
                      onClick={() => void runContractLookup(chain, caValidation.ca)}
                      className="font-mono text-[10px] text-mint-400 hover:underline focus:outline-none focus:ring-2 focus:ring-focus rounded"
                    >
                      Refresh
                    </button>
                  )}
                </div>
                {effectiveLookupState.status === 'loading' && (
                  <p className="font-mono text-[11px] text-text-secondary">
                    Checking market telemetry...
                  </p>
                )}
                {effectiveLookupState.status === 'unavailable' && (
                  <p className="font-sans text-[11px] text-text-secondary">
                    {effectiveLookupState.message}
                  </p>
                )}
                {effectiveLookupState.status === 'available' && (
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                    <div>
                      <span className="text-text-muted block text-[10px]">MARKET CAP</span>
                      <span className="text-text-primary font-bold">
                        {formatCompactUsd(effectiveLookupState.snapshot.marketCap)}
                      </span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[10px]">LIQUIDITY</span>
                      <span className="text-text-primary font-bold">
                        {formatCompactUsd(effectiveLookupState.snapshot.liquidity)}
                      </span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[10px]">24H VOLUME</span>
                      <span className="text-text-primary font-bold">
                        {formatCompactUsd(effectiveLookupState.snapshot.volume24h)}
                      </span>
                    </div>
                    <div>
                      <span className="text-text-muted block text-[10px]">SOURCE</span>
                      <span className="text-text-secondary">
                        {effectiveLookupState.snapshot.source || 'Market Feed'}
                        {effectiveLookupState.snapshot.stale ? ' (Stale)' : ''}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Token Ticker */}
            <div className="space-y-1">
              <label
                htmlFor="alpha-sub-ticker"
                className="block font-mono text-[11px] font-bold uppercase tracking-wider text-text-secondary"
              >
                Token Ticker <span className="text-mint-400">*</span>
              </label>
              <input
                id="alpha-sub-ticker"
                type="text"
                value={ticker}
                onChange={(e) => {
                  setTicker(e.target.value);
                  handleFieldEdit();
                }}
                onBlur={() => setTouched((p) => ({ ...p, ticker: true }))}
                placeholder="e.g. TRENCH"
                maxLength={17}
                aria-invalid={Boolean(showError('ticker'))}
                aria-describedby={showError('ticker') ? 'alpha-sub-ticker-err' : undefined}
                className="w-full px-3 py-2 rounded-lg bg-surface-elevated border border-default font-mono text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus"
              />
              {showError('ticker') && (
                <p id="alpha-sub-ticker-err" className="text-[11px] text-red-300">
                  {showError('ticker')}
                </p>
              )}
            </div>

            {/* X / Twitter URL */}
            <div className="space-y-1">
              <label
                htmlFor="alpha-sub-xurl"
                className="block font-mono text-[11px] font-bold uppercase tracking-wider text-text-secondary"
              >
                X / Twitter URL <span className="text-mint-400">*</span>
              </label>
              <input
                id="alpha-sub-xurl"
                type="url"
                value={xUrl}
                onChange={(e) => {
                  setXUrl(e.target.value);
                  handleFieldEdit();
                }}
                onBlur={() => setTouched((p) => ({ ...p, xUrl: true }))}
                placeholder="https://x.com/project/status/..."
                aria-invalid={Boolean(showError('xUrl'))}
                aria-describedby={showError('xUrl') ? 'alpha-sub-xurl-err' : undefined}
                className="w-full px-3 py-2 rounded-lg bg-surface-elevated border border-default font-sans text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus"
              />
              {showError('xUrl') && (
                <p id="alpha-sub-xurl-err" className="text-[11px] text-red-300">
                  {showError('xUrl')}
                </p>
              )}
            </div>

            {/* Optional HTTPS Website */}
            <div className="space-y-1">
              <label
                htmlFor="alpha-sub-website"
                className="block font-mono text-[11px] font-bold uppercase tracking-wider text-text-secondary"
              >
                HTTPS Website <span className="text-text-muted">(Optional)</span>
              </label>
              <input
                id="alpha-sub-website"
                type="url"
                value={websiteUrl}
                onChange={(e) => {
                  setWebsiteUrl(e.target.value);
                  handleFieldEdit();
                }}
                onBlur={() => setTouched((p) => ({ ...p, websiteUrl: true }))}
                placeholder="https://project.xyz"
                aria-invalid={Boolean(showError('websiteUrl'))}
                aria-describedby={showError('websiteUrl') ? 'alpha-sub-web-err' : undefined}
                className="w-full px-3 py-2 rounded-lg bg-surface-elevated border border-default font-sans text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus"
              />
              {showError('websiteUrl') && (
                <p id="alpha-sub-web-err" className="text-[11px] text-red-300">
                  {showError('websiteUrl')}
                </p>
              )}
            </div>

            {/* Optional Research Note */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="alpha-sub-note"
                  className="block font-mono text-[11px] font-bold uppercase tracking-wider text-text-secondary"
                >
                  Research Note <span className="text-text-muted">(Optional)</span>
                </label>
                <span className="font-mono text-[10px] text-text-muted">
                  {note.trim().length}/280
                </span>
              </div>
              <textarea
                id="alpha-sub-note"
                rows={3}
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  handleFieldEdit();
                }}
                onBlur={() => setTouched((p) => ({ ...p, note: true }))}
                placeholder="Concise catalyst, liquidity, or risk thesis (max 280 chars)"
                aria-invalid={Boolean(showError('note'))}
                aria-describedby={showError('note') ? 'alpha-sub-note-err' : undefined}
                className="w-full px-3 py-2 rounded-lg bg-surface-elevated border border-default font-sans text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus resize-none"
              />
              {showError('note') && (
                <p id="alpha-sub-note-err" className="text-[11px] text-red-300">
                  {showError('note')}
                </p>
              )}
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={submitting}
                className="w-full"
              >
                <Send className="w-3.5 h-3.5 mr-1.5" />
                Submit Alpha
              </Button>
            </div>
          </form>
        </section>
      )}

      {/* My Submissions Tracker */}
      <section
        aria-labelledby="my-submissions-heading"
        className={`${
          canSubmit ? 'lg:col-span-7' : ''
        } bg-surface border border-default rounded-card p-5 space-y-4`}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-text-muted">
              Contributor Tracker
            </div>
            <h2
              id="my-submissions-heading"
              className="font-display text-lg font-bold text-text-primary"
            >
              My Submissions
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchMySubmissions()}
            disabled={loadingList}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loadingList ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>

        {loadingList && submissions.length === 0 && (
          <div className="p-6 text-center font-mono text-xs text-text-secondary">
            Loading your submissions...
          </div>
        )}

        {listError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center justify-between gap-3"
          >
            <span>{listError}</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void fetchMySubmissions()}
            >
              Retry
            </Button>
          </div>
        )}

        {!loadingList && !listError && submissions.length === 0 && (
          <div
            data-testid="my-submissions-empty"
            className="p-6 rounded-lg bg-surface-elevated border border-subtle text-center space-y-1"
          >
            <p className="font-mono text-xs font-bold text-text-primary">No submissions yet</p>
            <p className="font-sans text-xs text-text-secondary">
              Submitted Alpha research tickets and editorial status updates will appear here.
            </p>
          </div>
        )}

        <div className="space-y-3">
          {submissions.map((sub) => {
            const badge = STATUS_BADGE_STYLES[sub.status] ?? STATUS_BADGE_STYLES.SUBMITTED;
            const timelineOpen = Boolean(expandedTimelineIds[sub.id]);
            const draft = replyDrafts[sub.id] ?? { note: '', xUrl: '', websiteUrl: '' };
            const replyErr = replyErrors[sub.id];
            const isReplying = replySubmittingId === sub.id;

            return (
              <article
                key={sub.id}
                data-testid={`submission-card-${sub.submissionCode}`}
                className="p-4 rounded-lg bg-surface-elevated border border-default space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-bold text-mint-400">
                      {sub.submissionCode}
                    </span>
                    <span className="font-display text-sm font-bold text-text-primary">
                      ${sub.ticker}
                    </span>
                    <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-surface border border-subtle text-text-secondary">
                      {CHAIN_LABELS[sub.chain] || sub.chain}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-text-muted">
                  <span>Submitted: {formatIsoDate(sub.createdAt)}</span>
                  <span>Updated: {formatIsoDate(sub.updatedAt)}</span>
                </div>

                {sub.note && (
                  <p className="font-sans text-xs text-text-secondary">{sub.note}</p>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <a
                    href={sub.xUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-mint-400 hover:underline font-mono text-[11px]"
                  >
                    <span>X Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  {sub.websiteUrl && (
                    <a
                      href={sub.websiteUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-text-secondary hover:text-text-primary hover:underline font-mono text-[11px]"
                    >
                      <span>Website</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {/* Relevant Feedback Blocks */}
                {sub.status === 'REJECTED' && sub.rejectionReason && (
                  <div className="p-2.5 rounded bg-red-500/10 border border-red-500/25 text-xs text-red-200 space-y-1">
                    <div className="font-mono text-[10px] font-bold uppercase text-red-300">
                      Rejection Reason
                    </div>
                    <p>{sub.rejectionReason}</p>
                    {sub.cooldownUntil && (
                      <p className="font-mono text-[10px] text-red-300/80">
                        Resubmission cooldown until {formatIsoDate(sub.cooldownUntil)}
                      </p>
                    )}
                  </div>
                )}

                {sub.status === 'PUBLISHED' && sub.publishedCallId && (
                  <div className="p-2.5 rounded bg-mint-400/10 border border-mint-400/25 text-xs text-mint-200 flex items-center justify-between gap-2">
                    <span>Published to Alpha Feed (Call ID: {sub.publishedCallId})</span>
                  </div>
                )}

                {sub.status === 'MORE_INFO_REQUIRED' && (
                  <div
                    data-testid={`more-info-box-${sub.submissionCode}`}
                    className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2.5"
                  >
                    <div className="space-y-1">
                      <div className="font-mono text-[10px] font-bold uppercase text-amber-300">
                        Reviewer Requested Additional Information
                      </div>
                      <p className="font-sans text-xs text-text-primary">
                        {sub.moreInfoMessage || 'Please provide additional details for this submission.'}
                      </p>
                    </div>

                    {replyErr && (
                      <p role="alert" className="text-[11px] text-red-300">
                        {replyErr}
                      </p>
                    )}

                    <div className="space-y-2">
                      <label
                        htmlFor={`reply-note-${sub.id}`}
                        className="sr-only"
                      >
                        Additional information response
                      </label>
                      <textarea
                        id={`reply-note-${sub.id}`}
                        rows={2}
                        value={draft.note}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [sub.id]: { ...draft, note: e.target.value },
                          }))
                        }
                        placeholder="Add clarification, liquidity proof, or updated thesis (max 280 chars)"
                        className="w-full px-2.5 py-1.5 rounded bg-surface border border-default font-sans text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus resize-none"
                      />
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={isReplying}
                          disabled={isReplying}
                          onClick={() => void handleRespondMoreInfo(sub.id)}
                        >
                          Submit Response
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Status Timeline */}
                <div className="pt-1 border-t border-subtle">
                  <button
                    type="button"
                    aria-expanded={timelineOpen}
                    onClick={() =>
                      setExpandedTimelineIds((prev) => ({
                        ...prev,
                        [sub.id]: !timelineOpen,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text-secondary hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-focus rounded"
                  >
                    <Clock className="w-3 h-3" />
                    <span>
                      Status Timeline ({sub.events.length})
                    </span>
                  </button>

                  {timelineOpen && (
                    <ol className="mt-2 space-y-1.5 pl-3 border-l border-default">
                      {sub.events.map((ev) => (
                        <li key={ev.id} className="text-[11px] space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 font-mono">
                            <span className="font-bold text-text-primary">{ev.toStatus}</span>
                            <span className="text-text-muted">({ev.actor})</span>
                            <span className="text-text-muted">{formatIsoDate(ev.at)}</span>
                          </div>
                          {ev.message && (
                            <p className="font-sans text-text-secondary">{ev.message}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

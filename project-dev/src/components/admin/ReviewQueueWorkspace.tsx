'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Inbox,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  isAdminTransitionPermitted,
  type AdminSubmissionDto,
  type AlphaSubmissionStatus,
} from '@/lib/alpha-submissions';
import { toInternalAlphaChain } from '@/lib/chains';
import type { AlphaItem, Campaign } from '@/lib/types';
import type { CreateCallPayload } from '@/context/GenesisContext';
import { AdminWorkspace, type SubmissionEditorPrefill } from './AdminWorkspace';

export type ReviewQueueTab = 'SUBMISSIONS' | 'CONTENT' | 'CAMPAIGNS';
type QueueStatusFilter = 'ALL' | AlphaSubmissionStatus;

const STATUS_FILTERS: readonly { id: QueueStatusFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'SUBMITTED', label: 'Submitted' },
  { id: 'UNDER_REVIEW', label: 'Under Review' },
  { id: 'MORE_INFO_REQUIRED', label: 'More Info' },
  { id: 'SHORTLISTED', label: 'Shortlisted' },
  { id: 'PUBLISHED', label: 'Published' },
  { id: 'REJECTED', label: 'Rejected' },
];

const STATUS_BADGE_CLASSES: Record<AlphaSubmissionStatus, string> = {
  SUBMITTED: 'bg-surface-elevated border-default text-text-secondary',
  UNDER_REVIEW: 'bg-mint-500/10 border-mint-500/30 text-mint-300',
  MORE_INFO_REQUIRED: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
  SHORTLISTED: 'bg-mint-400/15 border-mint-400/40 text-mint-400',
  PUBLISHED: 'bg-mint-400/20 border-mint-400/50 text-mint-300',
  REJECTED: 'bg-red-500/10 border-red-500/30 text-red-300',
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

function abbreviateWallet(wallet: string): string {
  if (!wallet || wallet.length <= 10) return wallet || '—';
  return `${wallet.slice(0, 4)}...${wallet.slice(-4)}`;
}

export interface ReviewQueueWorkspaceProps {
  items: AlphaItem[];
  campaigns: Campaign[];
  adminActionError?: string | null;
  onCreateCall: (payload: CreateCallPayload) => Promise<boolean>;
  onUpdateCall: (id: string, updates: Record<string, unknown>) => Promise<boolean>;
  onDeleteCall: (id: string) => Promise<boolean>;
  onTogglePin: (id: string, nextPinned: boolean) => Promise<boolean>;
  onSetOutcome: (id: string, outcome: 'PROFIT' | 'LOSS' | 'PENDING') => Promise<boolean>;
  onInspect: (item: AlphaItem) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
  getAdminHeaders: (method: string, path: string, body: string) => Promise<Record<string, string>>;
  onSubmittedCountChange?: (count: number | null) => void;
}

export const ReviewQueueWorkspace: React.FC<ReviewQueueWorkspaceProps> = ({
  items,
  campaigns,
  adminActionError,
  onCreateCall,
  onUpdateCall,
  onDeleteCall,
  onTogglePin,
  onSetOutcome,
  onInspect,
  onToast,
  getAdminHeaders,
  onSubmittedCountChange,
}) => {
  const [activeTab, setActiveTab] = useState<ReviewQueueTab>('SUBMISSIONS');
  const [statusFilter, setStatusFilter] = useState<QueueStatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [queueItems, setQueueItems] = useState<AdminSubmissionDto[]>([]);
  const [counts, setCounts] = useState<Record<QueueStatusFilter, number> | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [queueError, setQueueError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedCaId, setCopiedCaId] = useState<string | null>(null);

  // Review action state
  const [internalNotesDraft, setInternalNotesDraft] = useState('');
  const [moreInfoMessageDraft, setMoreInfoMessageDraft] = useState('');
  const [rejectionReasonDraft, setRejectionReasonDraft] = useState('');
  const [activeActionMode, setActiveActionMode] = useState<
    null | 'MORE_INFO_REQUIRED' | 'REJECTED'
  >(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Call Editor prefill state
  const [prefillSubmission, setPrefillSubmission] = useState<SubmissionEditorPrefill | null>(null);

  const selectedSubmission =
    queueItems.find((s) => s.id === selectedId) ?? null;

  const fetchQueue = useCallback(
    async (targetStatus: QueueStatusFilter, targetPage: number) => {
      setLoading(true);
      setQueueError(null);
      try {
        const qs = new URLSearchParams({
          status: targetStatus,
          page: String(targetPage),
          pageSize: String(pageSize),
        });
        const pathAndSearch = `/api/admin/alpha-submissions?${qs.toString()}`;
        let headers: Record<string, string> = {};
        try {
          headers = await getAdminHeaders('GET', pathAndSearch, '');
        } catch {
          // Fall back to HttpOnly Admin session cookie when hardware signature is not yet attached for GET
          headers = {};
        }
        const res = await fetch(pathAndSearch, {
          method: 'GET',
          headers,
          credentials: 'include',
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok) {
          if (res.status === 429) {
            setQueueError('Admin queue rate limit exceeded. Please wait briefly and retry.');
          } else if (res.status === 401 || res.status === 403) {
            setQueueError(json?.message || 'Admin session authorization required.');
          } else {
            setQueueError(json?.message || `Failed to load review queue (HTTP ${res.status}).`);
          }
          onSubmittedCountChange?.(null);
          return;
        }
        const nextItems = Array.isArray(json.items) ? (json.items as AdminSubmissionDto[]) : [];
        setQueueItems(nextItems);
        setCounts(json.counts ?? null);
        setTotal(typeof json.total === 'number' ? json.total : nextItems.length);
        if (typeof json.counts?.SUBMITTED === 'number') {
          onSubmittedCountChange?.(json.counts.SUBMITTED);
        }
        setSelectedId((prev) =>
          prev && nextItems.some((item) => item.id === prev) ? prev : (nextItems[0]?.id ?? null)
        );
      } catch {
        setQueueError('Unable to reach review queue service. Retry shortly.');
        onSubmittedCountChange?.(null);
      } finally {
        setLoading(false);
      }
    },
    [getAdminHeaders, onSubmittedCountChange]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchQueue(statusFilter, page);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchQueue, statusFilter, page]);

  // Sync drafts when selected submission changes
  useEffect(() => {
    const t = setTimeout(() => {
      setInternalNotesDraft(selectedSubmission?.internalNotes ?? '');
      setMoreInfoMessageDraft('');
      setRejectionReasonDraft('');
      setActiveActionMode(null);
      setActionError(null);
      setActionSuccess(null);
    }, 0);
    return () => clearTimeout(t);
  }, [selectedSubmission?.id, selectedSubmission?.internalNotes]);

  // Escape closes detail selection on mobile/keyboard
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedId && activeTab === 'SUBMISSIONS') {
        setActiveActionMode(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, activeTab]);

  const handleFilterChange = (nextStatus: QueueStatusFilter) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  const handleCopyCa = async (id: string, ca: string) => {
    try {
      await navigator.clipboard.writeText(ca);
      setCopiedCaId(id);
      setTimeout(() => setCopiedCaId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      onToast('Unable to copy contract address.', 'error');
    }
  };

  const executeAdminPatch = async (payload: {
    status?: AlphaSubmissionStatus;
    moreInfoMessage?: string;
    rejectionReason?: string;
    internalNotes?: string;
  }) => {
    if (!selectedSubmission) return;
    if (payload.status === 'PUBLISHED') return; // Never permit direct PUBLISHED via review PATCH

    if (payload.status === 'MORE_INFO_REQUIRED' && !payload.moreInfoMessage?.trim()) {
      setActionError('A message is required when requesting additional information.');
      return;
    }
    if (payload.status === 'REJECTED' && !payload.rejectionReason?.trim()) {
      setActionError('A rejection reason is required when rejecting a submission.');
      return;
    }

    setActionBusy(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const path = `/api/admin/alpha-submissions/${encodeURIComponent(selectedSubmission.id)}`;
      const bodyStr = JSON.stringify(payload);
      const headers = {
        'Content-Type': 'application/json',
        ...(await getAdminHeaders('PATCH', path, bodyStr)),
      };
      const res = await fetch(path, {
        method: 'PATCH',
        headers,
        credentials: 'include',
        body: bodyStr,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setActionError(json?.message || `Review update failed (HTTP ${res.status}).`);
        return;
      }
      const updated = json.submission as AdminSubmissionDto;
      setQueueItems((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setActiveActionMode(null);
      setMoreInfoMessageDraft('');
      setRejectionReasonDraft('');
      setActionSuccess(
        payload.status
          ? `Updated ${updated.submissionCode} to ${updated.status}.`
          : `Saved internal notes for ${updated.submissionCode}.`
      );
      void fetchQueue(statusFilter, page);
    } catch {
      setActionError('Network or signature error while updating submission.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePublishInCallEditor = (sub: AdminSubmissionDto) => {
    if (sub.status !== 'SHORTLISTED') return;
    setPrefillSubmission({
      id: sub.id,
      submissionCode: sub.submissionCode,
      chain: toInternalAlphaChain(sub.chain),
      ca: sub.ca,
      ticker: sub.ticker,
      note: sub.note,
    });
    setActiveTab('CONTENT');
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div data-testid="review-queue-root" className="space-y-5">
      {/* Three-Tab Workspace Bar */}
      <div
        role="tablist"
        aria-label="Review Queue sections"
        className="flex flex-wrap items-center gap-2 bg-surface border border-default rounded-card p-2"
      >
        {(
          [
            { id: 'SUBMISSIONS', label: 'Submissions', badge: counts?.SUBMITTED },
            { id: 'CONTENT', label: 'Content & Call Editor' },
            { id: 'CAMPAIGNS', label: 'Campaigns' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`review-queue-tab-${tab.id.toLowerCase()}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg font-mono text-xs font-bold uppercase tracking-wider transition-colors focus:outline-none focus:ring-2 focus:ring-focus ${
                active
                  ? 'bg-mint-400/15 border border-mint-400/40 text-mint-300'
                  : 'bg-transparent border border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              <span>{tab.label}</span>
              {'badge' in tab && typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-mint-400/20 text-mint-300 text-[10px] tnum">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. SUBMISSIONS TAB */}
      {activeTab === 'SUBMISSIONS' && (
        <div className="space-y-4">
          {/* Status Filters + Refresh */}
          <div className="bg-surface border border-default rounded-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Submission status filters"
              className="flex flex-wrap items-center gap-1.5"
            >
              {STATUS_FILTERS.map((f) => {
                const active = statusFilter === f.id;
                const c = counts ? counts[f.id] : null;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`queue-filter-${f.id.toLowerCase()}`}
                    onClick={() => handleFilterChange(f.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-mono text-[11px] font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-focus ${
                      active
                        ? 'bg-mint-400/15 border-mint-400/50 text-mint-300'
                        : 'bg-surface-elevated border-default text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <span>{f.label}</span>
                    {typeof c === 'number' && (
                      <span className="text-[10px] opacity-80 tnum">({c})</span>
                    )}
                  </button>
                );
              })}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void fetchQueue(statusFilter, page)}
              disabled={loading}
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>

          {queueError && (
            <div
              role="alert"
              data-testid="review-queue-error"
              className="bg-surface border border-red-500/30 rounded-card p-4 flex items-center justify-between gap-3 text-xs text-red-300"
            >
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{queueError}</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void fetchQueue(statusFilter, page)}
              >
                Retry
              </Button>
            </div>
          )}

          {loading && queueItems.length === 0 ? (
            <div className="bg-surface border border-default rounded-card p-8 text-center font-mono text-xs text-text-secondary">
              Loading editorial review queue...
            </div>
          ) : !queueError && queueItems.length === 0 ? (
            <div
              data-testid="review-queue-empty"
              className="bg-surface border border-default rounded-card p-8 text-center space-y-1.5"
            >
              <Inbox className="w-6 h-6 text-text-muted mx-auto" />
              <p className="font-mono text-xs font-bold text-text-primary">
                {statusFilter === 'ALL'
                  ? 'No submissions in queue'
                  : `No submissions with status ${statusFilter}`}
              </p>
              <p className="font-sans text-xs text-text-secondary">
                New PRO community Alpha submissions will appear here for editorial triage.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Queue List */}
              <div className="lg:col-span-5 space-y-2.5">
                {queueItems.map((sub) => {
                  const selected = sub.id === selectedSubmission?.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      data-testid={`queue-item-${sub.submissionCode}`}
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => setSelectedId(sub.id)}
                      className={`w-full text-left bg-surface border rounded-card p-4 space-y-2 transition-colors focus:outline-none focus:ring-2 focus:ring-focus ${
                        selected
                          ? 'border-mint-400/60 bg-surface-elevated'
                          : 'border-default hover:border-mint-400/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs font-bold text-mint-400">
                            {sub.submissionCode}
                          </span>
                          <span className="font-display text-sm font-bold text-text-primary truncate">
                            ${sub.ticker}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-elevated border border-subtle text-text-secondary">
                            {sub.chain}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${
                            STATUS_BADGE_CLASSES[sub.status]
                          }`}
                        >
                          {sub.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-text-muted">
                        <span>By {abbreviateWallet(sub.submitterWallet)}</span>
                        <span>{formatIsoDate(sub.createdAt)}</span>
                      </div>
                    </button>
                  );
                })}

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="bg-surface border border-default rounded-card p-3 flex items-center justify-between gap-2 font-mono text-xs">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={page <= 1 || loading}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <span className="text-text-secondary tnum">
                      Page {page} of {totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={page >= totalPages || loading}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
              </div>

              {/* Detail Panel */}
              {selectedSubmission && (
                <section
                  aria-label={`Submission detail ${selectedSubmission.submissionCode}`}
                  data-testid="review-submission-detail"
                  className="lg:col-span-7 bg-surface border border-default rounded-card p-5 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-default">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-mint-400">
                          {selectedSubmission.submissionCode}
                        </span>
                        <span
                          className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                            STATUS_BADGE_CLASSES[selectedSubmission.status]
                          }`}
                        >
                          {selectedSubmission.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <h3 className="font-display text-xl font-bold text-text-primary">
                        ${selectedSubmission.ticker} ({selectedSubmission.chain})
                      </h3>
                    </div>

                    {selectedSubmission.status === 'SHORTLISTED' && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        data-testid="publish-in-call-editor-btn"
                        onClick={() => handlePublishInCallEditor(selectedSubmission)}
                      >
                        <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                        Publish in Call Editor
                      </Button>
                    )}
                  </div>

                  {actionSuccess && (
                    <div
                      role="status"
                      className="p-3 rounded-lg bg-mint-400/10 border border-mint-400/30 text-xs text-mint-300 flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{actionSuccess}</span>
                    </div>
                  )}

                  {actionError && (
                    <div
                      role="alert"
                      data-testid="review-action-error"
                      className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{actionError}</span>
                    </div>
                  )}

                  {/* Group 1: Submitted Information */}
                  <div className="p-4 rounded-lg bg-surface-elevated border border-subtle space-y-2.5">
                    <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-mint-400">
                      Submitted Information
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <span className="font-mono text-[10px] text-text-muted block">
                          SUBMITTER WALLET
                        </span>
                        <span className="font-mono text-text-primary">
                          {abbreviateWallet(selectedSubmission.submitterWallet)}
                        </span>
                      </div>
                      <div>
                        <span className="font-mono text-[10px] text-text-muted block">
                          SUBMITTED AT
                        </span>
                        <span className="font-mono text-text-primary">
                          {formatIsoDate(selectedSubmission.createdAt)}
                        </span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="font-mono text-[10px] text-text-muted block">
                          CONTRACT ADDRESS
                        </span>
                        <div className="flex items-center gap-2 mt-0.5">
                          <code className="font-mono text-xs text-text-primary break-all">
                            {selectedSubmission.ca}
                          </code>
                          <button
                            type="button"
                            aria-label="Copy contract address"
                            onClick={() =>
                              void handleCopyCa(selectedSubmission.id, selectedSubmission.ca)
                            }
                            className="p-1 rounded border border-default bg-surface text-text-secondary hover:text-text-primary focus:outline-none focus:ring-2 focus:ring-focus shrink-0"
                          >
                            {copiedCaId === selectedSubmission.id ? (
                              <Check className="w-3.5 h-3.5 text-mint-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {selectedSubmission.note && (
                      <div className="pt-1">
                        <span className="font-mono text-[10px] text-text-muted block">
                          ORIGINAL RESEARCH NOTE
                        </span>
                        <p className="font-sans text-xs text-text-primary mt-0.5">
                          {selectedSubmission.note}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <a
                        href={selectedSubmission.xUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs text-mint-400 hover:underline"
                      >
                        <span>X Source</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      {selectedSubmission.websiteUrl && (
                        <a
                          href={selectedSubmission.websiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-text-secondary hover:text-text-primary hover:underline"
                        >
                          <span>Website</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Group 2: Market Information */}
                  <div className="p-4 rounded-lg bg-surface-elevated border border-subtle space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-text-muted">
                        Market Information
                      </span>
                      {selectedSubmission.marketSnapshot && (
                        <span className="font-mono text-[10px] text-text-secondary">
                          {selectedSubmission.marketSnapshot.source || 'Snapshot'}
                          {selectedSubmission.marketSnapshot.stale ? ' (Stale)' : ' (Fresh)'}
                        </span>
                      )}
                    </div>
                    {!selectedSubmission.marketSnapshot ? (
                      <p className="font-sans text-xs text-text-secondary">
                        Market snapshot unavailable at submission time.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                        <div>
                          <span className="text-[10px] text-text-muted block">MARKET CAP</span>
                          <span className="font-bold text-text-primary">
                            {formatCompactUsd(selectedSubmission.marketSnapshot.marketCap)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-text-muted block">LIQUIDITY</span>
                          <span className="font-bold text-text-primary">
                            {formatCompactUsd(selectedSubmission.marketSnapshot.liquidity)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-text-muted block">24H VOLUME</span>
                          <span className="font-bold text-text-primary">
                            {formatCompactUsd(selectedSubmission.marketSnapshot.volume24h)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-text-muted block">CAPTURED</span>
                          <span className="text-text-secondary text-[11px]">
                            {formatIsoDate(selectedSubmission.marketSnapshot.capturedAt)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Group 3: Internal Research & Admin Actions */}
                  <div className="p-4 rounded-lg bg-surface-elevated border border-subtle space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                        <FileText className="w-3 h-3" />
                        Internal Research & Triage
                      </span>
                      {selectedSubmission.reviewedBy && (
                        <span className="font-mono text-[10px] text-text-muted">
                          Reviewed by {abbreviateWallet(selectedSubmission.reviewedBy)}
                        </span>
                      )}
                    </div>

                    {selectedSubmission.publishedCallId && (
                      <div className="p-2.5 rounded bg-mint-400/10 border border-mint-400/30 font-mono text-xs text-mint-300">
                        Published Alpha Call ID: {selectedSubmission.publishedCallId}
                      </div>
                    )}

                    {/* Internal Notes Editor */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-internal-notes"
                        className="block font-mono text-[10px] font-bold uppercase text-text-secondary"
                      >
                        Private Internal Notes (Admin Only)
                      </label>
                      <textarea
                        id="admin-internal-notes"
                        rows={2}
                        value={internalNotesDraft}
                        onChange={(e) => setInternalNotesDraft(e.target.value)}
                        placeholder="Internal desk notes (never exposed to contributors)"
                        className="w-full px-2.5 py-1.5 rounded bg-surface border border-default font-sans text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-focus resize-none"
                      />
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() =>
                            void executeAdminPatch({ internalNotes: internalNotesDraft })
                          }
                        >
                          Save Notes
                        </Button>
                      </div>
                    </div>

                    {/* Permitted Transition Controls */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-subtle">
                      {isAdminTransitionPermitted(selectedSubmission.status, 'UNDER_REVIEW') && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() =>
                            void executeAdminPatch({
                              status: 'UNDER_REVIEW',
                              internalNotes: internalNotesDraft,
                            })
                          }
                        >
                          Move to Review
                        </Button>
                      )}
                      {isAdminTransitionPermitted(selectedSubmission.status, 'SHORTLISTED') && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() =>
                            void executeAdminPatch({
                              status: 'SHORTLISTED',
                              internalNotes: internalNotesDraft,
                            })
                          }
                        >
                          Shortlist
                        </Button>
                      )}
                      {isAdminTransitionPermitted(
                        selectedSubmission.status,
                        'MORE_INFO_REQUIRED'
                      ) && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() => {
                            setActionError(null);
                            setActiveActionMode('MORE_INFO_REQUIRED');
                          }}
                        >
                          Request More Info
                        </Button>
                      )}
                      {isAdminTransitionPermitted(selectedSubmission.status, 'REJECTED') && (
                        <Button
                          type="button"
                          variant="danger"
                          size="sm"
                          disabled={actionBusy}
                          onClick={() => {
                            setActionError(null);
                            setActiveActionMode('REJECTED');
                          }}
                        >
                          Reject
                        </Button>
                      )}
                    </div>

                    {activeActionMode === 'MORE_INFO_REQUIRED' && (
                      <div className="p-3 rounded bg-surface border border-amber-500/30 space-y-2">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="admin-more-info-msg"
                            className="font-mono text-[10px] font-bold uppercase text-amber-300"
                          >
                            Message to Contributor (Required)
                          </label>
                          <button
                            type="button"
                            aria-label="Cancel request more info"
                            onClick={() => setActiveActionMode(null)}
                            className="text-text-muted hover:text-text-primary"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          id="admin-more-info-msg"
                          rows={2}
                          value={moreInfoMessageDraft}
                          onChange={(e) => setMoreInfoMessageDraft(e.target.value)}
                          placeholder="Specify what proof or clarification is needed..."
                          className="w-full px-2.5 py-1.5 rounded bg-surface-elevated border border-default font-sans text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-focus resize-none"
                        />
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            loading={actionBusy}
                            onClick={() =>
                              void executeAdminPatch({
                                status: 'MORE_INFO_REQUIRED',
                                moreInfoMessage: moreInfoMessageDraft,
                                internalNotes: internalNotesDraft,
                              })
                            }
                          >
                            Send Request
                          </Button>
                        </div>
                      </div>
                    )}

                    {activeActionMode === 'REJECTED' && (
                      <div className="p-3 rounded bg-surface border border-red-500/30 space-y-2">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="admin-rejection-reason"
                            className="font-mono text-[10px] font-bold uppercase text-red-300"
                          >
                            Rejection Reason (Required)
                          </label>
                          <button
                            type="button"
                            aria-label="Cancel reject"
                            onClick={() => setActiveActionMode(null)}
                            className="text-text-muted hover:text-text-primary"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <textarea
                          id="admin-rejection-reason"
                          rows={2}
                          value={rejectionReasonDraft}
                          onChange={(e) => setRejectionReasonDraft(e.target.value)}
                          placeholder="State clear rejection rationale (triggers 30-day cooldown)..."
                          className="w-full px-2.5 py-1.5 rounded bg-surface-elevated border border-default font-sans text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-focus resize-none"
                        />
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="danger"
                            size="sm"
                            loading={actionBusy}
                            onClick={() =>
                              void executeAdminPatch({
                                status: 'REJECTED',
                                rejectionReason: rejectionReasonDraft,
                                internalNotes: internalNotesDraft,
                              })
                            }
                          >
                            Confirm Rejection
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Status Timeline */}
                    <div className="pt-2 border-t border-subtle space-y-2">
                      <div className="font-mono text-[10px] font-bold uppercase text-text-muted flex items-center gap-1.5">
                        <Clock className="w-3 h-3" />
                        <span>Status Timeline ({selectedSubmission.events.length})</span>
                      </div>
                      <ol className="space-y-1.5 pl-3 border-l border-default">
                        {selectedSubmission.events.map((ev) => (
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
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2 & 3. CONTENT / CAMPAIGNS TABS — Preserves existing AdminWorkspace & AdminCampaignManager */}
      {(activeTab === 'CONTENT' || activeTab === 'CAMPAIGNS') && (
        <AdminWorkspace
          items={items}
          campaigns={campaigns}
          adminActionError={adminActionError}
          onCreateCall={onCreateCall}
          onUpdateCall={onUpdateCall}
          onDeleteCall={onDeleteCall}
          onTogglePin={onTogglePin}
          onSetOutcome={onSetOutcome}
          onInspect={onInspect}
          onToast={onToast}
          getAdminHeaders={getAdminHeaders}
          initialSubTab={activeTab === 'CAMPAIGNS' ? 'CAMPAIGNS' : 'CONTENT'}
          prefillSubmission={prefillSubmission}
          onClearPrefill={() => setPrefillSubmission(null)}
          onCallPublishedFromSubmission={() => {
            setActiveTab('SUBMISSIONS');
            void fetchQueue(statusFilter, page);
          }}
        />
      )}
    </div>
  );
};

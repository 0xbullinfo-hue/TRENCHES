'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Link2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  COMIC_CARD_TITLES,
  createDraftEpisodeTemplate,
  evaluateEpisodeApprovalReadiness,
  type ExperimentEpisode,
  type NarrativeOutcome,
} from '@/lib/experiments/comics';
import type {
  AdminCallSummary,
  AdminExperimentItemView,
} from '@/server/experiments-admin';

export interface AdminExperimentsWorkspaceProps {
  initialExperiments: AdminExperimentItemView[];
  availableCalls: AdminCallSummary[];
  registryAvailable: boolean;
  storeAvailable: boolean;
  storeError: string | null;
}

const NARRATIVE_OPTIONS: Array<{ value: NarrativeOutcome; label: string }> = [
  { value: 'ONGOING', label: 'ONGOING (for OPEN / partial live calls)' },
  { value: 'CLOSED_PROFIT', label: 'CLOSED_PROFIT (for Closed in profit)' },
  { value: 'CLOSED_LOSS', label: 'CLOSED_LOSS (for Closed at a loss)' },
  { value: 'INVALIDATED', label: 'INVALIDATED (for Invalidated call)' },
  { value: 'CLOSED_OTHER', label: 'CLOSED_OTHER (for Closed — outcome not recorded)' },
];

export const AdminExperimentsWorkspace: React.FC<AdminExperimentsWorkspaceProps> = ({
  initialExperiments,
  availableCalls,
  registryAvailable,
  storeAvailable,
  storeError,
}) => {
  const [experiments, setExperiments] = useState<AdminExperimentItemView[]>(initialExperiments);
  const [selectedSlug, setSelectedSlug] = useState<string>(initialExperiments[0]?.slug ?? 'exp01');
  const [activeCardIndex, setActiveCardIndex] = useState<1 | 2 | 3 | 4>(1);
  const [linkSelection, setLinkSelection] = useState<string>(
    initialExperiments[0]?.linkedCallId ?? ''
  );
  const [draftEpisode, setDraftEpisode] = useState<ExperimentEpisode | null>(
    initialExperiments[0]?.episode ?? null
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    errors?: string[];
  } | null>(null);

  const currentExp = useMemo(
    () => experiments.find((e) => e.slug === selectedSlug) ?? experiments[0],
    [experiments, selectedSlug]
  );

  const allEpisodesForCollection = useMemo(() => {
    const map = new Map<string, ExperimentEpisode>();
    for (const item of experiments) {
      if (item.episode) map.set(item.slug, item.episode);
    }
    if (draftEpisode && currentExp) {
      map.set(currentExp.slug, draftEpisode);
    }
    return Array.from(map.values());
  }, [experiments, draftEpisode, currentExp]);

  const liveReadiness = useMemo(() => {
    if (!draftEpisode || !currentExp) return null;
    return evaluateEpisodeApprovalReadiness(
      draftEpisode,
      currentExp.record,
      allEpisodesForCollection
    );
  }, [draftEpisode, currentExp, allEpisodesForCollection]);

  const handleSelectExperiment = (item: AdminExperimentItemView) => {
    setSelectedSlug(item.slug);
    setLinkSelection(item.linkedCallId ?? '');
    setDraftEpisode(item.episode ? structuredClone(item.episode) : null);
    setActiveCardIndex(1);
    setFeedback(null);
  };

  const applyServerExperimentUpdate = (updated: AdminExperimentItemView | null) => {
    if (!updated) return;
    setExperiments((prev) => prev.map((e) => (e.slug === updated.slug ? updated : e)));
    setLinkSelection(updated.linkedCallId ?? '');
    setDraftEpisode(updated.episode ? structuredClone(updated.episode) : null);
  };

  const runMutation = async (
    action: 'link_call' | 'save_draft' | 'submit_review' | 'approve' | 'revoke_approval',
    extraBody: Record<string, unknown> = {}
  ) => {
    if (!currentExp) return;
    setBusyAction(action);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/experiments/${currentExp.slug}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extraBody }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        experiment?: AdminExperimentItemView;
        message?: string;
        errors?: string[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: 'error',
          message: json.message || json.error || `Action failed (${res.status})`,
          errors: Array.isArray(json.errors) ? json.errors : undefined,
        });
        return;
      }
      applyServerExperimentUpdate(json.experiment ?? null);
      const verb =
        action === 'link_call'
          ? 'Call link updated'
          : action === 'save_draft'
            ? 'Episode saved as DRAFT'
            : action === 'submit_review'
              ? 'Episode submitted for review'
              : action === 'approve'
                ? 'Episode approved & published'
                : 'Approval revoked';
      setFeedback({ type: 'success', message: `${currentExp.code}: ${verb}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: (err as Error).message || 'Network error while saving experiment.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const updateEpisodeField = (updater: (ep: ExperimentEpisode) => ExperimentEpisode) => {
    setDraftEpisode((prev) => {
      if (!prev) return prev;
      return updater(prev);
    });
  };

  const activeCard =
    draftEpisode?.cards.find((c) => c.index === activeCardIndex) ?? draftEpisode?.cards[0] ?? null;

  return (
    <div className="max-w-[1360px] mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-6 text-text-primary">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-default">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-badge bg-mint-900/40 text-mint-300 border border-mint-700 uppercase tracking-[0.05em]">
              Admin Area
            </span>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 text-2xs font-mono text-text-secondary hover:text-mint-400"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Back to Dashboard</span>
            </Link>
          </div>
          <h1 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight">
            Experiments &amp; 16-Panel Comic Publishing
          </h1>
          <p className="font-sans text-sm text-text-secondary">
            Link experiments to verified Admin calls, author four sequential 4-panel cards, audit factual alignment, and approve episodes before publication.
          </p>
        </div>

        <Link
          href={currentExp ? `/experiments/${currentExp.slug}` : '/experiments'}
          className="h-10 px-4 rounded-input bg-graphite-850 hover:bg-elevated border border-default text-text-primary font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 self-start tl-focus-ring"
        >
          <span>View Public Page</span>
          <ArrowUpRight className="w-3.5 h-3.5 text-mint-400" />
        </Link>
      </div>

      {!storeAvailable ? (
        <div
          role="alert"
          className="rounded-card bg-red-950/40 border border-red-700/60 p-4 text-xs text-red-200 flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{storeError || 'Experiments persistence store is unavailable.'}</span>
        </div>
      ) : null}

      {!registryAvailable ? (
        <div
          role="status"
          className="rounded-card bg-amber-950/35 border border-amber-700/50 p-4 text-xs text-amber-200 flex items-center gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
          <span>Calls registry is currently unreachable. Call linking and factual audits will fail closed until it recovers.</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: 50 Experiment Slots */}
        <aside
          aria-label="Experiment slots"
          className="lg:col-span-4 rounded-card bg-surface border border-default p-4 space-y-3 max-h-[780px] overflow-y-auto"
        >
          <div className="flex items-center justify-between pb-2 border-b border-default">
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-text-secondary">
              EXP01–EXP50 Registry
            </h2>
            <span className="font-mono text-[11px] text-text-secondary">50 Slots</span>
          </div>

          <ul className="space-y-1.5">
            {experiments.map((item) => {
              const selected = item.slug === currentExp?.slug;
              const epStatus = item.episode ? item.episode.reviewStatus : 'NONE';
              return (
                <li key={item.slug}>
                  <button
                    type="button"
                    data-testid={`admin-exp-select-${item.slug}`}
                    onClick={() => handleSelectExperiment(item)}
                    className={`w-full text-left px-3 py-2.5 rounded-input border transition-colors flex items-center justify-between gap-2 tl-focus-ring ${
                      selected
                        ? 'bg-mint-900/35 border-mint-500 text-text-primary'
                        : 'bg-graphite-850/70 border-default hover:border-accent/60 text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-text-primary">
                          {item.code}
                        </span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-canvas border border-default uppercase">
                          {item.status}
                        </span>
                      </div>
                      <p className="font-sans text-xs truncate mt-0.5">{item.title}</p>
                    </div>
                    <span className="font-mono text-[10px] uppercase shrink-0 text-text-secondary">
                      Comic: {epStatus}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Right column: Linker + Comic Episode Editor */}
        {currentExp ? (
          <div className="lg:col-span-8 space-y-6">
            {feedback ? (
              <div
                role="status"
                data-testid="admin-exp-feedback"
                className={`rounded-card border p-4 text-xs space-y-1.5 ${
                  feedback.type === 'success'
                    ? 'bg-mint-950/40 border-mint-600/60 text-mint-200'
                    : 'bg-red-950/40 border-red-700/60 text-red-200'
                }`}
              >
                <p className="font-bold">{feedback.message}</p>
                {feedback.errors && feedback.errors.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-0.5">
                    {feedback.errors.map((errMsg, idx) => (
                      <li key={`fb-err-${idx}`}>{errMsg}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {/* 1. Link Experiment to Factual Call Record */}
            <section
              aria-labelledby="link-call-heading"
              className="rounded-card bg-surface border border-default p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-mint-400" />
                  <h2
                    id="link-call-heading"
                    className="font-sans text-base font-extrabold uppercase tracking-tight"
                  >
                    1. Factual Call Link — {currentExp.code}
                  </h2>
                </div>
                <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded bg-canvas border border-default">
                  Record: {currentExp.record.kind}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <label className="flex-1 block">
                  <span className="sr-only">Linked Admin Call Record</span>
                  <select
                    data-testid="admin-exp-call-select"
                    value={linkSelection}
                    onChange={(e) => setLinkSelection(e.target.value)}
                    className="w-full h-10 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary tl-focus-ring"
                  >
                    <option value="">— Unlinked (no factual call attached) —</option>
                    {availableCalls.map((call) => (
                      <option key={call.id} value={call.id}>
                        {call.name} (${call.ticker} · {call.chain} · {call.status}
                        {call.outcome ? ` / ${call.outcome}` : ''} · {call.publishStatus})
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  data-testid="admin-exp-save-link"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void runMutation('link_call', {
                      linkedCallId: linkSelection.trim() ? linkSelection.trim() : null,
                    })
                  }
                  className="h-10 px-4 rounded-input bg-mint-600 hover:bg-mint-500 text-canvas font-mono text-xs font-bold uppercase tracking-wider disabled:opacity-50 tl-focus-ring"
                >
                  {busyAction === 'link_call' ? 'Saving…' : 'Save Call Link'}
                </button>
              </div>

              {currentExp.record.kind === 'RESOLVED' ? (
                <div className="rounded-input bg-graphite-850 border border-default p-3 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                  <div>
                    <div className="text-text-secondary text-[10px] uppercase">Token</div>
                    <div className="font-bold truncate">
                      {currentExp.record.data.name} (${currentExp.record.data.ticker})
                    </div>
                  </div>
                  <div>
                    <div className="text-text-secondary text-[10px] uppercase">Chain</div>
                    <div className="font-bold">{currentExp.record.data.chain}</div>
                  </div>
                  <div>
                    <div className="text-text-secondary text-[10px] uppercase">Entry MCap</div>
                    <div className="font-bold">
                      {currentExp.record.data.entryMarketCap ?? 'Not recorded'}
                    </div>
                  </div>
                  <div>
                    <div className="text-text-secondary text-[10px] uppercase">Authoritative Outcome</div>
                    <div className="font-bold text-mint-400">{currentExp.record.outcome.label}</div>
                  </div>
                </div>
              ) : (
                <p className="font-sans text-xs text-text-secondary">
                  {currentExp.record.kind === 'NOT_LINKED'
                    ? 'No call linked yet. Link a published factual call record before approving an episode.'
                    : currentExp.record.kind === 'NOT_PUBLISHED'
                      ? 'Linked call is missing, unpublished (DRAFT/ARCHIVED), or held for pre-launch.'
                      : 'Linked record is currently unavailable.'}
                </p>
              )}
            </section>

            {/* 2. Protagonist, Cover & 16-Panel Comic Workflow */}
            <section
              aria-labelledby="comic-workflow-heading"
              className="rounded-card bg-surface border border-default p-5 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-mint-400" />
                  <h2
                    id="comic-workflow-heading"
                    className="font-sans text-base font-extrabold uppercase tracking-tight"
                  >
                    2. Protagonist &amp; 16-Panel Comic Episode
                  </h2>
                </div>

                {!draftEpisode ? (
                  <button
                    type="button"
                    data-testid="admin-exp-init-episode"
                    onClick={() => setDraftEpisode(createDraftEpisodeTemplate(currentExp.slug))}
                    className="h-9 px-3.5 rounded-input bg-mint-600 hover:bg-mint-500 text-canvas font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 tl-focus-ring"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create 16-Panel Draft</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] uppercase px-2.5 py-1 rounded bg-canvas border border-default">
                      Status: {draftEpisode.reviewStatus}
                    </span>
                    {draftEpisode.reviewStatus === 'APPROVED' ? (
                      <button
                        type="button"
                        data-testid="admin-exp-revoke"
                        disabled={busyAction !== null}
                        onClick={() => void runMutation('revoke_approval')}
                        className="h-8 px-3 rounded-input bg-red-950/60 hover:bg-red-900/70 border border-red-700/60 text-red-200 font-mono text-[11px] font-bold uppercase"
                      >
                        Revoke Approval
                      </button>
                    ) : null}
                  </div>
                )}
              </div>

              {!draftEpisode ? (
                <div className="rounded-input border border-dashed border-default p-6 text-center space-y-1.5">
                  <Lock className="w-5 h-5 mx-auto text-text-secondary" />
                  <p className="font-sans text-sm font-semibold">No comic episode created for {currentExp.code}</p>
                  <p className="font-sans text-xs text-text-secondary">
                    Click &ldquo;Create 16-Panel Draft&rdquo; to initialize the unique protagonist and four sequential 4-panel cards.
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Episode Metadata */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] uppercase text-text-secondary">Episode Title</span>
                      <input
                        type="text"
                        value={draftEpisode.episodeTitle}
                        onChange={(e) =>
                          updateEpisodeField((ep) => ({ ...ep, episodeTitle: e.target.value }))
                        }
                        className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] uppercase text-text-secondary">Narrative Outcome</span>
                      <select
                        value={draftEpisode.narrativeOutcome}
                        onChange={(e) =>
                          updateEpisodeField((ep) => ({
                            ...ep,
                            narrativeOutcome: e.target.value as NarrativeOutcome,
                          }))
                        }
                        className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                      >
                        {NARRATIVE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] uppercase text-text-secondary">
                        Cover Image Path (`/images/experiments/...`)
                      </span>
                      <input
                        type="text"
                        value={draftEpisode.cover.imageSrc}
                        onChange={(e) =>
                          updateEpisodeField((ep) => ({
                            ...ep,
                            cover: { ...ep.cover, imageSrc: e.target.value },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-input bg-canvas border border-default font-mono text-xs text-text-primary"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-mono text-[10px] uppercase text-text-secondary">Cover Alt Text</span>
                      <input
                        type="text"
                        value={draftEpisode.cover.alt}
                        onChange={(e) =>
                          updateEpisodeField((ep) => ({
                            ...ep,
                            cover: { ...ep.cover, alt: e.target.value },
                          }))
                        }
                        className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                      />
                    </label>
                  </div>

                  {/* Unique Protagonist Definition */}
                  <div className="rounded-input bg-graphite-850 border border-default p-4 space-y-3">
                    <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-mint-400">
                      Unique Protagonist Identity
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">Character ID (unique)</span>
                        <input
                          type="text"
                          value={draftEpisode.character.id}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              character: { ...ep.character, id: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default font-mono text-xs text-text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">Character Name (unique)</span>
                        <input
                          type="text"
                          value={draftEpisode.character.name}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              character: { ...ep.character, name: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">Appearance</span>
                        <input
                          type="text"
                          value={draftEpisode.character.appearance}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              character: { ...ep.character, appearance: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">Personality</span>
                        <input
                          type="text"
                          value={draftEpisode.character.personality}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              character: { ...ep.character, personality: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                        />
                      </label>
                      <label className="space-y-1 sm:col-span-2">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">Motivation</span>
                        <input
                          type="text"
                          value={draftEpisode.character.motivation}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              character: { ...ep.character, motivation: e.target.value },
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">
                          Distinctive Features (comma-separated)
                        </span>
                        <input
                          type="text"
                          value={draftEpisode.character.distinctiveFeatures.join(', ')}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              character: {
                                ...ep.character,
                                distinctiveFeatures: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="font-mono text-[10px] uppercase text-text-secondary">
                          Cameo Character IDs (comma-separated)
                        </span>
                        <input
                          type="text"
                          value={(draftEpisode.cameoCharacterIds ?? []).join(', ')}
                          onChange={(e) =>
                            updateEpisodeField((ep) => ({
                              ...ep,
                              cameoCharacterIds: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            }))
                          }
                          className="w-full h-9 px-3 rounded-input bg-canvas border border-default font-mono text-xs text-text-primary"
                        />
                      </label>
                    </div>
                  </div>

                  {/* 4 Sequential Cards Selector */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Comic cards">
                      {COMIC_CARD_TITLES.map((title, idx) => {
                        const cardNum = (idx + 1) as 1 | 2 | 3 | 4;
                        const active = activeCardIndex === cardNum;
                        return (
                          <button
                            key={title}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setActiveCardIndex(cardNum)}
                            className={`h-9 px-3 rounded-input border font-mono text-[11px] font-bold uppercase transition-colors ${
                              active
                                ? 'bg-mint-600 border-mint-500 text-canvas'
                                : 'bg-canvas border-default text-text-secondary hover:text-text-primary'
                            }`}
                          >
                            0{cardNum} — {title}
                          </button>
                        );
                      })}
                    </div>

                    {activeCard ? (
                      <div className="space-y-4">
                        {activeCard.panels.map((panel, pIdx) => (
                          <div
                            key={`panel-editor-${panel.number}`}
                            className="rounded-input bg-graphite-850 border border-default p-4 space-y-3"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-bold uppercase text-mint-400">
                                Panel {panel.number}
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                              <label className="space-y-1">
                                <span className="font-mono text-[10px] uppercase text-text-secondary">
                                  Image Path (`/images/experiments/...`)
                                </span>
                                <input
                                  type="text"
                                  value={panel.imageSrc}
                                  onChange={(e) =>
                                    updateEpisodeField((ep) => ({
                                      ...ep,
                                      cards: ep.cards.map((c) =>
                                        c.index === activeCard.index
                                          ? {
                                              ...c,
                                              panels: c.panels.map((p, idx2) =>
                                                idx2 === pIdx ? { ...p, imageSrc: e.target.value } : p
                                              ),
                                            }
                                          : c
                                      ),
                                    }))
                                  }
                                  className="w-full h-9 px-3 rounded-input bg-canvas border border-default font-mono text-xs text-text-primary"
                                />
                              </label>
                              <label className="space-y-1">
                                <span className="font-mono text-[10px] uppercase text-text-secondary">Panel Alt Text</span>
                                <input
                                  type="text"
                                  value={panel.alt}
                                  onChange={(e) =>
                                    updateEpisodeField((ep) => ({
                                      ...ep,
                                      cards: ep.cards.map((c) =>
                                        c.index === activeCard.index
                                          ? {
                                              ...c,
                                              panels: c.panels.map((p, idx2) =>
                                                idx2 === pIdx ? { ...p, alt: e.target.value } : p
                                              ),
                                            }
                                          : c
                                      ),
                                    }))
                                  }
                                  className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                                />
                              </label>
                              <label className="space-y-1 sm:col-span-2">
                                <span className="font-mono text-[10px] uppercase text-text-secondary">Panel Caption</span>
                                <input
                                  type="text"
                                  value={panel.caption ?? ''}
                                  onChange={(e) =>
                                    updateEpisodeField((ep) => ({
                                      ...ep,
                                      cards: ep.cards.map((c) =>
                                        c.index === activeCard.index
                                          ? {
                                              ...c,
                                              panels: c.panels.map((p, idx2) =>
                                                idx2 === pIdx ? { ...p, caption: e.target.value } : p
                                              ),
                                            }
                                          : c
                                      ),
                                    }))
                                  }
                                  className="w-full h-9 px-3 rounded-input bg-canvas border border-default text-sm text-text-primary"
                                />
                              </label>
                            </div>

                            {/* Panel Dialogue Lines */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-[10px] uppercase text-text-secondary">
                                  Dialogue Lines
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateEpisodeField((ep) => ({
                                      ...ep,
                                      cards: ep.cards.map((c) =>
                                        c.index === activeCard.index
                                          ? {
                                              ...c,
                                              panels: c.panels.map((p, idx2) =>
                                                idx2 === pIdx
                                                  ? {
                                                      ...p,
                                                      dialogue: [
                                                        ...(p.dialogue ?? []),
                                                        {
                                                          speaker: ep.character.name || 'Greg',
                                                          line: '',
                                                        },
                                                      ],
                                                    }
                                                  : p
                                              ),
                                            }
                                          : c
                                      ),
                                    }))
                                  }
                                  className="text-[11px] font-mono text-mint-400 hover:text-mint-300"
                                >
                                  + Add Line
                                </button>
                              </div>
                              {(panel.dialogue ?? []).map((lineItem, lineIdx) => (
                                <div key={`dlg-${panel.number}-${lineIdx}`} className="flex gap-2">
                                  <input
                                    type="text"
                                    placeholder="Speaker"
                                    value={lineItem.speaker}
                                    onChange={(e) =>
                                      updateEpisodeField((ep) => ({
                                        ...ep,
                                        cards: ep.cards.map((c) =>
                                          c.index === activeCard.index
                                            ? {
                                                ...c,
                                                panels: c.panels.map((p, idx2) =>
                                                  idx2 === pIdx
                                                    ? {
                                                        ...p,
                                                        dialogue: (p.dialogue ?? []).map((d, di) =>
                                                          di === lineIdx ? { ...d, speaker: e.target.value } : d
                                                        ),
                                                      }
                                                    : p
                                                ),
                                              }
                                            : c
                                        ),
                                      }))
                                    }
                                    className="w-36 h-8 px-2.5 rounded-input bg-canvas border border-default text-xs text-text-primary"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Dialogue line"
                                    value={lineItem.line}
                                    onChange={(e) =>
                                      updateEpisodeField((ep) => ({
                                        ...ep,
                                        cards: ep.cards.map((c) =>
                                          c.index === activeCard.index
                                            ? {
                                                ...c,
                                                panels: c.panels.map((p, idx2) =>
                                                  idx2 === pIdx
                                                    ? {
                                                        ...p,
                                                        dialogue: (p.dialogue ?? []).map((d, di) =>
                                                          di === lineIdx ? { ...d, line: e.target.value } : d
                                                        ),
                                                      }
                                                    : p
                                                ),
                                              }
                                            : c
                                        ),
                                      }))
                                    }
                                    className="flex-1 h-8 px-2.5 rounded-input bg-canvas border border-default text-xs text-text-primary"
                                  />
                                  <button
                                    type="button"
                                    aria-label="Remove line"
                                    onClick={() =>
                                      updateEpisodeField((ep) => ({
                                        ...ep,
                                        cards: ep.cards.map((c) =>
                                          c.index === activeCard.index
                                            ? {
                                                ...c,
                                                panels: c.panels.map((p, idx2) =>
                                                  idx2 === pIdx
                                                    ? {
                                                        ...p,
                                                        dialogue: (p.dialogue ?? []).filter(
                                                          (_, di) => di !== lineIdx
                                                        ),
                                                      }
                                                    : p
                                                ),
                                              }
                                            : c
                                        ),
                                      }))
                                    }
                                    className="w-8 h-8 rounded-input bg-canvas border border-default text-text-secondary hover:text-red-400 inline-flex items-center justify-center"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {/* Live Validation Gate Checklist */}
                  {liveReadiness ? (
                    <div className="rounded-input bg-canvas border border-default p-4 space-y-2.5">
                      <div className="flex items-center gap-2">
                        {liveReadiness.canApprove ? (
                          <CheckCircle2 className="w-4 h-4 text-mint-400" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-amber-400" />
                        )}
                        <span className="font-mono text-xs font-bold uppercase">
                          Pre-Approval Audit Checklist
                        </span>
                      </div>
                      {liveReadiness.allErrors.length === 0 ? (
                        <p className="font-sans text-xs text-mint-300">
                          Structure (4 cards × 16 panels), continuity, character uniqueness, and factual outcome alignment pass. Server approval will also verify all image assets exist under public/.
                        </p>
                      ) : (
                        <ul className="list-disc pl-5 space-y-1 font-sans text-xs text-amber-200 max-h-40 overflow-y-auto">
                          {liveReadiness.allErrors.slice(0, 12).map((err, i) => (
                            <li key={`audit-err-${i}`}>{err}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-default">
                    <button
                      type="button"
                      data-testid="admin-exp-save-draft"
                      disabled={busyAction !== null}
                      onClick={() => void runMutation('save_draft', { episode: draftEpisode })}
                      className="h-10 px-4 rounded-input bg-graphite-850 hover:bg-elevated border border-default text-text-primary font-mono text-xs font-bold uppercase disabled:opacity-50 tl-focus-ring"
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      data-testid="admin-exp-submit-review"
                      disabled={busyAction !== null}
                      onClick={() => void runMutation('submit_review', { episode: draftEpisode })}
                      className="h-10 px-4 rounded-input bg-amber-600 hover:bg-amber-500 text-canvas font-mono text-xs font-bold uppercase disabled:opacity-50 tl-focus-ring"
                    >
                      Submit for Review
                    </button>
                    <button
                      type="button"
                      data-testid="admin-exp-approve"
                      disabled={busyAction !== null || !(liveReadiness?.canApprove ?? false)}
                      onClick={() => void runMutation('approve', { episode: draftEpisode })}
                      className="h-10 px-4 rounded-input bg-mint-600 hover:bg-mint-500 text-canvas font-mono text-xs font-bold uppercase disabled:opacity-45 tl-focus-ring"
                    >
                      Approve &amp; Publish
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
};

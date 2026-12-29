'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type {
  AlphaCategory,
  AlphaItem,
  Campaign,
  Chain,
  PublicationStatus,
  PublishingDestination,
} from '@/lib/types';
import type { CreateCallPayload } from '@/context/GenesisContext';
import { Button } from '@/components/ui/Button';
import { AlphaCallCard } from '@/components/dashboard/AlphaCallCard';
import { AdminCampaignManager } from './AdminCampaignManager';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  FileEdit,
  FileText,
  Flame,
  Layers,
  Pencil,
  Pin,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

type AdminSubTab = 'CONTENT' | 'EDITOR' | 'CAMPAIGNS';
type ContentStatusFilter = 'ALL' | PublicationStatus;
type DestinationFilter = 'ALL' | 'ALPHA' | 'MAX_ALPHA' | 'DUAL';

const CHAINS: Chain[] = ['SOL', 'BSC', 'ETH', 'BASE', 'ROBIN', 'AVAX'];
const CATEGORIES: AlphaCategory[] = ['NEW', 'MOVERS', 'AI_AGENT', 'HOLDER_REWARDS', 'STEALTH', 'CHARITY'];

export interface SubmissionEditorPrefill {
  id: string;
  submissionCode: string;
  chain: Chain;
  ca: string;
  ticker: string;
  note?: string;
}

interface AdminWorkspaceProps {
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
  getAdminHeaders?: (method: string, path: string, body: string) => Promise<Record<string, string>>;
  initialSubTab?: AdminSubTab;
  prefillSubmission?: SubmissionEditorPrefill | null;
  onClearPrefill?: () => void;
  onCallPublishedFromSubmission?: (submissionId: string) => void;
}

function getItemDestinations(item: AlphaItem): PublishingDestination[] {
  if (Array.isArray(item.destinations) && item.destinations.length > 0) {
    return item.destinations;
  }
  if (item.callType === 'MAX_ALPHA' || item.isMaxAlpha) return ['MAX_ALPHA'];
  if (item.callType === 'ALPHA') return ['ALPHA'];
  return [];
}

function getItemPublishStatus(item: AlphaItem): PublicationStatus {
  if (item.publishStatus === 'DRAFT' || item.publishStatus === 'ARCHIVED') {
    return item.publishStatus;
  }
  return 'PUBLISHED';
}

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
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
  initialSubTab,
  prefillSubmission,
  onClearPrefill,
  onCallPublishedFromSubmission,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>(initialSubTab ?? 'CONTENT');
  const [statusFilter, setStatusFilter] = useState<ContentStatusFilter>('PUBLISHED');
  const [destFilter, setDestFilter] = useState<DestinationFilter>('ALL');
  const [chainFilter, setChainFilter] = useState<Chain | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  // Editor form state
  const [editingCall, setEditingCall] = useState<AlphaItem | null>(null);
  const [formCa, setFormCa] = useState('');
  const [formName, setFormName] = useState('');
  const [formTicker, setFormTicker] = useState('');
  const [formLogoUrl, setFormLogoUrl] = useState('');
  const [formChain, setFormChain] = useState<Chain>('SOL');
  const [formCategory, setFormCategory] = useState<AlphaCategory>('NEW');
  const [formCaller, setFormCaller] = useState('@TrenchLabsAdmin');
  const [formCurrentMc, setFormCurrentMc] = useState('$250K');
  const [formEntryMc, setFormEntryMc] = useState('$250K');
  const [formRiskLevel, setFormRiskLevel] = useState<number>(3);
  const [formStopLoss, setFormStopLoss] = useState('-25% SL');
  const [formTakeProfits, setFormTakeProfits] = useState('2x, 5x, 10x');
  const [formPinned, setFormPinned] = useState(true);
  const [formDestinations, setFormDestinations] = useState<PublishingDestination[]>(['ALPHA']);
  const [formSummary, setFormSummary] = useState('');
  const [formSerialTag, setFormSerialTag] = useState('');
  const [formSourceSubmissionId, setFormSourceSubmissionId] = useState<string | null>(null);
  const [formSourceSubmissionCode, setFormSourceSubmissionCode] = useState<string | null>(null);
  const [fetchingDex, setFetchingDex] = useState(false);
  const [submittingMode, setSubmittingMode] = useState<'DRAFT' | 'PUBLISHED' | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialSubTab) return;
    const t = setTimeout(() => setSubTab(initialSubTab), 0);
    return () => clearTimeout(t);
  }, [initialSubTab]);

  useEffect(() => {
    if (!prefillSubmission) return;
    const t = setTimeout(() => {
      setEditingCall(null);
      setFormChain(prefillSubmission.chain);
      setFormCa(prefillSubmission.ca);
      setFormTicker(prefillSubmission.ticker);
      setFormName(prefillSubmission.ticker);
      setFormSummary(prefillSubmission.note || '');
      setFormSourceSubmissionId(prefillSubmission.id);
      setFormSourceSubmissionCode(prefillSubmission.submissionCode);
      setValidationError(null);
      setSubTab('EDITOR');
    }, 0);
    return () => clearTimeout(t);
  }, [prefillSubmission]);

  const nextSerialTag = `EXP${String(items.length + 1).padStart(2, '0')}`;

  // Counts for Overview KPIs & status filter tabs
  const counts = useMemo(() => {
    let published = 0;
    let drafts = 0;
    let archived = 0;
    let alphaDest = 0;
    let maxAlphaDest = 0;
    let dualDest = 0;
    for (const item of items) {
      const ps = getItemPublishStatus(item);
      if (ps === 'DRAFT') drafts += 1;
      else if (ps === 'ARCHIVED') archived += 1;
      else published += 1;

      const dests = getItemDestinations(item);
      const hasAlpha = dests.includes('ALPHA');
      const hasMax = dests.includes('MAX_ALPHA');
      if (hasAlpha && hasMax) dualDest += 1;
      else if (hasMax) maxAlphaDest += 1;
      else if (hasAlpha) alphaDest += 1;
    }
    return {
      total: items.length,
      published,
      drafts,
      archived,
      alphaDest,
      maxAlphaDest,
      dualDest,
      activeRaids: campaigns.filter((c) => c.status === 'ACTIVE').length,
    };
  }, [items, campaigns]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const ps = getItemPublishStatus(item);
      if (statusFilter !== 'ALL' && ps !== statusFilter) return false;
      if (chainFilter !== 'ALL' && item.chain !== chainFilter) return false;

      const dests = getItemDestinations(item);
      const hasAlpha = dests.includes('ALPHA');
      const hasMax = dests.includes('MAX_ALPHA');
      if (destFilter === 'ALPHA' && !hasAlpha) return false;
      if (destFilter === 'MAX_ALPHA' && !hasMax) return false;
      if (destFilter === 'DUAL' && !(hasAlpha && hasMax)) return false;

      if (q) {
        const hit =
          item.name.toLowerCase().includes(q) ||
          item.ticker.toLowerCase().includes(q) ||
          (item.ca?.toLowerCase().includes(q) ?? false) ||
          item.caller.toLowerCase().includes(q) ||
          (item.serialTag?.toLowerCase().includes(q) ?? false);
        if (!hit) return false;
      }
      return true;
    });
  }, [items, statusFilter, chainFilter, destFilter, searchQuery]);

  const toggleDestination = (dest: PublishingDestination) => {
    setFormDestinations((prev) => {
      if (prev.includes(dest)) {
        // Require at least one destination selected
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== dest);
      }
      return [...prev, dest];
    });
  };

  const resetForm = () => {
    setEditingCall(null);
    setFormCa('');
    setFormLogoUrl('');
    setFormName('');
    setFormTicker('');
    setFormChain('SOL');
    setFormCategory('NEW');
    setFormCaller('@TrenchLabsAdmin');
    setFormCurrentMc('$250K');
    setFormEntryMc('$250K');
    setFormRiskLevel(3);
    setFormStopLoss('-25% SL');
    setFormTakeProfits('2x, 5x, 10x');
    setFormPinned(true);
    setFormDestinations(['ALPHA']);
    setFormSummary('');
    setFormSerialTag('');
    setFormSourceSubmissionId(null);
    setFormSourceSubmissionCode(null);
    setValidationError(null);
    onClearPrefill?.();
  };

  const handleOpenNewEditor = () => {
    resetForm();
    setSubTab('EDITOR');
  };

  const handleStartEdit = (call: AlphaItem) => {
    setEditingCall(call);
    setFormCa(call.ca || '');
    setFormName(call.name);
    setFormTicker(call.ticker);
    setFormLogoUrl(call.logoUrl || '');
    setFormChain(call.chain);
    setFormCategory(call.category || 'NEW');
    setFormCaller(call.caller || '@TrenchLabsAdmin');
    setFormCurrentMc(call.marketCap && call.marketCap !== '—' ? call.marketCap : '$250K');
    setFormEntryMc(call.entryMarketCap && call.entryMarketCap !== '—' ? call.entryMarketCap : '$250K');
    setFormRiskLevel(call.risk || 3);
    setFormStopLoss(call.stopLoss || '-25% SL');
    setFormTakeProfits(
      call.takeProfits && call.takeProfits.length > 0
        ? call.takeProfits.map((tp) => `${tp.multiple}x`).join(', ')
        : '2x, 5x, 10x'
    );
    setFormPinned(Boolean(call.pinned));
    const dests = getItemDestinations(call);
    setFormDestinations(dests.length > 0 ? dests : ['ALPHA']);
    setFormSummary(call.summary || '');
    setFormSerialTag(call.serialTag || '');
    setValidationError(null);
    setSubTab('EDITOR');
    onToast(`Loaded ${call.ticker} into editor`);
  };

  const handleAutoFillDexScreener = async () => {
    const cleanCa = formCa.trim();
    if (!cleanCa) {
      setValidationError('Paste a Contract Address (CA) first to auto-fill.');
      return;
    }
    setValidationError(null);
    setFetchingDex(true);
    try {
      const res = await fetch(
        `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(cleanCa)}`
      );
      if (!res.ok) {
        onToast(
          res.status === 429
            ? 'DexScreener rate limit reached. Try again shortly.'
            : 'Could not fetch live DexScreener telemetry. Enter fields manually.',
          'error'
        );
        return;
      }
      const data = await res.json();
      const pair = data?.pairs?.[0];
      if (!pair) {
        onToast('No active DEX pair found for this contract address.', 'error');
        return;
      }
      if (pair.baseToken?.name) setFormName(pair.baseToken.name);
      if (pair.baseToken?.symbol) setFormTicker(`$${pair.baseToken.symbol}`);
      if (pair.info?.imageUrl) setFormLogoUrl(pair.info.imageUrl);
      const chainId = String(pair.chainId || '').toLowerCase();
      if (chainId.includes('sol')) setFormChain('SOL');
      else if (chainId.includes('bsc')) setFormChain('BSC');
      else if (chainId.includes('eth')) setFormChain('ETH');
      else if (chainId.includes('base')) setFormChain('BASE');
      else if (chainId.includes('avax') || chainId.includes('avalanche')) setFormChain('AVAX');
      else if (chainId.includes('robin')) setFormChain('ROBIN');

      const mc = Number(pair.marketCap || pair.fdv || 0);
      if (mc > 0) {
        const formatted =
          mc >= 1_000_000
            ? `$${(mc / 1_000_000).toFixed(2)}M`
            : `$${(mc / 1_000).toFixed(1)}K`;
        setFormCurrentMc(formatted);
        if (!editingCall) {
          setFormEntryMc(formatted);
        }
      }
      onToast(`Auto-filled telemetry for ${pair.baseToken?.symbol || cleanCa}`);
    } catch {
      onToast('Network error connecting to DexScreener. Enter fields manually.', 'error');
    } finally {
      setFetchingDex(false);
    }
  };

  const handleSubmitForm = async (targetStatus: 'DRAFT' | 'PUBLISHED') => {
    setValidationError(null);
    if (!formCa.trim() || !formName.trim() || !formTicker.trim()) {
      setValidationError('Contract Address (CA), Token Name, and Ticker are required.');
      return;
    }
    const cleanSl = formStopLoss.trim();
    if (cleanSl.startsWith('+') || /^\+?\d+%\s*TP/i.test(cleanSl)) {
      setValidationError('Stop loss cannot be a positive percentage target.');
      return;
    }
    if (formDestinations.length === 0) {
      setValidationError('Select at least one publishing destination.');
      return;
    }

    const includesMax = formDestinations.includes('MAX_ALPHA');
    const derivedCallType = includesMax ? 'MAX_ALPHA' : 'ALPHA';
    const derivedMinTier = includesMax ? 'PRO' : 'LAB_MEMBER';

    setSubmittingMode(targetStatus);
    if (editingCall) {
      const ok = await onUpdateCall(editingCall.id, {
        name: formName.trim(),
        ticker: formTicker.trim(),
        ca: formCa.trim(),
        chain: formChain,
        category: formCategory,
        caller: formCaller.trim() || '@TrenchLabsAdmin',
        serialTag: formSerialTag.trim() || undefined,
        marketCap: formCurrentMc.trim() || '$250K',
        entryMarketCap: formEntryMc.trim() || formCurrentMc.trim() || '$250K',
        risk: formRiskLevel,
        stopLoss: cleanSl || '-25% SL',
        takeProfitInput: formTakeProfits.trim() || '2x, 5x, 10x',
        pinned: formPinned,
        destinations: formDestinations,
        callType: derivedCallType,
        isMaxAlpha: includesMax,
        minTier: derivedMinTier,
        publishStatus: targetStatus,
        summary: formSummary.trim(),
        logoUrl: formLogoUrl.trim() || undefined,
      });
      setSubmittingMode(null);
      if (ok) {
        onToast(
          targetStatus === 'DRAFT'
            ? `Saved ${formTicker.toUpperCase()} updates to Drafts`
            : `Updated & published ${formTicker.toUpperCase()} (${formDestinations.join(' + ')})`
        );
        resetForm();
        setStatusFilter(targetStatus);
        setSubTab('CONTENT');
      } else {
        setValidationError(adminActionError || 'Update rejected. Ensure Master Admin wallet signature succeeded.');
      }
      return;
    }

    const publishedFromSubId = formSourceSubmissionId;
    const ok = await onCreateCall({
      name: formName.trim(),
      ticker: formTicker.trim(),
      ca: formCa.trim(),
      chain: formChain,
      category: formCategory,
      caller: formCaller.trim() || '@TrenchLabsAdmin',
      marketCap: formCurrentMc.trim() || '$250K',
      entryMarketCap: formEntryMc.trim() || formCurrentMc.trim() || '$250K',
      risk: formRiskLevel,
      stopLoss: cleanSl || '-25% SL',
      takeProfitInput: formTakeProfits.trim() || '2x, 5x, 10x',
      pinned: formPinned,
      destinations: formDestinations,
      callType: derivedCallType,
      isMaxAlpha: includesMax,
      minTier: derivedMinTier,
      publishStatus: targetStatus,
      summary: formSummary.trim(),
      serialTag: formSerialTag.trim() || nextSerialTag,
      logoUrl: formLogoUrl.trim() || undefined,
      ...(publishedFromSubId ? { sourceSubmissionId: publishedFromSubId } : {}),
    });
    setSubmittingMode(null);
    if (ok) {
      onToast(
        targetStatus === 'DRAFT'
          ? publishedFromSubId
            ? `Draft saved. Submission ${formSourceSubmissionCode || publishedFromSubId} remains shortlisted until publication.`
            : `Saved ${formTicker.toUpperCase()} to Drafts`
          : `Published ${formTicker.toUpperCase()} to ${formDestinations.join(' & ')}`
      );
      resetForm();
      setStatusFilter(targetStatus);
      setSubTab('CONTENT');
      if (publishedFromSubId && targetStatus === 'PUBLISHED') {
        onCallPublishedFromSubmission?.(publishedFromSubId);
      }
    } else {
      setValidationError(adminActionError || 'Publish rejected. Ensure Master Admin wallet signature succeeded.');
    }
  };

  const handleLifecycleChange = async (item: AlphaItem, nextStatus: PublicationStatus) => {
    setBusyRowId(item.id);
    const ok = await onUpdateCall(item.id, { publishStatus: nextStatus });
    setBusyRowId(null);
    if (ok) {
      onToast(
        nextStatus === 'PUBLISHED'
          ? `Published ${item.ticker}`
          : nextStatus === 'ARCHIVED'
          ? `Archived ${item.ticker}`
          : `Moved ${item.ticker} to Drafts`
      );
    } else {
      onToast(adminActionError || `Could not update status for ${item.ticker}`, 'error');
    }
  };

  const handleDeleteRow = async (item: AlphaItem) => {
    setBusyRowId(item.id);
    const ok = await onDeleteCall(item.id);
    setBusyRowId(null);
    setConfirmDeleteId(null);
    if (ok) {
      onToast(`Deleted ${item.ticker}`);
    } else {
      onToast(adminActionError || `Could not delete ${item.ticker}`, 'error');
    }
  };

  // Live Card Preview Model constructed strictly from form state
  const previewItem: AlphaItem = useMemo(() => {
    const cleanTicker = formTicker.trim()
      ? formTicker.trim().startsWith('$')
        ? formTicker.trim()
        : `$${formTicker.trim()}`
      : '$TOKEN';
    const isMax = formDestinations.includes('MAX_ALPHA');
    const parsedTps = formTakeProfits
      .split(/[,\s/]+/)
      .map((s) => parseFloat(s.replace(/x/i, '')))
      .filter((n) => Number.isFinite(n) && n > 0)
      .slice(0, 3)
      .map((m) => ({ label: `${m}x`, multiple: m, hit: false }));

    return {
      id: editingCall?.id || 'admin-preview',
      name: formName.trim() || 'Preview Token',
      ticker: cleanTicker,
      chain: formChain,
      quoteToken: 'SOL',
      status: 'LIVE',
      statusLabel: formPinned ? 'PRIORITY CALL' : 'LIVE CALL',
      category: formCategory,
      allocationLabel: 'Allocation',
      allocation: '15.0 SOL',
      endsAt: null,
      risk: Math.min(5, Math.max(1, formRiskLevel || 3)),
      riskRewardRatio: `Risk Lvl ${Math.min(5, Math.max(1, formRiskLevel || 3))}/5`,
      stopLoss: formStopLoss.trim() || '-25% SL',
      takeProfits: parsedTps.length > 0 ? parsedTps : [{ label: '2x', multiple: 2, hit: false }],
      pinned: formPinned,
      pinnedAt: formPinned ? new Date().toISOString() : null,
      entryMarketCap: formEntryMc.trim() || formCurrentMc.trim() || '$250K',
      entryMarketCapUsd: 250000,
      minTier: isMax ? 'PRO' : 'LAB_MEMBER',
      minTierLabel: isMax ? 'Pro Member' : 'Lab Member',
      minBalanceRequired: 1,
      locked: false,
      ca: formCa.trim() || 'So11111111111111111111111111111111111111112',
      links: [],
      summary:
        formSummary.trim() ||
        `Admin setup preview for ${formChain}. Enter thesis summary to describe the catalyst and invalidation.`,
      marketCap: formCurrentMc.trim() || '$250K',
      marketCapUsd: 250000,
      volume24h: '—',
      netInflow24h: '—',
      change24hPct: null,
      age: 'Preview',
      ageMinutes: 1,
      caller: formCaller.trim() || '@TrenchLabsAdmin',
      callerWinRate: '—',
      deployedVia: 'https://trenchlabshq.xyz',
      serialTag: formSerialTag.trim() || nextSerialTag,
      outcome: 'PENDING',
      callType: isMax ? 'MAX_ALPHA' : 'ALPHA',
      isMaxAlpha: isMax,
      destinations: formDestinations,
      logoUrl: formLogoUrl.trim() || undefined,
      sparkline: [],
      art: {
        bgFrom: 'var(--bg-elevated)',
        bgTo: 'var(--bg-canvas)',
        accent: 'var(--mint-400)',
        secondary: 'var(--mint-300)',
        motif: 'pill',
        badgeText: formPinned ? 'PINNED CALL' : formChain,
      },
    };
  }, [
    editingCall?.id,
    formCa,
    formCaller,
    formCategory,
    formChain,
    formCurrentMc,
    formDestinations,
    formEntryMc,
    formLogoUrl,
    formName,
    formPinned,
    formRiskLevel,
    formSerialTag,
    formStopLoss,
    formSummary,
    formTakeProfits,
    formTicker,
    nextSerialTag,
  ]);

  return (
    <div data-testid="admin-workspace" className="space-y-6">
      {/* 1. Publishing Overview Header Strip */}
      <div className="bg-surface border border-default rounded-card p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-default">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-10 h-10 rounded-input bg-graphite-850 flex items-center justify-center text-mint-400 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-sans text-base sm:text-lg font-black text-text-primary uppercase tracking-tight">
                  Publishing Overview
                </h3>
                <span className="px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                  MASTER ADMIN
                </span>
              </div>
              <p className="font-sans text-xs text-text-secondary mt-0.5">
                Centralized publishing, drafts, archive lifecycle, destinations, and Raid campaign verification.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/experiments"
              className="h-10 px-3.5 rounded-input bg-graphite-850 hover:bg-elevated border border-default hover:border-accent text-text-primary font-sans text-xs font-bold inline-flex items-center gap-1.5 transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
            >
              <BookOpen className="w-3.5 h-3.5 text-mint-400" />
              <span>Experiments &amp; Comics Admin</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-text-secondary" />
            </Link>
            <Link
              href="/admin/ledger"
              className="h-10 px-3.5 rounded-input bg-graphite-850 hover:bg-elevated border border-default hover:border-accent text-text-primary font-sans text-xs font-bold inline-flex items-center gap-1.5 transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
            >
              <BookOpen className="w-3.5 h-3.5 text-mint-400" />
              <span>Performance Ledger Admin</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-text-secondary" />
            </Link>
            <Button
              type="button"
              variant={subTab === 'CONTENT' ? 'primary' : 'secondary'}
              size="md"
              data-testid="admin-create-call-btn"
              onClick={handleOpenNewEditor}
              className="h-10 px-4 text-xs font-black uppercase gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Create Call</span>
            </Button>
          </div>
        </div>

        {/* 4 Overview Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
          <div className="p-3.5 rounded-input bg-graphite-850 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-text-secondary flex items-center justify-between">
              <span>Published Calls</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-mint-400" />
            </div>
            <div className="text-xl font-black text-text-primary tnum">{counts.published}</div>
            <div className="text-[11px] text-text-tertiary tnum">
              {counts.alphaDest} Alpha &bull; {counts.maxAlphaDest} Max &bull; {counts.dualDest} Dual
            </div>
          </div>

          <div className="p-3.5 rounded-input bg-graphite-850 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-text-secondary flex items-center justify-between">
              <span>Drafts</span>
              <FileEdit className="w-3.5 h-3.5 text-status-warning" />
            </div>
            <div className="text-xl font-black text-status-warning tnum">{counts.drafts}</div>
            <div className="text-[11px] text-text-tertiary">Not visible on member feeds</div>
          </div>

          <div className="p-3.5 rounded-input bg-graphite-850 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-text-secondary flex items-center justify-between">
              <span>Archived</span>
              <Archive className="w-3.5 h-3.5 text-text-secondary" />
            </div>
            <div className="text-xl font-black text-text-primary tnum">{counts.archived}</div>
            <div className="text-[11px] text-text-tertiary">Unpublished history retained</div>
          </div>

          <div className="p-3.5 rounded-input bg-graphite-850 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-text-secondary flex items-center justify-between">
              <span>Active Raids</span>
              <Sparkles className="w-3.5 h-3.5 text-mint-400" />
            </div>
            <div className="text-xl font-black text-mint-400 tnum">{counts.activeRaids}</div>
            <div className="text-[11px] text-text-tertiary tnum">{campaigns.length} total campaigns</div>
          </div>
        </div>

        {/* Sub-Workspace Navigation */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-default">
          <button
            type="button"
            data-testid="admin-subtab-content"
            onClick={() => setSubTab('CONTENT')}
            className={`h-10 px-4 rounded-input font-sans text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
              subTab === 'CONTENT'
                ? 'bg-elevated text-mint-400 border border-accent font-black'
                : 'bg-graphite-850 text-text-secondary hover:text-text-primary border border-default'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Content Management ({items.length})</span>
          </button>

          <button
            type="button"
            data-testid="admin-subtab-editor"
            onClick={() => setSubTab('EDITOR')}
            className={`h-10 px-4 rounded-input font-sans text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
              subTab === 'EDITOR'
                ? 'bg-elevated text-mint-400 border border-accent font-black'
                : 'bg-graphite-850 text-text-secondary hover:text-text-primary border border-default'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{editingCall ? `Edit: ${editingCall.ticker}` : 'Create Content'}</span>
          </button>

          <button
            type="button"
            data-testid="admin-subtab-campaigns"
            onClick={() => setSubTab('CAMPAIGNS')}
            className={`h-10 px-4 rounded-input font-sans text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
              subTab === 'CAMPAIGNS'
                ? 'bg-elevated text-mint-400 border border-accent font-black'
                : 'bg-graphite-850 text-text-secondary hover:text-text-primary border border-default'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Raid Campaigns ({campaigns.length})</span>
          </button>
        </div>
      </div>

      {/* 2A. CONTENT MANAGEMENT: Published / Drafts / Archived Table */}
      {subTab === 'CONTENT' && (
        <div className="bg-surface border border-default rounded-card p-5 space-y-4">
          <div className="pb-3 border-b border-default space-y-3">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              {/* Publication Status Filter Tabs */}
              <div className="inline-flex flex-wrap items-center gap-1 bg-input border border-default rounded-input p-1 font-sans text-xs shrink-0">
                {(
                  [
                    { id: 'PUBLISHED', label: 'Published', count: counts.published },
                    { id: 'DRAFT', label: 'Drafts', count: counts.drafts },
                    { id: 'ARCHIVED', label: 'Archived', count: counts.archived },
                    { id: 'ALL', label: 'All Posts', count: counts.total },
                  ] as { id: ContentStatusFilter; label: string; count: number }[]
                ).map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`admin-status-tab-${tab.id.toLowerCase()}`}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`h-8 px-3 rounded-badge font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer text-xs whitespace-nowrap focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
                        active ? 'bg-elevated text-mint-400 border border-accent' : 'text-text-secondary hover:text-text-primary border border-transparent'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-badge font-mono text-[10px] tnum ${
                          active ? 'bg-mint-900/40 text-mint-300 border border-mint-700' : 'bg-graphite-750 text-text-secondary border border-graphite-600'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Admin Search + Destination + Chain Filters */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 xl:justify-end">
                <div className="relative min-w-[180px] flex-1 xl:max-w-[260px]">
                  <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search posts (ticker, CA, caller)..."
                    className="w-full h-10 pl-8 pr-3 rounded-input bg-input border border-default focus:border-accent font-sans text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                  />
                </div>

                <select
                  aria-label="Filter by destination"
                  value={destFilter}
                  onChange={(e) => setDestFilter(e.target.value as DestinationFilter)}
                  className="h-10 px-2.5 rounded-input bg-input border border-default font-sans text-xs text-text-primary cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                >
                  <option value="ALL">All Destinations</option>
                  <option value="ALPHA">Alpha Calls</option>
                  <option value="MAX_ALPHA">Max Alpha</option>
                  <option value="DUAL">Alpha + Max Alpha</option>
                </select>

                <select
                  aria-label="Filter by chain"
                  value={chainFilter}
                  onChange={(e) => setChainFilter(e.target.value as Chain | 'ALL')}
                  className="h-10 px-2.5 rounded-input bg-input border border-default font-mono text-xs text-text-primary cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                >
                  <option value="ALL">All Chains</option>
                  {CHAINS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- WCAG/axe scrollable-region-focusable requires keyboard access to horizontal scroll container */}
          <div tabIndex={0} role="region" aria-label="Review queue submissions table" className="overflow-x-auto focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2 rounded-card">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-default bg-surface font-mono text-[11px] text-text-secondary uppercase tracking-wider">
                  <th className="py-3 px-4 font-bold">Serial &amp; Token</th>
                  <th className="py-3 px-4 font-bold">Destinations</th>
                  <th className="py-3 px-4 text-right font-bold">Entry / Current MC</th>
                  <th className="py-3 px-4 text-center font-bold">Outcome</th>
                  <th className="py-3 px-4 text-center font-bold">Status</th>
                  <th className="py-3 px-4 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-default text-xs">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-text-secondary font-sans text-xs">
                      No posts match this filter in {statusFilter.toLowerCase()} view.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const pubStatus = getItemPublishStatus(item);
                    const dests = getItemDestinations(item);
                    const isBusy = busyRowId === item.id;

                    return (
                      <tr key={item.id} className="hover:bg-elevated transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-[11px] font-bold text-mint-400 w-12 shrink-0 tnum">
                              {item.serialTag || '—'}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-sans font-bold text-text-primary">{item.name}</span>
                                <span className="font-mono font-bold text-mint-400">{item.ticker}</span>
                                <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                                  {item.chain}
                                </span>
                                {item.pinned && (
                                  <span className="px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                                    Pinned
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[11px] text-text-tertiary mt-0.5 truncate max-w-[260px]">
                                {item.caller} &bull; {item.ca ? `${item.ca.slice(0, 6)}...${item.ca.slice(-4)}` : 'No CA'}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {dests.includes('ALPHA') && (
                              <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                                ALPHA
                              </span>
                            )}
                            {dests.includes('MAX_ALPHA') && (
                              <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                                MAX ALPHA
                              </span>
                            )}
                            {dests.length === 0 && (
                              <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                                LEGACY ({item.callType})
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono tnum">
                          <div className="text-text-primary font-bold">{item.entryMarketCap || '—'}</div>
                          <div className="text-mint-400 font-black">{item.marketCap || '—'}</div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => onSetOutcome(item.id, 'PROFIT')}
                              title="Mark Profit"
                              className={`h-8 px-2 rounded-badge border font-mono text-[11px] font-bold cursor-pointer transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
                                item.outcome === 'PROFIT'
                                  ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                                  : 'bg-graphite-850 border-default text-text-secondary hover:text-mint-400'
                              }`}
                            >
                              <TrendingUp className="w-3 h-3 inline mr-0.5" />
                              W
                            </button>
                            <button
                              type="button"
                              onClick={() => onSetOutcome(item.id, 'LOSS')}
                              title="Mark Loss"
                              className={`h-8 px-2 rounded-badge border font-mono text-[11px] font-bold cursor-pointer transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
                                item.outcome === 'LOSS'
                                  ? 'bg-status-error/10 text-status-error border-status-error/40'
                                  : 'bg-graphite-850 border-default text-text-secondary hover:text-status-error'
                              }`}
                            >
                              <TrendingDown className="w-3 h-3 inline mr-0.5" />
                              L
                            </button>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em] border ${
                              pubStatus === 'PUBLISHED'
                                ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                                : pubStatus === 'DRAFT'
                                ? 'bg-status-warning/10 text-status-warning border-status-warning/40'
                                : 'bg-graphite-750 text-text-secondary border-graphite-600'
                            }`}
                          >
                            {pubStatus}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspect(item)}
                              title="Preview Details"
                              aria-label={`Preview ${item.ticker}`}
                              className="h-8 w-8 rounded-input border border-default bg-graphite-850 hover:border-accent text-text-secondary hover:text-text-primary inline-flex items-center justify-center cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(item)}
                              title="Edit Call"
                              aria-label={`Edit ${item.ticker}`}
                              className="h-8 w-8 rounded-input border border-default bg-graphite-850 hover:border-accent text-text-secondary hover:text-mint-400 inline-flex items-center justify-center cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onTogglePin(item.id, !item.pinned)}
                              title={item.pinned ? 'Unpin' : 'Pin Priority'}
                              aria-label={`Toggle Pin ${item.ticker}`}
                              className={`h-8 w-8 rounded-input border inline-flex items-center justify-center cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
                                item.pinned
                                  ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                                  : 'border-default bg-graphite-850 text-text-secondary hover:text-text-primary'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>

                            {pubStatus !== 'PUBLISHED' ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleLifecycleChange(item, 'PUBLISHED')}
                                className="h-8 px-2.5 rounded-input bg-transparent border border-accent hover:bg-mint-900/40 text-mint-400 font-sans text-[11px] font-black uppercase cursor-pointer disabled:opacity-50 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                              >
                                Publish
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleLifecycleChange(item, 'DRAFT')}
                                  title="Unpublish to Drafts"
                                  className="h-8 px-2 rounded-input border border-default bg-graphite-850 hover:border-status-warning/40 text-text-secondary hover:text-status-warning font-sans text-[11px] font-bold cursor-pointer disabled:opacity-50 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                >
                                  Draft
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleLifecycleChange(item, 'ARCHIVED')}
                                  title="Archive Call"
                                  className="h-8 w-8 rounded-input border border-default bg-graphite-850 hover:border-status-warning/40 text-text-secondary hover:text-status-warning inline-flex items-center justify-center cursor-pointer disabled:opacity-50 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                >
                                  <Archive className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {confirmDeleteId === item.id ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteRow(item)}
                                className="h-8 px-2 rounded-input bg-status-error/10 border border-status-error/30 text-status-error font-sans text-[11px] font-black cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(item.id)}
                                title="Delete Call"
                                aria-label={`Delete ${item.ticker}`}
                                className="h-8 w-8 rounded-input border border-default bg-graphite-850 hover:border-status-error/30 text-text-secondary hover:text-status-error inline-flex items-center justify-center cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2B. CREATE / EDIT CONTENT STUDIO + LIVE PREVIEW */}
      {subTab === 'EDITOR' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Form Column */}
          <div className="lg:col-span-7 bg-surface border border-default rounded-card p-5 space-y-5">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-default">
              <div>
                <h4 className="font-sans text-base font-black text-text-primary uppercase tracking-tight">
                  {editingCall ? `Edit Call: ${editingCall.ticker}` : 'Create New Call'}
                </h4>
                <p className="font-sans text-xs text-text-secondary mt-0.5">
                  Configure setup telemetry, publishing destination(s), and preview before publishing.
                </p>
              </div>
              {formSourceSubmissionId && (
                <div
                  data-testid="call-editor-source-provenance"
                  className="px-2.5 py-1 rounded bg-mint-400/10 border border-mint-400/30 font-mono text-[11px] font-bold text-mint-300"
                >
                  Source: {formSourceSubmissionCode || formSourceSubmissionId}
                </div>
              )}
              {editingCall && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    resetForm();
                    setSubTab('CONTENT');
                  }}
                  className="text-xs text-text-secondary hover:text-text-primary"
                >
                  Cancel Edit
                </Button>
              )}
            </div>

            {validationError && (
              <div
                role="alert"
                className="rounded-input bg-status-error/10 border border-status-error/40 p-3 flex items-center gap-2 font-sans text-xs text-status-error font-semibold"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{validationError}</span>
              </div>
            )}

            {/* Contract Address + Auto-fill */}
            <div className="space-y-1.5">
              <label htmlFor="admin-form-ca" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                Contract Address (CA) *
              </label>
              <div className="flex gap-2">
                <input
                  id="admin-form-ca"
                  type="text"
                  value={formCa}
                  onChange={(e) => setFormCa(e.target.value)}
                  placeholder="Paste Solana or EVM token contract address..."
                  className="flex-1 h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={handleAutoFillDexScreener}
                  disabled={fetchingDex}
                  loading={fetchingDex}
                  className="h-10 px-3.5 text-xs font-bold text-mint-400 shrink-0"
                >
                  {fetchingDex ? 'Fetching...' : 'Auto-fill'}
                </Button>
              </div>
            </div>

            {/* Identity Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="admin-form-name" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Token Name *
                </label>
                <input
                  id="admin-form-name"
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Synapse Labs"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-sans text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-ticker" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Ticker *
                </label>
                <input
                  id="admin-form-ticker"
                  type="text"
                  value={formTicker}
                  onChange={(e) => setFormTicker(e.target.value)}
                  placeholder="e.g. $SYN"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-chain" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Chain
                </label>
                <select
                  id="admin-form-chain"
                  value={formChain}
                  onChange={(e) => setFormChain(e.target.value as Chain)}
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                >
                  {CHAINS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Metadata & Risk Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label htmlFor="admin-form-entry-mc" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Entry MC
                </label>
                <input
                  id="admin-form-entry-mc"
                  type="text"
                  value={formEntryMc}
                  onChange={(e) => setFormEntryMc(e.target.value)}
                  placeholder="$250K"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-current-mc" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Current MC
                </label>
                <input
                  id="admin-form-current-mc"
                  type="text"
                  value={formCurrentMc}
                  onChange={(e) => setFormCurrentMc(e.target.value)}
                  placeholder="$250K"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-risk" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Risk (1-5)
                </label>
                <input
                  id="admin-form-risk"
                  type="number"
                  min={1}
                  max={5}
                  value={formRiskLevel}
                  onChange={(e) => setFormRiskLevel(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-sl" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Stop Loss (SL)
                </label>
                <input
                  id="admin-form-sl"
                  type="text"
                  value={formStopLoss}
                  onChange={(e) => setFormStopLoss(e.target.value)}
                  placeholder="-25% SL"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-tp" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Take Profits
                </label>
                <input
                  id="admin-form-tp"
                  type="text"
                  value={formTakeProfits}
                  onChange={(e) => setFormTakeProfits(e.target.value)}
                  placeholder="2x, 5x, 10x"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-category" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Category
                </label>
                <select
                  id="admin-form-category"
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as AlphaCategory)}
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="admin-form-caller" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Caller Attribution
                </label>
                <input
                  id="admin-form-caller"
                  type="text"
                  value={formCaller}
                  onChange={(e) => setFormCaller(e.target.value)}
                  placeholder="@TrenchLabsAdmin"
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-form-serial" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                  Serial Tag
                </label>
                <input
                  id="admin-form-serial"
                  type="text"
                  value={formSerialTag}
                  onChange={(e) => setFormSerialTag(e.target.value)}
                  placeholder={nextSerialTag}
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="admin-form-summary" className="block font-sans text-xs font-bold text-text-secondary uppercase">
                Thesis / Research Summary
              </label>
              <textarea
                id="admin-form-summary"
                rows={3}
                value={formSummary}
                onChange={(e) => setFormSummary(e.target.value)}
                placeholder="Catalyst summary, on-chain flow metrics, and key invalidation notes..."
                className="w-full p-3 rounded-input bg-input border border-default focus:border-accent font-sans text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
              />
            </div>

            {/* Publishing Destinations Selector (Section 17.3) */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="font-sans text-xs font-bold text-text-secondary uppercase tracking-wider">
                  Publishing Destination(s) *
                </span>
                <span className="font-mono text-[11px] text-text-tertiary">
                  Select one or both (single database record)
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  data-testid="dest-select-alpha"
                  aria-pressed={formDestinations.includes('ALPHA')}
                  onClick={() => toggleDestination('ALPHA')}
                  className={`p-3.5 rounded-input border text-left transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
                    formDestinations.includes('ALPHA')
                      ? 'bg-mint-900/40 border-mint-700 text-text-primary'
                      : 'bg-graphite-850 border-default text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-sans text-xs font-black uppercase text-mint-300">
                      <Target className="w-3.5 h-3.5" />
                      <span>Alpha Calls</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold">
                      {formDestinations.includes('ALPHA') && <Check className="w-3.5 h-3.5 text-mint-400" />}
                      <span>MEMBER+</span>
                    </span>
                  </div>
                  <p className="font-sans text-xs text-text-secondary mt-1 leading-snug">
                    Publishes to Alpha Calls workspace for Member &amp; PRO tiers.
                  </p>
                </button>

                <button
                  type="button"
                  data-testid="dest-select-max-alpha"
                  aria-pressed={formDestinations.includes('MAX_ALPHA')}
                  onClick={() => toggleDestination('MAX_ALPHA')}
                  className={`p-3.5 rounded-input border text-left transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
                    formDestinations.includes('MAX_ALPHA')
                      ? 'bg-mint-900/40 border-mint-700 text-text-primary'
                      : 'bg-graphite-850 border-default text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-sans text-xs font-black uppercase text-mint-300">
                      <Flame className="w-3.5 h-3.5" />
                      <span>Max Alpha</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold">
                      {formDestinations.includes('MAX_ALPHA') && <Check className="w-3.5 h-3.5 text-mint-400" />}
                      <span>PRO ONLY</span>
                    </span>
                  </div>
                  <p className="font-sans text-xs text-text-secondary mt-1 leading-snug">
                    Sets isMaxAlpha &amp; callType=MAX_ALPHA for PRO workspace exclusivity.
                  </p>
                </button>
              </div>

              <div className="rounded-input bg-graphite-850 px-3 py-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-text-secondary">
                <span>
                  Classification: <strong className="text-text-primary">callType={formDestinations.includes('MAX_ALPHA') ? 'MAX_ALPHA' : 'ALPHA'}</strong> &bull;{' '}
                  <strong className="text-text-primary">isMaxAlpha={String(formDestinations.includes('MAX_ALPHA'))}</strong>
                </span>
                <span className="text-text-tertiary">Watchlist remains user-saved only</span>
              </div>
            </div>

            {/* Footer Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-default">
              <label className="inline-flex items-center gap-2 font-sans text-xs font-bold text-text-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formPinned}
                  onChange={(e) => setFormPinned(e.target.checked)}
                  className="w-4 h-4 rounded border-default text-mint-400 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
                <Pin className="w-3.5 h-3.5 text-mint-400" />
                <span>Pin Priority to Top</span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  data-testid="admin-save-draft-btn"
                  disabled={Boolean(submittingMode)}
                  loading={submittingMode === 'DRAFT'}
                  onClick={() => handleSubmitForm('DRAFT')}
                  className="h-10 px-4 text-xs font-bold"
                >
                  <FileText className="w-3.5 h-3.5 mr-1.5" />
                  <span>Save Draft</span>
                </Button>

                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  data-testid="admin-publish-now-btn"
                  disabled={Boolean(submittingMode)}
                  loading={submittingMode === 'PUBLISHED'}
                  onClick={() => handleSubmitForm('PUBLISHED')}
                  className="h-10 px-5 text-xs font-black uppercase"
                >
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  <span>{editingCall ? 'Save & Publish' : 'Publish Immediately'}</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Right Live Preview Column */}
          <div className="lg:col-span-5 bg-surface border border-default rounded-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-default">
              <div>
                <h4 className="font-sans text-sm font-black text-text-primary uppercase tracking-wider">
                  Live Card Preview
                </h4>
                <p className="font-sans text-xs text-text-secondary mt-0.5">
                  Preview how this call renders on user feeds before publishing
                </p>
              </div>
              <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
                {formDestinations.join(' + ')}
              </span>
            </div>

            <div className="pointer-events-none select-none">
              <AlphaCallCard coin={previewItem} isAdmin={false} isStarred={false} />
            </div>

            <p className="font-sans text-[11px] text-text-tertiary leading-relaxed">
              Note: Saving as a Draft stores the call privately inside the Admin Drafts queue without exposing it to user feeds or sending Telegram alerts.
            </p>
          </div>
        </div>
      )}

      {/* 2C. RAID CAMPAIGNS & AIRDROPS */}
      {subTab === 'CAMPAIGNS' && (
        <div className="bg-surface border border-default rounded-card overflow-hidden">
          <AdminCampaignManager onToast={onToast} getAdminHeaders={getAdminHeaders} />
        </div>
      )}
    </div>
  );
};

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { Campaign, CampaignSubmission } from '@/lib/types';
import { GenesisContext } from '@/context/GenesisContext';
import { Skeleton } from '@/components/ui/Skeleton';
import { CampaignCard } from './CampaignCard';
import {
  SocialInitiationCard,
  INITIATION_STORAGE_KEY,
  type InitiationRecord,
} from './SocialInitiationCard';
import { Gift, Lock, RefreshCw, Sparkles } from 'lucide-react';

interface CampaignSectionProps {
  userWallet?: string | null;
  isAdmin?: boolean;
  campaigns?: Campaign[];
  loading?: boolean;
  selectedRaidId?: string | null;
  onRefresh?: () => void;
  onTogglePin?: (campaignId: string, pinned: boolean) => void;
  onToggleFavorite?: (campaignId: string) => void;
  favoritedIds?: string[];
  onSubmissionSuccess?: (submission: CampaignSubmission) => void;
  onGuestSubmitProof?: (campaignId: string) => void;
  onRequireVerificationRedirect?: (campaignId: string) => void;
}

export const CampaignSection: React.FC<CampaignSectionProps> = ({
  userWallet,
  isAdmin,
  campaigns: externalCampaigns,
  loading: externalLoading,
  selectedRaidId = null,
  onRefresh,
  onTogglePin,
  onToggleFavorite,
  favoritedIds,
  onSubmissionSuccess,
  onGuestSubmitProof,
  onRequireVerificationRedirect,
}) => {
  const genesis = React.useContext(GenesisContext);
  const [internalCampaigns, setInternalCampaigns] = useState<Campaign[]>([]);
  const [internalLoading, setInternalLoading] = useState(true);
  const [initiationRecord, setInitiationRecord] = useState<InitiationRecord | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(INITIATION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as InitiationRecord;
      return parsed && parsed.completed ? parsed : null;
    } catch {
      return null;
    }
  });

  const isInitiationCompleted = Boolean(initiationRecord?.completed);

  const handleCompleteInitiation = useCallback((record: InitiationRecord) => {
    setInitiationRecord(record);
    try {
      window.localStorage.setItem(INITIATION_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const isControlled = externalCampaigns !== undefined;
  const campaigns = isControlled ? externalCampaigns : internalCampaigns;
  const loading = isControlled ? Boolean(externalLoading) : internalLoading;

  const fetchInternalCampaigns = useCallback(async () => {
    try {
      const url = userWallet
        ? `/api/campaigns?wallet=${encodeURIComponent(userWallet)}`
        : '/api/campaigns';
      const res = await fetch(url);
      const json = await res.json();
      if (res.ok && json.ok && Array.isArray(json.campaigns)) {
        setInternalCampaigns(json.campaigns);
      }
    } catch (err) {
      console.error('[CampaignSection] error:', err);
    } finally {
      setInternalLoading(false);
    }
  }, [userWallet]);

  useEffect(() => {
    if (isControlled) return;
    let active = true;
    const run = async () => {
      try {
        const url = userWallet
          ? `/api/campaigns?wallet=${encodeURIComponent(userWallet)}`
          : '/api/campaigns';
        const res = await fetch(url);
        const json = await res.json();
        if (active && res.ok && json.ok && Array.isArray(json.campaigns)) {
          setInternalCampaigns(json.campaigns);
        }
      } catch (err) {
        console.error('[CampaignSection] error:', err);
      } finally {
        if (active) setInternalLoading(false);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [userWallet, isControlled]);

  const handleRefresh = () => {
    if (onRefresh) {
      onRefresh();
    } else {
      fetchInternalCampaigns();
    }
  };

  const handleInternalSubmissionSuccess = (submission: CampaignSubmission) => {
    if (onSubmissionSuccess) {
      onSubmissionSuccess(submission);
    }
    if (!isControlled) {
      setInternalCampaigns((prev) =>
        prev.map((c) =>
          c.id === submission.campaignId
            ? {
              ...c,
              userSubmission: submission,
              submissionsCount: (c.submissionsCount || 0) + 1,
            }
            : c
        )
      );
    }
  };

  return (
    <div className="space-y-4 pt-2">
      {/* Permanent Mandatory Initiation Card (Required before live social cards activate) */}
      <SocialInitiationCard
        userWallet={userWallet}
        isCompleted={isInitiationCompleted}
        completedRecord={initiationRecord}
        onComplete={handleCompleteInitiation}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] inline-flex items-center gap-1.5">
            <Gift className="w-3.5 h-3.5 text-mint-400" />
            <span>COMMUNITY REWARD RAIDS ({campaigns.length})</span>
          </span>
          <span className="font-sans text-xs text-text-secondary hidden sm:inline">
            Run X campaigns, retweet official announcements, and claim verified airdrops (Open to all Free, Member &amp; Pro holders)
          </span>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          className="inline-flex items-center gap-1 text-xs font-mono text-mint-400 hover:text-mint-300 self-start sm:self-auto cursor-pointer transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 rounded"
          title="Refresh campaigns"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Raids</span>
        </button>
      </div>

      {loading && campaigns.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-card bg-surface border border-default p-5 space-y-4 min-h-[320px]"
            >
              <div className="flex justify-between items-center">
                <Skeleton className="w-24 h-5 rounded-badge" />
                <Skeleton className="w-16 h-5 rounded-badge" />
              </div>
              <div className="space-y-2">
                <Skeleton className="w-3/4 h-5 rounded-input" />
                <Skeleton className="w-full h-12 rounded-input" />
              </div>
              <Skeleton className="w-full h-10 rounded-input" />
              <Skeleton className="w-full h-20 rounded-input" />
            </div>
          ))}
        </div>
      ) : campaigns.length === 0 ? (
        <div className="rounded-card bg-surface border border-default p-5 text-center space-y-2">
          <Sparkles className="w-6 h-6 text-mint-400 mx-auto" />
          <h4 className="font-sans font-bold text-sm text-text-primary uppercase">
            No Active Raid Campaigns
          </h4>
          <p className="font-sans text-xs text-text-secondary max-w-sm mx-auto">
            Check back soon for upcoming viral X raids, retweets, and community $H42 airdrops.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch">
          {campaigns.map((c) => {
            const isFav = favoritedIds
              ? favoritedIds.includes(c.id)
              : Boolean(genesis?.isFavorited?.('RAID', c.id));
            const handleFav = onToggleFavorite
              ? onToggleFavorite
              : genesis?.connected && genesis?.toggleFavorite
                ? (id: string) => genesis.toggleFavorite?.('RAID', id)
                : undefined;

            return isInitiationCompleted ? (
              <CampaignCard
                key={c.id}
                campaign={c}
                userWallet={userWallet}
                isAdmin={isAdmin}
                isSelected={selectedRaidId === c.id}
                isFavorited={isFav}
                onToggleFavorite={handleFav}
                onTogglePin={onTogglePin}
                onSubmissionSuccess={handleInternalSubmissionSuccess}
                onGuestSubmitProof={onGuestSubmitProof}
                onRequireVerificationRedirect={onRequireVerificationRedirect}
              />
            ) : (
              <div
                key={c.id}
                data-testid="locked-social-card-gate"
                className="relative rounded-card overflow-hidden h-full"
              >
                <div
                  aria-hidden="true"
                  ref={(el) => {
                    if (el) el.setAttribute('inert', '');
                  }}
                  className="pointer-events-none select-none opacity-35 h-full"
                >
                  <CampaignCard
                    campaign={c}
                    userWallet={userWallet}
                    isAdmin={isAdmin}
                    onTogglePin={onTogglePin}
                    onSubmissionSuccess={handleInternalSubmissionSuccess}
                  />
                </div>
                <div className="absolute inset-0 bg-canvas/85 flex flex-col items-center justify-center p-6 text-center rounded-card border border-default space-y-2.5">
                  <div className="w-10 h-10 rounded-input bg-graphite-850 flex items-center justify-center text-mint-400">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h4 className="font-sans text-sm font-extrabold uppercase text-text-primary tracking-tight">
                    Complete Assistant Initiation First
                  </h4>
                  <p className="font-sans text-xs text-text-secondary max-w-xs leading-relaxed">
                    Carry out the permanent Official TrenchLabs Assistant share task above to activate this live social card.
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

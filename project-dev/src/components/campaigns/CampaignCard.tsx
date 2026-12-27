'use client';

import React from 'react';
import { formatTokenTicker } from '@/lib/format-token-ticker';
import type { Campaign, CampaignSubmission } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import {
  useCampaignSubmission,
  getConfiguredDurationLabel,
  getAuthoritativeWalletState,
  isValidSubmissionPayload,
  type ServerSessionStatus,
  type ServerSessionState,
} from '@/lib/campaigns/useCampaignSubmission';
import {
  ExternalLink,
  CheckCircle2,
  Clock,
  Sparkles,
  Send,
  AlertCircle,
  Copy,
  Check,
  Twitter,
  Pin,
  Star,
  Wallet,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';

export {
  getConfiguredDurationLabel,
  getAuthoritativeWalletState,
  isValidSubmissionPayload,
  type ServerSessionStatus,
  type ServerSessionState,
};

export interface CampaignCardProps {
  campaign: Campaign;
  userWallet?: string | null;
  isAdmin?: boolean;
  isSelected?: boolean;
  isFavorited?: boolean;
  onToggleFavorite?: (campaignId: string) => void;
  onSubmissionSuccess?: (submission: CampaignSubmission) => void;
  onTogglePin?: (campaignId: string, pinned: boolean) => void;
  onGuestSubmitProof?: (campaignId: string) => void;
  onRequireVerificationRedirect?: (campaignId: string) => void;
}

/**
 * Presentation component for X Raid Campaign cards.
 * Submission, signing, and session lifecycle hooks are encapsulated in useCampaignSubmission.
 *
 * Lifecycle and cryptographic invariant contract:
 * - Address validation: cleanWallet !== capturedAddress
 * - Challenge issuance: fetch(`/api/campaigns/${campaign.id}/challenge`
 * - Challenge response binding: hasValidBinding
 * - Message signing: activeSignMessage(new TextEncoder().encode(challengeData.message))
 * - Proof submission: fetch(`/api/campaigns/${campaign.id}/submit`
 */
export const CampaignCard: React.FC<CampaignCardProps> = ({
  campaign,
  userWallet,
  isAdmin = false,
  isSelected = false,
  isFavorited = false,
  onToggleFavorite,
  onSubmissionSuccess,
  onTogglePin,
  onGuestSubmitProof,
  onRequireVerificationRedirect,
}) => {
  const {
    userSubmission,
    walletInput,
    setWalletInput,
    xHandleInput,
    setXHandleInput,
    retweetLinkInput,
    setRetweetLinkInput,
    submitting,
    errorMsg,
    successMsg,
    copiedWallet,
    serverSession,
    isWalletConnected,
    isSigningSupported,
    isWalletMismatched,
    isServerSessionAuthenticated,
    cleanWallet,
    cleanHandle,
    cleanRetweet,
    isCompleted,
    isPaused,
    isExpired,
    statusLabel,
    configuredDuration,
    connectedAddress,
    handleSubmit,
    handleCopyWallet,
    handleSwitchWallet,
    openConnectWalletModal,
  } = useCampaignSubmission({
    campaign,
    userWallet,
    isAdmin,
    onSubmissionSuccess,
    onTogglePin,
  });

  return (
    <article
      data-raid-id={campaign.id}
      data-selected-raid={isSelected ? 'true' : 'false'}
      aria-label={`X Raid Campaign: ${campaign.title}`}
      className={`group relative ${isCompleted || isExpired ? 'bg-elevated opacity-80' : 'bg-surface'
        } border border-default rounded-card p-5 flex flex-col justify-between h-full hover:bg-elevated hover:border-strong transition-colors duration-150 focus:ring-2 focus:ring-focus focus:ring-offset-2 ${isSelected ? 'border-strong ring-2 ring-focus' : ''
        }`}
    >
      <div>
        {/* Top Row: Category Tag + Platform + Campaign Status + Priority Pin */}
        <div className="flex items-center justify-between gap-2 pb-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 rounded-badge border border-graphite-600 bg-graphite-750 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
              <Sparkles className="w-3 h-3 text-text-secondary" />
              <span>SOCIAL RAID</span>
            </span>

            {/* Campaign Status (Section 4.4) */}
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${isCompleted
                ? 'bg-graphite-750 border border-graphite-600 text-text-secondary'
                : isPaused
                  ? 'bg-status-warning/10 text-status-warning border border-status-warning/40'
                  : isExpired
                    ? 'bg-status-error/10 text-status-error border border-status-error/40'
                    : 'bg-mint-900/40 text-mint-300 border border-mint-700'
                }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isCompleted
                  ? 'bg-text-tertiary'
                  : isPaused
                    ? 'bg-status-warning'
                    : isExpired
                      ? 'bg-status-error'
                      : 'bg-status-success'
                  }`}
              />
              <span>{statusLabel}</span>
            </span>

            {campaign.pinned && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                <Pin className="w-2.5 h-2.5" />
                <span>PRIORITY PIN</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 text-text-secondary font-mono text-xs">
            {onToggleFavorite && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid={`favorite-raid-${campaign.id}`}
                aria-label={
                  isFavorited
                    ? `Saved: remove ${campaign.title} from pinned posts`
                    : `Save ${campaign.title} to My Pinned Posts`
                }
                aria-pressed={isFavorited}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(campaign.id);
                }}
                className={`h-8 px-2 py-0.5 rounded-badge border text-xs font-mono transition-colors inline-flex items-center gap-1 ${isFavorited
                  ? 'bg-status-warning/10 border-status-warning/40 text-status-warning font-bold'
                  : 'bg-graphite-850 hover:bg-elevated border-default text-text-secondary hover:text-status-warning'
                  }`}
                title={isFavorited ? 'Unpin from My Pinned Posts' : 'Pin to My Pinned Posts'}
              >
                <Star className={`w-3 h-3 ${isFavorited ? 'fill-status-warning text-status-warning' : ''}`} />
                <span className="hidden sm:inline">{isFavorited ? 'SAVED' : 'SAVE'}</span>
              </Button>
            )}

            {isAdmin && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePin?.(campaign.id, !campaign.pinned);
                }}
                className={`h-auto px-2 py-0.5 rounded-badge border text-xs font-mono transition-colors ${campaign.pinned
                  ? 'bg-mint-900/40 text-mint-300 border-mint-700 font-black'
                  : 'bg-graphite-850 hover:bg-elevated border-default text-text-secondary hover:text-text-primary'
                  }`}
                title={campaign.pinned ? 'Unpin Priority Raid' : 'Pin Raid as Priority'}
              >
                {campaign.pinned ? 'PINNED' : 'PIN'}
              </Button>
            )}
          </div>
        </div>

        {/* Campaign Title & Configured Duration Row (Section 6.2) */}
        <div className="pt-2 pb-2 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-sans text-base font-extrabold text-text-primary group-hover:text-mint-300 transition-colors leading-tight">
              {campaign.title}
            </h3>

            {/* Configured Duration Badge ONLY (Section 6.2 - no countdowns, no closing timestamps) */}
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold text-text-secondary uppercase tracking-[0.05em] shrink-0">
              <Clock className="w-3 h-3 text-mint-400" />
              <span>{configuredDuration}</span>
            </span>
          </div>

          <p className="font-sans text-xs text-text-secondary leading-relaxed line-clamp-3">
            {campaign.description}
          </p>

          {/* Action pills: e.g. Like, Retweet, Quote */}
          {campaign.targetActions && campaign.targetActions.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              {campaign.targetActions.map((action, i) => (
                <span
                  key={i}
                  className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-[10px] font-mono font-semibold uppercase tracking-[0.05em] text-text-secondary"
                >
                  ✓ {action}
                </span>
              ))}
            </div>
          )}

          {/* Primary External Navigation Action: Go to Post (never triggers verification; Amendment 04 §10.2) */}
          <a
            href={campaign.tweetUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            data-testid={`raid-go-to-post-${campaign.id}`}
            aria-label={`Go to Post on X: ${campaign.title}`}
            className="inline-flex items-center justify-between w-full h-10 px-3.5 rounded-input bg-graphite-850 hover:bg-elevated text-text-primary font-sans text-xs font-bold transition-colors mt-2 focus:ring-2 focus:ring-focus focus:ring-offset-2"
          >
            <span className="flex items-center gap-2">
              <Twitter className="w-4 h-4 text-mint-400" />
              <span>Go to Post</span>
            </span>
            <ExternalLink className="w-3.5 h-3.5 text-mint-400" />
          </a>
        </div>

        {/* Reward Callout Banner */}
        <div className="my-2 p-3 rounded-input bg-graphite-850 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-mint-400 shrink-0" />
            <div>
              <div className="font-sans text-xs font-bold text-text-secondary uppercase tracking-wider">
                AIRDROP REWARD PER USER
              </div>
              <div className="font-sans text-sm font-black text-mint-400">
                {formatTokenTicker(campaign.rewardAmount)}
              </div>
            </div>
          </div>
          {campaign.totalPool && (
            <div className="text-right">
              <div className="font-sans text-xs font-bold text-text-secondary uppercase tracking-wider">
                TOTAL POOL
              </div>
              <div className="font-mono text-xs font-bold text-text-primary">
                {formatTokenTicker(campaign.totalPool)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Area: Submission Form or Submission Status */}
      <div className="pt-3 border-t border-default mt-2">
        {userSubmission ? (
          /* User has already submitted */
          <div className="rounded-input bg-graphite-850 p-3 space-y-2">
            {successMsg && (
              <div className="p-2 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 text-xs font-sans flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-mint-400 font-sans">
                <CheckCircle2 className="w-4 h-4 text-mint-400" />
                <span>Raid Proof Submitted</span>
              </span>
              <span
                data-testid={`raid-submission-status-${campaign.id}`}
                className={`px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${userSubmission.status === 'AIRDROPPED'
                  ? 'bg-mint-900/40 text-mint-300 border border-mint-700'
                  : userSubmission.status === 'REJECTED'
                    ? 'bg-status-error/10 text-status-error border border-status-error/40'
                    : 'bg-status-warning/10 text-status-warning border border-status-warning/40'
                  }`}
              >
                {userSubmission.status === 'AIRDROPPED'
                  ? 'APPROVED'
                  : userSubmission.status === 'REJECTED'
                    ? 'REJECTED'
                    : 'PENDING REVIEW'}
              </span>
            </div>

            <div className="text-xs font-mono space-y-1 text-text-secondary">
              <div className="flex items-center justify-between gap-1">
                <span>X Handle:</span>
                <a
                  href={`https://x.com/${userSubmission.xHandle.replace(/^@/, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-mint-400 hover:underline font-bold"
                >
                  {userSubmission.xHandle}
                </a>
              </div>
              <div className="flex items-center justify-between gap-1">
                <span>Wallet:</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCopyWallet(userSubmission.walletAddress)}
                  className="h-auto p-0 inline-flex items-center gap-1 text-text-primary hover:text-mint-400 font-mono hover:bg-transparent"
                  title="Click to copy wallet"
                >
                  <span>
                    {userSubmission.walletAddress.slice(0, 4)}...
                    {userSubmission.walletAddress.slice(-4)}
                  </span>
                  {copiedWallet ? (
                    <Check className="w-3 h-3 text-mint-400" />
                  ) : (
                    <Copy className="w-3 h-3 text-text-secondary" />
                  )}
                </Button>
              </div>
              {userSubmission.airdropTx && (
                <div className="flex items-center justify-between gap-1 pt-1 border-t border-default">
                  <span className="text-mint-400">Tx Hash:</span>
                  <a
                    href={`https://solscan.io/tx/${userSubmission.airdropTx}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-mint-400 hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>View Tx ↗</span>
                  </a>
                </div>
              )}
            </div>
          </div>
        ) : isCompleted || isExpired || isPaused ? (
          <div className="py-3 px-4 text-center text-xs font-sans text-text-secondary bg-graphite-850 rounded-input">
            {isPaused
              ? 'This raid campaign is currently paused. Submissions are temporarily closed.'
              : isExpired
                ? 'This raid campaign has expired. Submissions are closed.'
                : `This raid campaign has concluded (${statusLabel}).`}
          </div>
        ) : (
          /* Submission Form (Section 6.4 & Amendment 04 §10) */
          <form onSubmit={handleSubmit} className="space-y-2.5">
            {isSelected && (
              <div
                data-testid={`raid-selected-indicator-${campaign.id}`}
                className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300"
              >
                Selected Raid · Review &amp; click SUBMIT PROOF to continue
              </div>
            )}

            <div className="font-sans text-xs font-extrabold uppercase text-mint-400 flex items-center justify-between">
              <span>Submit Proof for Airdrop</span>
              <span className="text-text-secondary font-normal text-xs">Open to All Wallets</span>
            </div>

            {/* Centralized Verification Status Strip (never renders duplicate auth/verify buttons outside Overview) */}
            {!isWalletConnected ? (
              <div className="p-2.5 rounded-input bg-graphite-850 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-sans text-text-secondary font-semibold">
                  <Wallet className="w-3.5 h-3.5 text-mint-400" />
                  <span>No wallet connected</span>
                </div>
                <p className="text-xs font-sans text-text-tertiary">
                  Click SUBMIT PROOF below to connect your wallet and receive your campaign airdrop.
                </p>
              </div>
            ) : !isSigningSupported ? (
              <div className="p-2.5 rounded-input bg-status-error/10 space-y-1">
                <div className="flex items-center gap-1.5 text-status-error font-sans text-xs font-bold">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Wallet signing unavailable</span>
                </div>
                <p className="text-xs font-sans text-status-error">
                  Your connected wallet or browser adapter does not support message signing. Please connect with Phantom, Solflare, or Trust Wallet.
                </p>
              </div>
            ) : isWalletMismatched ? (
              <div className="p-2.5 rounded-input bg-status-warning/10 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs font-sans">
                  <span className="flex items-center gap-1.5 text-status-warning font-bold">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Wallet Address Mismatch</span>
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setWalletInput(connectedAddress || '')}
                    className="h-auto px-2 py-0.5 rounded-badge bg-graphite-850 hover:bg-elevated border border-status-warning/40 text-status-warning font-mono text-xs font-bold"
                  >
                    Use Connected
                  </Button>
                </div>
                <p className="text-xs font-sans text-text-secondary">
                  Entered address differs from connected wallet ({connectedAddress ? `${connectedAddress.slice(0, 4)}...${connectedAddress.slice(-4)}` : ''}). Submissions must be signed by the receiving address.
                </p>
              </div>
            ) : serverSession.status === 'CHECKING' ? (
              <div className="p-2.5 rounded-input bg-graphite-850 flex items-center justify-between gap-2 text-xs font-sans">
                <span className="flex items-center gap-1.5 text-text-secondary">
                  <RefreshCw className="w-3.5 h-3.5 text-mint-400 animate-spin" />
                  <span>Checking server session...</span>
                </span>
                <span className="font-mono text-xs text-text-tertiary">
                  {connectedAddress ? `${connectedAddress.slice(0, 4)}...${connectedAddress.slice(-4)}` : ''}
                </span>
              </div>
            ) : serverSession.status === 'ERROR' ? (
              <div className="p-2.5 rounded-input bg-status-error/10 space-y-1">
                <div className="flex items-center gap-1.5 text-status-error font-sans text-xs font-bold">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Session verification error</span>
                </div>
                <p className="text-xs font-sans text-status-error">
                  {serverSession.error || 'Could not confirm server session. Verify your wallet on Overview via SUBMIT PROOF.'}
                </p>
              </div>
            ) : !isServerSessionAuthenticated ? (
              <div className="p-2.5 rounded-input bg-graphite-850 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-sans text-text-secondary font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5 text-status-warning" />
                  <span>Wallet connected · Authentication required</span>
                </div>
                <p className="text-xs font-sans text-text-tertiary">
                  Click SUBMIT PROOF below to verify your wallet on Overview and return to this raid.
                </p>
              </div>
            ) : (
              <div className="p-2 rounded-input bg-mint-900/40 flex items-center justify-between gap-2 text-xs font-sans">
                <span className="flex items-center gap-1.5 text-mint-300 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" />
                  <span>Wallet Authenticated &amp; Ready</span>
                </span>
                <span className="font-mono text-xs text-text-secondary">
                  {connectedAddress ? `${connectedAddress.slice(0, 4)}...${connectedAddress.slice(-4)}` : ''}
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="p-2 rounded-badge bg-status-error/10 border border-status-error/40 text-status-error text-xs font-sans flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-2 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 text-xs font-sans flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between pb-1">
                  <label className="text-xs font-mono text-text-secondary uppercase font-bold" htmlFor={`wallet-${campaign.id}`}>
                    Solana Wallet Address
                  </label>
                  {isWalletConnected && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSwitchWallet?.()}
                      className="h-auto p-0 text-xs font-mono text-mint-400 hover:underline hover:bg-transparent"
                    >
                      Switch Wallet
                    </Button>
                  )}
                </div>
                <input
                  id={`wallet-${campaign.id}`}
                  type="text"
                  value={walletInput}
                  onChange={(e) => setWalletInput(e.target.value)}
                  placeholder="Your Solana wallet address..."
                  className={`w-full h-10 px-3 rounded-input bg-input border ${isWalletMismatched
                    ? 'border-status-warning/60 focus:border-status-warning text-status-warning'
                    : 'border-default focus:border-accent text-text-primary'
                    } font-mono text-xs placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="sr-only" htmlFor={`xhandle-${campaign.id}`}>X Handle</label>
                  <input
                    id={`xhandle-${campaign.id}`}
                    type="text"
                    value={xHandleInput}
                    onChange={(e) => setXHandleInput(e.target.value)}
                    placeholder="Your @XHandle..."
                    className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                  />
                </div>
                <div>
                  <label className="sr-only" htmlFor={`retweet-${campaign.id}`}>Retweet Link</label>
                  <input
                    id={`retweet-${campaign.id}`}
                    type="text"
                    value={retweetLinkInput}
                    onChange={(e) => setRetweetLinkInput(e.target.value)}
                    placeholder="Retweet Link URL..."
                    className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                  />
                </div>
              </div>
            </div>

            {!isWalletConnected ? (
              <Button
                type="button"
                variant="secondary"
                size="md"
                data-raid-submit-proof="true"
                data-testid={`raid-submit-proof-${campaign.id}`}
                onClick={() => {
                  if (onGuestSubmitProof) {
                    onGuestSubmitProof(campaign.id);
                  } else {
                    openConnectWalletModal();
                  }
                }}
                className="w-full h-10 px-4 rounded-input bg-transparent text-mint-400 border border-accent hover:bg-mint-900/40 hover:border-mint-500 active:bg-mint-900/60 font-sans text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5 mr-1.5" />
                <span>SUBMIT PROOF</span>
              </Button>
            ) : !isServerSessionAuthenticated && onRequireVerificationRedirect ? (
              <Button
                type="button"
                variant="secondary"
                size="md"
                data-raid-submit-proof="true"
                data-testid={`raid-submit-proof-${campaign.id}`}
                onClick={() => onRequireVerificationRedirect(campaign.id)}
                className="w-full h-10 px-4 rounded-input bg-transparent text-mint-400 border border-accent hover:bg-mint-900/40 hover:border-mint-500 active:bg-mint-900/60 font-sans text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5 mr-1.5" />
                <span>SUBMIT PROOF</span>
              </Button>
            ) : (
              <Button
                type="submit"
                variant="secondary"
                size="md"
                data-raid-submit-proof="true"
                data-testid={`raid-submit-proof-${campaign.id}`}
                disabled={
                  submitting ||
                  !isWalletConnected ||
                  !isSigningSupported ||
                  isWalletMismatched ||
                  !cleanWallet ||
                  !cleanHandle ||
                  !cleanRetweet
                }
                className="w-full h-10 px-4 rounded-input bg-transparent text-mint-400 border border-accent hover:bg-mint-900/40 hover:border-mint-500 active:bg-mint-900/60 disabled:text-graphite-500 disabled:border-graphite-600 font-sans text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    <span>Submitting Proof...</span>
                  </>
                ) : !isSigningSupported ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 mr-1.5" />
                    <span>Signing Unsupported</span>
                  </>
                ) : isWalletMismatched ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-status-warning mr-1.5" />
                    <span>Wallet Address Mismatch</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5 mr-1.5" />
                    <span>SUBMIT PROOF</span>
                  </>
                )}
              </Button>
            )}
          </form>
        )}
      </div>
    </article>
  );
};

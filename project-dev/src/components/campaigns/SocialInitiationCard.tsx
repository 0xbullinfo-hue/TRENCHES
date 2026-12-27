'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { GregCharacterArtwork } from '@/components/brand/GregCharacterArtwork';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Lock,
  Sparkles,
  Twitter,
  Unlock,
  AlertCircle,
} from 'lucide-react';

export const INITIATION_STORAGE_KEY = 'trenchlabs_social_initiation_v1';

export const INITIATION_TWEET_TEXT =
  "I am now an official assistant of TrenchLabs and I earn by carrying out tasks. TrenchLabs got some crazy Alpha's - check it out here www.trenchlabshq.xyz @Trenchlabshq $H42 #SOL #Trenchlabs";

export const INITIATION_INTENT_URL = `https://x.com/intent/tweet?text=${encodeURIComponent(
  INITIATION_TWEET_TEXT
)}`;

export interface InitiationRecord {
  completed: boolean;
  postUrl?: string;
  completedAt: string;
  wallet?: string | null;
}

export function isValidXPostUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (host !== 'x.com' && host !== 'twitter.com') return false;
    return /\/status\/\d+/i.test(parsed.pathname) || parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

export interface SocialInitiationCardProps {
  userWallet?: string | null;
  isCompleted: boolean;
  completedRecord?: InitiationRecord | null;
  onComplete: (record: InitiationRecord) => void;
}

export const SocialInitiationCard: React.FC<SocialInitiationCardProps> = ({
  userWallet,
  isCompleted,
  completedRecord,
  onComplete,
}) => {
  const [hasClickedShare, setHasClickedShare] = useState(false);
  const [postUrlInput, setPostUrlInput] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const handleCopyPostText = async () => {
    try {
      await navigator.clipboard.writeText(INITIATION_TWEET_TEXT);
      setCopiedText(true);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => setCopiedText(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleShareClick = () => {
    setHasClickedShare(true);
    setErrorMsg(null);
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!hasClickedShare && !postUrlInput.trim()) {
      setErrorMsg('Please click "Share on X" first to post the official campaign message.');
      return;
    }

    const trimmedUrl = postUrlInput.trim();
    if (trimmedUrl && !isValidXPostUrl(trimmedUrl)) {
      setErrorMsg('Please enter a valid X (x.com or twitter.com) post link.');
      return;
    }

    const record: InitiationRecord = {
      completed: true,
      postUrl: trimmedUrl || undefined,
      completedAt: new Date().toISOString(),
      wallet: userWallet ?? null,
    };

    onComplete(record);
  };

  return (
    <article
      aria-label="Permanent Campaign: Official TrenchLabs Assistant Initiation"
      data-testid="social-initiation-card"
      className={`group relative ${isCompleted ? 'bg-elevated' : 'bg-surface'} border border-default rounded-card p-5 hover:bg-elevated hover:border-strong transition-colors duration-150`}
    >
      {/* Top Row: Category Tag + Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 rounded-badge border border-mint-700 bg-mint-900/40 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
            <Sparkles className="w-3 h-3 text-mint-400" />
            <span>OFFICIAL ASSISTANT CAMPAIGN</span>
          </span>
        </div>

        <span className="font-mono text-xs font-bold text-mint-400 uppercase">
          {isCompleted ? '✓ Official Assistant Verified' : 'Required for All Social Users'}
        </span>
      </div>

      {/* Main Content Grid */}
      <div className="pt-2 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left Column: Mascot + Heading + Pre-loaded Tweet Content */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 rounded-card bg-graphite-850 overflow-hidden shrink-0 flex items-center justify-center">
              <GregCharacterArtwork
                variant="portrait"
                framed={false}
                sizes="48px"
                className="w-full h-full"
              />
            </div>
            <div className="space-y-1">
              <h3 className="font-sans text-base sm:text-lg font-extrabold text-text-primary leading-tight">
                Official TrenchLabs Assistant Initiation
              </h3>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                Every Free Tier and new community user must share this official campaign post on X before live social raid cards activate.
              </p>
            </div>
          </div>

          {/* Pre-loaded Tweet Box */}
          <div className="rounded-input bg-graphite-850 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase text-mint-400 flex items-center gap-1.5">
                <Twitter className="w-3.5 h-3.5 text-mint-400" />
                <span>Campaign Broadcast Copy</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleCopyPostText}
                className="h-auto px-2 py-0.5 rounded-badge bg-surface hover:bg-elevated font-mono text-xs text-text-secondary hover:text-text-primary inline-flex items-center gap-1"
                title="Copy campaign tweet text"
              >
                {copiedText ? (
                  <>
                    <Check className="w-3 h-3 text-mint-400" />
                    <span className="text-mint-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-mint-400" />
                    <span>Copy Text</span>
                  </>
                )}
              </Button>
            </div>

            <blockquote
              data-testid="initiation-tweet-copy"
              className="font-sans text-xs sm:text-sm text-text-primary leading-relaxed border-l-2 border-accent pl-3 py-0.5"
            >
              &ldquo;I am now an official assistant of TrenchLabs and I earn by carrying out tasks. TrenchLabs got some crazy Alpha&apos;s - check it out here{' '}
              <span className="font-mono font-bold text-mint-400 underline">
                www.trenchlabshq.xyz
              </span>{' '}
              <span className="font-mono font-bold text-mint-300">
                @Trenchlabshq $H42 #SOL #Trenchlabs
              </span>
              &rdquo;
            </blockquote>
          </div>
        </div>

        {/* Right Column: Share CTA + Unlock Verification */}
        <div className="lg:col-span-5">
          {isCompleted ? (
            <div className="rounded-input bg-graphite-850 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-sans text-xs font-extrabold text-mint-400 uppercase">
                  <CheckCircle2 className="w-4 h-4 text-mint-400 shrink-0" />
                  <span>Official Assistant Active</span>
                </span>
                <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
                  LIVE RAIDS UNLOCKED
                </span>
              </div>

              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                Thank you for broadcasting TrenchLabs! All live Social Raid cards below are now unlocked and ready for your submissions.
              </p>

              {completedRecord?.postUrl && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-default font-mono text-xs text-text-secondary">
                  <span>Shared Post:</span>
                  <a
                    href={
                      completedRecord.postUrl.startsWith('http')
                        ? completedRecord.postUrl
                        : `https://${completedRecord.postUrl}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-mint-400 hover:underline inline-flex items-center gap-1 font-bold"
                  >
                    <span>View X Post</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              <a
                href={INITIATION_INTENT_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="initiation-share-button"
                className="inline-flex items-center justify-center gap-2 w-full h-10 px-4 rounded-input bg-transparent border border-accent hover:bg-mint-900/40 hover:border-mint-500 text-mint-400 font-sans text-xs font-black uppercase tracking-wider transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
              >
                <Twitter className="w-4 h-4" />
                <span>Share Campaign Post on X Again</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : (
            <form
              onSubmit={handleVerifySubmit}
              className="rounded-input bg-graphite-850 p-4 space-y-3"
            >
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-mint-400 font-bold uppercase">
                  {hasClickedShare ? 'Step 2 of 2: Activate Raids' : 'Step 1 of 2: Share on X'}
                </span>
                <span className="text-status-warning font-bold flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  <span>Raids Locked</span>
                </span>
              </div>

              {/* Secondary Share Button */}
              <a
                href={INITIATION_INTENT_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleShareClick}
                data-testid="initiation-share-button"
                className="inline-flex items-center justify-center gap-2 w-full h-10 px-4 rounded-input bg-transparent border border-accent hover:bg-mint-900/40 hover:border-mint-500 text-mint-400 font-sans text-xs font-black uppercase tracking-wider transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
              >
                <Twitter className="w-4 h-4" />
                <span>1. Share Official Assistant Post on X</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <div className="space-y-1.5">
                <label
                  htmlFor="initiation-post-url"
                  className="block font-mono text-xs text-text-secondary"
                >
                  Optional: Paste your X post URL (or click Unlock after sharing)
                </label>
                <input
                  id="initiation-post-url"
                  type="text"
                  value={postUrlInput}
                  onChange={(e) => setPostUrlInput(e.target.value)}
                  placeholder="https://x.com/yourhandle/status/..."
                  className="w-full h-10 px-3 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2"
                />
              </div>

              {errorMsg && (
                <div className="p-2 rounded-badge bg-status-error/10 border border-status-error/40 text-status-error text-xs font-sans flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="md"
                data-testid="initiation-unlock-button"
                className="w-full h-10 px-4 rounded-input font-sans text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
              >
                <Unlock className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>2. Complete Task &amp; Activate Live Social Cards</span>
              </Button>
            </form>
          )}
        </div>
      </div>
    </article>
  );
};

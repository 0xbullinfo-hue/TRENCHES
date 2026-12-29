'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useGenesisBalance } from '@/context/GenesisContext';
import { Button } from '@/components/ui/Button';
import { SOCIAL_LINKS, WALLET_LOCK } from '@/lib/config';
import { getTokenLaunchState, POST_LAUNCH, PRE_LAUNCH, tokenConfig } from '@/lib/config/token';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { ArrowUpRight, Lock, LogOut, Menu, Send, Wallet, X } from 'lucide-react';

const PRE_LAUNCH_SECTIONS = [
  { id: 'about', label: 'About' },
  { id: 'the-rock', label: 'The Rock' },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'faq', label: 'FAQ' },
] as const;

const ACTIVE_TOKEN_LABEL = tokenConfig.ticker || 'Token';

const POST_LAUNCH_SECTIONS = [
  { id: 'about', label: 'About' },
  { id: 'the-rock', label: 'The Rock' },
  { id: 'buy', label: ACTIVE_TOKEN_LABEL },
  { id: 'roadmap', label: 'Roadmap' },
  { id: 'faq', label: 'FAQ' },
] as const;

const LANDING_SECTIONS = PRE_LAUNCH ? PRE_LAUNCH_SECTIONS : POST_LAUNCH_SECTIONS;

export const PublicHeader: React.FC = () => {
  const pathname = usePathname();
  const effectivePath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const isHome = effectivePath === '/';
  const isExperimentsActive = effectivePath === '/experiments' || effectivePath.startsWith('/experiments/');
  const { connected, shortAddress, connectWallet, disconnectDemoOrWallet } = useGenesisBalance();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLocalhost, setIsLocalhost] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('about');
  const tokenState = getTokenLaunchState();

  useEffect(() => {
    queueMicrotask(() => {
      const h = window.location.hostname;
      setIsLocalhost(h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0');
      const hash = (window.location.hash || '').replace('#', '');
      if (hash && LANDING_SECTIONS.some((s) => s.id === hash)) {
        setActiveSection(hash);
      }
    });
  }, []);

  const enableWalletConnect =
    POST_LAUNCH &&
    !WALLET_LOCK &&
    (isLocalhost ||
      process.env.NODE_ENV !== 'production' ||
      process.env.NEXT_PUBLIC_ENABLE_WALLET === 'true');

  const isNavigatingRef = useRef(false);
  const navTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const headerBrandRef = useRef<HTMLAnchorElement | null>(null);
  const headerSecondaryActionsRef = useRef<HTMLDivElement | null>(null);
  const drawerDialogRef = useRef<HTMLDivElement | null>(null);
  const toggleButtonRef = useRef<HTMLButtonElement | null>(null);
  const firstMobileLinkRef = useRef<HTMLAnchorElement | null>(null);
  const restoreFocusOnCloseRef = useRef(false);
  const pendingFocusTargetRef = useRef<HTMLElement | null>(null);
  const wasMenuOpenRef = useRef(false);

  const closeMobileMenu = useCallback((restoreFocus = false) => {
    restoreFocusOnCloseRef.current = restoreFocus;
    setMobileMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;

    const getDialogFocusables = (): HTMLElement[] => {
      const root = drawerDialogRef.current;
      if (!root) return [];
      const candidates = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      return candidates.filter((el) => {
        if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
          return false;
        }
        if (typeof window.getComputedStyle === 'function') {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
        }
        return true;
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMobileMenu(true);
        return;
      }

      if (e.key === 'Tab') {
        const focusables = getDialogFocusables();
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const insideDialog = active ? Boolean(drawerDialogRef.current?.contains(active)) : false;

        if (!insideDialog) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen, closeMobileMenu]);

  useEffect(() => {
    return () => {
      if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (mobileMenuOpen) {
      wasMenuOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      const touchedElements: Array<{
        el: Element;
        prevInert: string | null;
        prevAriaHidden: string | null;
      }> = [];

      const markInert = (el: Element | null | undefined) => {
        if (!el) return;
        touchedElements.push({
          el,
          prevInert: el.getAttribute('inert'),
          prevAriaHidden: el.getAttribute('aria-hidden'),
        });
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
      };

      const layoutParent = headerRef.current?.parentElement;
      if (layoutParent) {
        for (const child of Array.from(layoutParent.children)) {
          if (child !== headerRef.current) {
            markInert(child);
          }
        }
      }

      markInert(headerBrandRef.current);
      if (headerSecondaryActionsRef.current) {
        for (const child of Array.from(headerSecondaryActionsRef.current.children)) {
          if (child !== toggleButtonRef.current) {
            markInert(child);
          }
        }
      }

      let rafId: number | null = null;
      let timerId: ReturnType<typeof setTimeout> | null = null;
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(() => firstMobileLinkRef.current?.focus());
      } else {
        timerId = globalThis.setTimeout(() => firstMobileLinkRef.current?.focus(), 0);
      }

      const mq =
        typeof window.matchMedia === 'function'
          ? window.matchMedia('(min-width: 1024px)')
          : null;
      const handleBreakpoint = (ev: MediaQueryListEvent) => {
        if (ev.matches) closeMobileMenu(false);
      };
      const handleResize = () => {
        if (window.innerWidth >= 1024) closeMobileMenu(false);
      };
      mq?.addEventListener?.('change', handleBreakpoint);
      window.addEventListener('resize', handleResize);

      return () => {
        if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
        }
        if (timerId !== null) clearTimeout(timerId);
        document.body.style.overflow = prevOverflow;
        mq?.removeEventListener?.('change', handleBreakpoint);
        window.removeEventListener('resize', handleResize);
        for (const entry of touchedElements) {
          if (entry.prevInert === null) entry.el.removeAttribute('inert');
          else entry.el.setAttribute('inert', entry.prevInert);
          if (entry.prevAriaHidden === null) entry.el.removeAttribute('aria-hidden');
          else entry.el.setAttribute('aria-hidden', entry.prevAriaHidden);
        }
      };
    } else if (wasMenuOpenRef.current) {
      wasMenuOpenRef.current = false;
      const targetEl = pendingFocusTargetRef.current;
      pendingFocusTargetRef.current = null;
      if (targetEl) {
        if (!targetEl.hasAttribute('tabindex')) targetEl.setAttribute('tabindex', '-1');
        targetEl.focus({ preventScroll: true });
      } else if (restoreFocusOnCloseRef.current) {
        restoreFocusOnCloseRef.current = false;
        const focusToggle = () => toggleButtonRef.current?.focus();
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(focusToggle);
        } else {
          focusToggle();
        }
      }
    }
  }, [mobileMenuOpen, closeMobileMenu]);

  useEffect(() => {
    if (effectivePath !== '/') return;

    const calculateActiveSection = () => {
      const scrollY = window.scrollY;
      const windowHeight = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;

      if (scrollY < 80) return 'about';
      if (windowHeight + scrollY >= docHeight - 80) return 'faq';

      const focalY = 220;
      if (typeof document.getElementById !== 'function') return 'about';
      for (const s of LANDING_SECTIONS) {
        const el = document.getElementById(s.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top <= focalY && r.bottom > focalY) {
          return s.id;
        }
      }

      let closest = 'about';
      let minDistance = Infinity;
      for (const s of LANDING_SECTIONS) {
        const el = document.getElementById(s.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const dist = Math.abs(r.top - focalY);
        if (dist < minDistance) {
          minDistance = dist;
          closest = s.id;
        }
      }
      return closest;
    };

    const updateActiveSection = () => {
      if (isNavigatingRef.current) return;
      setActiveSection(calculateActiveSection());
    };

    let observer: IntersectionObserver | null = null;
    let hydrateTimer: NodeJS.Timeout | null = null;

    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        () => {
          updateActiveSection();
        },
        {
          rootMargin: '-88px 0px -40% 0px',
          threshold: [0, 0.1, 0.25, 0.5, 0.75, 1.0],
        }
      );

      const observeAll = () => {
        LANDING_SECTIONS.forEach((s) => {
          const el = document.getElementById(s.id);
          if (el) observer?.observe(el);
        });
      };

      observeAll();
      hydrateTimer = setTimeout(observeAll, 250);
    }

    let ticking = false;
    const handleScroll = () => {
      if (!ticking) {
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => {
            updateActiveSection();
            ticking = false;
          });
          ticking = true;
        } else {
          updateActiveSection();
        }
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    window.addEventListener('popstate', handleScroll);
    handleScroll();

    return () => {
      if (hydrateTimer) clearTimeout(hydrateTimer);
      observer?.disconnect();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      window.removeEventListener('popstate', handleScroll);
    };
  }, [effectivePath]);

  const handleSectionNav = useCallback(
    (sectionId: string, e: React.MouseEvent) => {
      if (effectivePath === '/') {
        e.preventDefault();
        setActiveSection(sectionId);
        isNavigatingRef.current = true;
        if (navTimeoutRef.current) clearTimeout(navTimeoutRef.current);
        navTimeoutRef.current = setTimeout(() => {
          isNavigatingRef.current = false;
        }, 800);

        const el = document.getElementById(sectionId);
        if (el) {
          const prefersReduced =
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          const headerHeight = window.innerWidth < 640 ? 68 : 84;
          const targetY = Math.max(0, el.getBoundingClientRect().top + window.scrollY - headerHeight);
          window.scrollTo({
            top: targetY,
            behavior: prefersReduced ? 'auto' : 'smooth',
          });
          window.history.pushState(null, '', `#${sectionId}`);
          if (mobileMenuOpen) {
            pendingFocusTargetRef.current = el;
            closeMobileMenu(false);
          } else {
            if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
            el.focus({ preventScroll: true });
          }
        } else {
          closeMobileMenu(false);
        }
      } else {
        closeMobileMenu(false);
      }
    },
    [effectivePath, mobileMenuOpen, closeMobileMenu]
  );

  const getDesktopNavClass = (sectionId: string) => {
    const isActive = isHome && activeSection === sectionId;
    return `inline-flex items-center justify-center h-9 px-3 rounded-[10px] font-sans text-xs font-bold whitespace-nowrap transition-colors tl-focus-ring ${isActive
        ? 'text-[#142015] bg-[#EEE8D4]'
        : 'text-[#465547] hover:text-[#142015] hover:bg-[#EEE8D4]/70'
      }`;
  };

  const getMobileNavClass = (sectionId: string) => {
    const isActive = isHome && activeSection === sectionId;
    return `flex items-center h-12 min-h-[44px] px-4 rounded-[10px] font-sans font-bold text-sm transition-colors tl-focus-ring ${isActive
        ? 'text-[#142015] bg-[#EEE8D4]'
        : 'text-[#465547] hover:bg-[#EEE8D4] hover:text-[#142015]'
      }`;
  };

  const handleDisconnect = async (e: React.MouseEvent) => {
    e.preventDefault();
    await disconnectDemoOrWallet();
  };

  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 w-full bg-[#F7F0D9]/95 backdrop-blur-sm border-b border-[#263B2A]/20 pt-[env(safe-area-inset-top,0px)]"
    >
      <div className="max-w-[1360px] mx-auto px-3 sm:px-5 xl:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Clean Brand Emblem + Wordmark (no clutter badges) */}
        <Link
          ref={headerBrandRef}
          href="/"
          onClick={() => closeMobileMenu(false)}
          aria-label="TrenchLabsHQ Home"
          className="flex items-center gap-2.5 shrink-0 group rounded-[10px] tl-focus-ring"
        >
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border-2 border-[#263B2A] overflow-hidden bg-[#FFFDF2] shrink-0">
            <Image
              src="/images/brand/greg/greg-hero.webp"
              alt="Greg the Goat crest"
              width={36}
              height={36}
              className="w-full h-full object-cover object-top"
            />
          </div>
          <span className="heading-section font-bold tracking-wide text-base sm:text-xl text-[#142015] whitespace-nowrap">
            TRENCHLABS<span className="text-[#142015]">HQ</span>
          </span>
        </Link>

        {/* Center: Navigation Links */}
        <nav
          aria-label="Public Navigation"
          className="hidden lg:flex items-center gap-1 font-sans"
        >
          <Link
            href="/#about"
            onClick={(e) => handleSectionNav('about', e)}
            aria-current={isHome && activeSection === 'about' ? 'location' : undefined}
            className={getDesktopNavClass('about')}
          >
            About
          </Link>
          <Link
            href="/#the-rock"
            onClick={(e) => handleSectionNav('the-rock', e)}
            aria-current={isHome && activeSection === 'the-rock' ? 'location' : undefined}
            className={getDesktopNavClass('the-rock')}
          >
            The Rock
          </Link>
          {POST_LAUNCH && (
            <Link
              href="/#buy"
              onClick={(e) => handleSectionNav('buy', e)}
              aria-current={isHome && activeSection === 'buy' ? 'location' : undefined}
              className={getDesktopNavClass('buy')}
            >
              {ACTIVE_TOKEN_LABEL}
            </Link>
          )}
          <Link
            href="/experiments"
            aria-current={isExperimentsActive ? 'page' : undefined}
            className={`inline-flex items-center justify-center h-9 px-3 rounded-[10px] font-sans text-xs font-bold whitespace-nowrap transition-colors tl-focus-ring ${isExperimentsActive
                ? 'text-[#FFFDF2] bg-[#142015]'
                : 'text-[#465547] hover:text-[#142015] hover:bg-[#EEE8D4]/70'
              }`}
          >
            Experiments
          </Link>
          <Link
            href="/#roadmap"
            onClick={(e) => handleSectionNav('roadmap', e)}
            aria-current={isHome && activeSection === 'roadmap' ? 'location' : undefined}
            className={getDesktopNavClass('roadmap')}
          >
            Roadmap
          </Link>
          <Link
            href="/#faq"
            onClick={(e) => handleSectionNav('faq', e)}
            aria-current={isHome && activeSection === 'faq' ? 'location' : undefined}
            className={getDesktopNavClass('faq')}
          >
            FAQ
          </Link>
        </nav>

        {/* Right: Single Intentional CTA */}
        <div
          ref={headerSecondaryActionsRef}
          className="flex items-center gap-2 shrink-0"
        >
          {PRE_LAUNCH ? (
            <a
              href={communityUrl}
              target="_blank"
              rel="noreferrer"
              data-testid="header-join-herd"
              onClick={() => trackPublicEvent('community_click', { placement: 'header' })}
              className="hidden sm:inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border-2 border-[#142015] shadow-sticker font-heading text-xs tracking-[0.5px] uppercase transition-colors shrink-0 tl-focus-ring whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Join the Herd</span>
            </a>
          ) : (
            <>
              {tokenState.isBuyLive && tokenState.pumpFunUrl ? (
                <a
                  href={tokenState.pumpFunUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border border-[#263B2A]/40 font-sans text-xs font-bold uppercase tracking-wide transition-colors shrink-0 tl-focus-ring whitespace-nowrap"
                >
                  <span>Buy {tokenConfig.ticker}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  title="Available once the official Solana contract launches"
                  className="hidden sm:inline-flex items-center gap-1.5 h-10 px-4 rounded-[10px] bg-[#EEE8D4] text-[#667365] border border-[#263B2A]/25 font-sans text-xs font-bold uppercase tracking-wide cursor-not-allowed shrink-0 whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Buy {tokenConfig.ticker}</span>
                </button>
              )}

              {connected ? (
                <Link
                  href="/dashboard"
                  prefetch={false}
                  className="hidden sm:inline-flex h-10 px-3 rounded-[10px] bg-[#FFFDF2] border border-[#263B2A]/35 hover:bg-[#EEE8D4] text-[#142015] font-mono text-xs font-bold items-center gap-1.5 transition-colors shrink-0 tl-focus-ring"
                >
                  <Wallet className="w-3.5 h-3.5 text-[#142015]" aria-hidden="true" />
                  <span>{shortAddress}</span>
                </Link>
              ) : enableWalletConnect ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={connectWallet}
                  className="hidden md:inline-flex h-10 px-3 border border-[#263B2A]/35 text-[#142015] bg-[#FFFDF2] hover:bg-[#EEE8D4] font-sans text-xs font-bold"
                  title="Connect Solana Wallet"
                >
                  <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Connect Wallet</span>
                </Button>
              ) : null}

              {connected && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleDisconnect}
                  className="hidden sm:inline-flex h-10 w-10 min-h-[44px] min-w-[44px] p-0 border border-[#263B2A]/25 text-[#465547] hover:text-[#B64032] shrink-0"
                  title="Disconnect Wallet"
                  aria-label="Disconnect Wallet"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                </Button>
              )}
            </>
          )}

          {/* Mobile Navigation Toggle */}
          <Button
            ref={toggleButtonRef}
            variant="secondary"
            size="sm"
            onClick={() => (mobileMenuOpen ? closeMobileMenu(true) : setMobileMenuOpen(true))}
            className="lg:hidden h-11 w-11 min-h-[44px] min-w-[44px] p-0 text-[#142015] border border-[#263B2A]/35 bg-[#FFFDF2] hover:bg-[#EEE8D4] shrink-0"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            aria-haspopup="dialog"
            aria-label={mobileMenuOpen ? 'Close Navigation Menu' : 'Open Navigation Menu'}
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5 text-[#142015]" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {/* Dismissible backdrop */}
      {mobileMenuOpen && (
        <div
          aria-hidden="true"
          data-testid="mobile-nav-backdrop"
          onClick={() => closeMobileMenu(true)}
          className="lg:hidden fixed inset-x-0 top-16 sm:top-20 bottom-0 bg-[#142015]/45 z-30"
        />
      )}

      {/* Mobile Modal Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          ref={drawerDialogRef}
          id="mobile-navigation-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
          className="lg:hidden absolute top-full left-0 right-0 z-40 border-t border-b border-[#263B2A]/30 bg-[#FFFDF2] max-h-[calc(100dvh-4rem)] sm:max-h-[calc(100dvh-5rem)] overflow-y-auto"
        >
          <nav aria-label="Mobile Navigation" className="px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] space-y-1.5">
            <Link
              ref={firstMobileLinkRef}
              href="/#about"
              onClick={(e) => handleSectionNav('about', e)}
              aria-current={isHome && activeSection === 'about' ? 'location' : undefined}
              className={getMobileNavClass('about')}
            >
              About
            </Link>
            <Link
              href="/#the-rock"
              onClick={(e) => handleSectionNav('the-rock', e)}
              aria-current={isHome && activeSection === 'the-rock' ? 'location' : undefined}
              className={getMobileNavClass('the-rock')}
            >
              The Rock
            </Link>
            {POST_LAUNCH && (
              <Link
                href="/#buy"
                onClick={(e) => handleSectionNav('buy', e)}
                aria-current={isHome && activeSection === 'buy' ? 'location' : undefined}
                className={getMobileNavClass('buy')}
              >
                {ACTIVE_TOKEN_LABEL}
              </Link>
            )}
            <Link
              href="/experiments"
              onClick={() => closeMobileMenu(false)}
              aria-current={isExperimentsActive ? 'page' : undefined}
              className={`flex items-center h-12 min-h-[44px] px-4 rounded-[10px] font-sans font-bold text-sm transition-colors tl-focus-ring ${isExperimentsActive
                  ? 'text-[#FFFDF2] bg-[#142015]'
                  : 'text-[#465547] hover:bg-[#EEE8D4] hover:text-[#142015]'
                }`}
            >
              Experiments
            </Link>
            <Link
              href="/#roadmap"
              onClick={(e) => handleSectionNav('roadmap', e)}
              aria-current={isHome && activeSection === 'roadmap' ? 'location' : undefined}
              className={getMobileNavClass('roadmap')}
            >
              Roadmap
            </Link>
            <Link
              href="/#faq"
              onClick={(e) => handleSectionNav('faq', e)}
              aria-current={isHome && activeSection === 'faq' ? 'location' : undefined}
              className={getMobileNavClass('faq')}
            >
              FAQ
            </Link>

            <div className="pt-2 space-y-2 border-t border-[#263B2A]/15">
              <a
                href={communityUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => {
                  closeMobileMenu(false);
                  trackPublicEvent('community_click', { placement: 'mobile_nav' });
                }}
                className="flex items-center justify-between h-12 min-h-[44px] px-4 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] border-2 border-[#142015] text-[#142015] font-heading text-sm tracking-[0.5px] uppercase transition-colors tl-focus-ring"
              >
                <span className="flex items-center gap-2">
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>Join the Herd</span>
                </span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </a>
              {POST_LAUNCH && (
                <>
                  <Link
                    href="/dashboard"
                    prefetch={false}
                    onClick={() => closeMobileMenu(false)}
                    className="flex items-center justify-center gap-2 h-11 px-4 rounded-[10px] bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] font-sans text-xs font-bold uppercase tracking-wide tl-focus-ring"
                  >
                    <Wallet className="w-4 h-4" aria-hidden="true" />
                    <span>{connected ? `Dashboard (${shortAddress})` : 'Open Dashboard'}</span>
                  </Link>
                  {connected && (
                    <button
                      type="button"
                      onClick={(e) => {
                        closeMobileMenu(false);
                        void handleDisconnect(e);
                      }}
                      className="sm:hidden w-full flex items-center justify-between h-12 min-h-[44px] px-4 rounded-input bg-transparent border border-status-error/30 text-status-error hover:bg-status-error/10 font-sans font-bold text-sm uppercase tracking-wider transition-colors tl-focus-ring cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <LogOut className="w-4 h-4" aria-hidden="true" />
                        <span>Disconnect Wallet</span>
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
};

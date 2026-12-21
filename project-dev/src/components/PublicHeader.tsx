'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useGenesisBalance } from '@/context/GenesisContext';
import { HexCubeLogo } from '@/components/HexCubeLogo';
import { Button } from '@/components/ui/Button';
import { SOCIAL_LINKS, WALLET_LOCK } from '@/lib/config';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { ArrowUpRight, LogOut, Menu, Send, Wallet, X } from 'lucide-react';

const LANDING_SECTIONS = [
  { id: 'hero-section', label: 'HOME' },
  { id: 'how-it-works', label: 'HOW IT WORKS' },
  { id: 'pipeline-section', label: 'INCUBATOR' },
  { id: 'choose-your-access', label: 'MEMBERSHIP' },
] as const;

export const PublicHeader: React.FC = () => {
  const pathname = usePathname();
  const effectivePath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const isHome = effectivePath === '/';
  const isPerformanceActive = effectivePath === '/ledger';
  const isScannerActive = effectivePath === '/scanner';
  const { connected, shortAddress, connectWallet, disconnectDemoOrWallet } = useGenesisBalance();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLocalhost, setIsLocalhost] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('hero-section');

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

  // Keyboard handling while modal mobile drawer is open: Escape dismissal + strict Tab/Shift+Tab containment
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

  // Manage modal drawer focus, background inert/aria-hidden isolation, scroll lock, and desktop resize cleanup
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

      // Isolate sibling layout regions (skip link, <main>, <footer>) from pointer, keyboard, and AT
      const layoutParent = headerRef.current?.parentElement;
      if (layoutParent) {
        for (const child of Array.from(layoutParent.children)) {
          if (child !== headerRef.current) {
            markInert(child);
          }
        }
      }

      // Isolate non-toggle header elements (brand link, wallet/CTA controls) while keeping X toggle clickable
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
        if (timerId !== null) {
          globalThis.clearTimeout(timerId);
        }
        document.body.style.overflow = prevOverflow;
        for (const { el, prevInert, prevAriaHidden } of touchedElements) {
          if (prevInert === null) el.removeAttribute('inert');
          else el.setAttribute('inert', prevInert);
          if (prevAriaHidden === null) el.removeAttribute('aria-hidden');
          else el.setAttribute('aria-hidden', prevAriaHidden);
        }
        mq?.removeEventListener?.('change', handleBreakpoint);
        window.removeEventListener('resize', handleResize);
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

  // Section Observer & Scroll Tracking on the homepage
  useEffect(() => {
    if (effectivePath !== '/') return;

    const calculateActiveSection = () => {
      const scrollY = window.scrollY;
      const windowHeight = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;

      // 1. Top of page boundary -> HOME
      if (scrollY < 80) {
        return 'hero-section';
      }

      // 2. Bottom of page boundary -> MEMBERSHIP (last section)
      if (windowHeight + scrollY >= docHeight - 80) {
        return 'choose-your-access';
      }

      // 3. Focal point scan: check which section covers the focal point (220px below top)
      const focalY = 220;
      if (typeof document.getElementById !== 'function') return 'hero-section';
      for (const s of LANDING_SECTIONS) {
        const el = document.getElementById(s.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.top <= focalY && r.bottom > focalY) {
          return s.id;
        }
      }

      // 4. Fallback: closest section top to focalY
      let closest = 'hero-section';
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

    // Initial check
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
    return `inline-flex items-center justify-center h-10 px-1.5 xl:px-2.5 rounded-input uppercase font-sans text-[11px] xl:text-xs font-extrabold whitespace-nowrap transition-colors tl-focus-ring ${isActive
        ? 'text-mint-400 font-black bg-elevated border border-accent shadow-none'
        : 'text-text-secondary hover:text-text-primary hover:bg-elevated border border-transparent'
      }`;
  };

  const getMobileNavClass = (sectionId: string) => {
    const isActive = isHome && activeSection === sectionId;
    return `flex items-center h-12 min-h-[44px] px-4 rounded-input font-sans font-bold text-sm uppercase tracking-wider transition-colors tl-focus-ring ${isActive
        ? 'text-mint-400 font-black bg-elevated border border-accent'
        : 'text-text-secondary hover:bg-elevated hover:text-text-primary border border-transparent'
      }`;
  };

  const handleDisconnect = async (e: React.MouseEvent) => {
    e.preventDefault();
    await disconnectDemoOrWallet();
  };

  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  return (
    <header ref={headerRef} className="sticky top-0 z-40 w-full bg-canvas border-b border-default pt-[env(safe-area-inset-top,0px)]">
      <div className="max-w-[1360px] mx-auto px-3 sm:px-5 xl:px-8 h-16 sm:h-20 flex items-center justify-between gap-1.5 sm:gap-2.5 xl:gap-3">
        {/* Left: Hex Cube Icon + Bold TrenchLabsHQ Wordmark */}
        <Link
          ref={headerBrandRef}
          href="/"
          onClick={() => closeMobileMenu(false)}
          aria-label="TrenchLabsHQ Home"
          className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 group rounded-input tl-focus-ring"
        >
          <HexCubeLogo className="w-7 h-7 sm:w-8 sm:h-8 xl:w-9 xl:h-9 shrink-0" />
          <span className="font-sans font-extrabold tracking-tight text-sm xs:text-base sm:text-lg xl:text-2xl text-text-primary whitespace-nowrap">
            Trench<span className="text-mint-400">Labs</span>HQ
          </span>
        </Link>

        {/* Center: Clean Navigation Menu Tabs (Desktop) */}
        <nav
          aria-label="Public Navigation"
          className="hidden lg:flex items-center gap-0.5 xl:gap-1 font-sans text-[11px] xl:text-xs font-extrabold uppercase tracking-normal"
        >
          <Link
            href="/#hero-section"
            onClick={(e) => handleSectionNav('hero-section', e)}
            aria-current={isHome && activeSection === 'hero-section' ? 'location' : undefined}
            className={getDesktopNavClass('hero-section')}
          >
            HOME
          </Link>
          <Link
            href="/#how-it-works"
            onClick={(e) => handleSectionNav('how-it-works', e)}
            aria-current={isHome && activeSection === 'how-it-works' ? 'location' : undefined}
            className={getDesktopNavClass('how-it-works')}
          >
            HOW IT WORKS
          </Link>
          <Link
            href="/#pipeline-section"
            onClick={(e) => handleSectionNav('pipeline-section', e)}
            aria-current={isHome && activeSection === 'pipeline-section' ? 'location' : undefined}
            className={getDesktopNavClass('pipeline-section')}
          >
            INCUBATOR
          </Link>
          <Link
            href="/#choose-your-access"
            onClick={(e) => handleSectionNav('choose-your-access', e)}
            aria-current={isHome && activeSection === 'choose-your-access' ? 'location' : undefined}
            className={getDesktopNavClass('choose-your-access')}
          >
            MEMBERSHIP
          </Link>
          <Link
            href="/ledger"
            aria-current={isPerformanceActive ? 'page' : undefined}
            className={`inline-flex items-center justify-center h-10 px-1.5 xl:px-2.5 rounded-input uppercase font-sans text-[11px] xl:text-xs font-extrabold whitespace-nowrap transition-colors tl-focus-ring ${isPerformanceActive
                ? 'text-mint-400 font-black bg-elevated border border-accent shadow-none'
                : 'text-text-secondary hover:text-text-primary hover:bg-elevated border border-transparent'
              }`}
          >
            PERFORMANCE
          </Link>
          <Link
            href="/scanner"
            aria-current={isScannerActive ? 'page' : undefined}
            className={`inline-flex items-center justify-center h-10 px-1.5 xl:px-2.5 rounded-input uppercase font-sans text-[11px] xl:text-xs font-extrabold whitespace-nowrap transition-colors tl-focus-ring ${isScannerActive
                ? 'text-mint-400 font-black bg-elevated border border-accent shadow-none'
                : 'text-text-secondary hover:text-text-primary hover:bg-elevated border border-transparent'
              }`}
          >
            SCANNER
          </Link>
        </nav>

        {/* Right: Community CTA, Wallet Connect & Mobile Hamburger Toggle */}
        <div
          ref={headerSecondaryActionsRef}
          className="flex items-center gap-1.5 sm:gap-2.5 xl:gap-3 shrink-0"
        >
          {/* Secondary CTA in Header so Landing page maintains single primary bg-mint-400 button in Hero */}
          <a
            href={communityUrl}
            target="_blank"
            rel="noreferrer"
            onClick={() => trackPublicEvent('community_click', { placement: 'header' })}
            className="hidden sm:inline-flex items-center gap-1.5 h-10 px-2 xl:px-3 rounded-input bg-transparent text-mint-400 border border-accent hover:bg-mint-900/40 hover:border-mint-500 active:bg-mint-900/60 font-sans text-xs font-black uppercase tracking-wide transition-colors cursor-pointer shrink-0 tl-focus-ring whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
            <span>JOIN COMMUNITY</span>
            <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5] shrink-0" aria-hidden="true" />
          </a>

          {/* Wallet State: Link verified users to Dashboard, or offer direct Connect / Check Access CTA */}
          {connected ? (
            <Link
              href="/dashboard"
              prefetch={false}
              className="h-10 px-2 sm:px-3 xl:px-4 rounded-input bg-surface border border-mint-700 hover:border-mint-500 text-text-primary font-sans text-xs xl:text-sm font-bold uppercase tracking-wide inline-flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer shrink-0 tl-focus-ring whitespace-nowrap"
            >
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] text-mint-400 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">DASHBOARD ({shortAddress})</span>
              <span className="xl:hidden">{shortAddress}</span>
            </Link>
          ) : enableWalletConnect ? (
            <Button
              variant="secondary"
              size="md"
              onClick={connectWallet}
              className="h-10 px-2.5 sm:px-4 xl:px-5 text-xs xl:text-sm font-black uppercase tracking-wide gap-1.5 sm:gap-2 shrink-0 border border-mint-700 text-mint-400 bg-transparent hover:bg-mint-900/40 hover:border-mint-500"
              title="Connect Solana Wallet"
            >
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
              <span>CONNECT WALLET</span>
            </Button>
          ) : (
            <Link
              href="/dashboard"
              prefetch={false}
              title="Connect your Solana wallet in Dashboard to verify $H42 access"
              className="h-10 px-2.5 sm:px-3.5 xl:px-4 rounded-input bg-transparent border border-mint-700 hover:bg-mint-900/40 hover:border-mint-500 text-mint-400 font-sans text-[11px] xl:text-xs font-black uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 tl-focus-ring whitespace-nowrap"
            >
              <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">CHECK ACCESS</span>
              <span className="xl:hidden">ACCESS</span>
            </Link>
          )}

          {connected && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDisconnect}
              className="hidden sm:inline-flex h-10 w-10 min-h-[44px] min-w-[44px] p-0 border border-default text-text-secondary hover:text-status-error shrink-0"
              title="Disconnect Wallet"
              aria-label="Disconnect Wallet"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </Button>
          )}

          {/* Mobile Navigation Toggle Button */}
          <Button
            ref={toggleButtonRef}
            variant="secondary"
            size="sm"
            onClick={() => (mobileMenuOpen ? closeMobileMenu(true) : setMobileMenuOpen(true))}
            className="lg:hidden h-11 w-11 min-h-[44px] min-w-[44px] p-0 text-text-primary border border-default bg-surface hover:bg-elevated shrink-0"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            aria-haspopup="dialog"
            aria-label={mobileMenuOpen ? 'Close Navigation Menu' : 'Open Navigation Menu'}
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5 text-mint-400" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {/* Dismissible backdrop below header when mobile drawer is open */}
      {mobileMenuOpen && (
        <div
          aria-hidden="true"
          data-testid="mobile-nav-backdrop"
          onClick={() => closeMobileMenu(true)}
          className="lg:hidden fixed inset-x-0 top-16 sm:top-20 bottom-0 bg-canvas/80 z-30"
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
          className="lg:hidden absolute top-full left-0 right-0 z-40 border-t border-b border-default bg-surface max-h-[calc(100dvh-4rem)] sm:max-h-[calc(100dvh-5rem)] overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-150"
        >
          <nav aria-label="Mobile Navigation" className="px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] space-y-2">
            <Link
              ref={firstMobileLinkRef}
              href="/#hero-section"
              onClick={(e) => handleSectionNav('hero-section', e)}
              aria-current={isHome && activeSection === 'hero-section' ? 'location' : undefined}
              className={getMobileNavClass('hero-section')}
            >
              HOME
            </Link>
            <Link
              href="/#how-it-works"
              onClick={(e) => handleSectionNav('how-it-works', e)}
              aria-current={isHome && activeSection === 'how-it-works' ? 'location' : undefined}
              className={getMobileNavClass('how-it-works')}
            >
              HOW IT WORKS
            </Link>
            <Link
              href="/#pipeline-section"
              onClick={(e) => handleSectionNav('pipeline-section', e)}
              aria-current={isHome && activeSection === 'pipeline-section' ? 'location' : undefined}
              className={getMobileNavClass('pipeline-section')}
            >
              INCUBATOR
            </Link>
            <Link
              href="/#choose-your-access"
              onClick={(e) => handleSectionNav('choose-your-access', e)}
              aria-current={isHome && activeSection === 'choose-your-access' ? 'location' : undefined}
              className={getMobileNavClass('choose-your-access')}
            >
              MEMBERSHIP
            </Link>
            <Link
              href="/ledger"
              onClick={() => setMobileMenuOpen(false)}
              aria-current={isPerformanceActive ? 'page' : undefined}
              className={`flex items-center h-12 min-h-[44px] px-4 rounded-input font-sans font-bold text-sm hover:bg-elevated hover:text-text-primary transition-colors uppercase tracking-wider tl-focus-ring ${isPerformanceActive
                  ? 'text-mint-400 font-black bg-elevated border border-accent'
                  : 'text-text-secondary border border-transparent'
                }`}
            >
              PERFORMANCE
            </Link>
            <Link
              href="/scanner"
              onClick={() => setMobileMenuOpen(false)}
              aria-current={isScannerActive ? 'page' : undefined}
              className={`flex items-center h-12 min-h-[44px] px-4 rounded-input font-sans font-bold text-sm hover:bg-elevated hover:text-text-primary transition-colors uppercase tracking-wider tl-focus-ring ${isScannerActive
                  ? 'text-mint-400 font-black bg-elevated border border-accent'
                  : 'text-text-secondary border border-transparent'
                }`}
            >
              SCANNER
            </Link>
            <div className="pt-2 space-y-2">
              <a
                href={communityUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => {
                  setMobileMenuOpen(false);
                  trackPublicEvent('community_click', { placement: 'mobile_nav' });
                }}
                className="flex items-center justify-between h-12 min-h-[44px] px-4 rounded-input bg-transparent border border-accent text-mint-400 hover:bg-mint-900/40 hover:border-mint-500 font-sans font-black text-sm uppercase tracking-wider transition-colors tl-focus-ring"
              >
                <span className="flex items-center gap-2">
                  <Send className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>JOIN COMMUNITY</span>
                </span>
                <ArrowUpRight className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
              </a>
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
                    <span>DISCONNECT WALLET</span>
                  </span>
                </button>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
};

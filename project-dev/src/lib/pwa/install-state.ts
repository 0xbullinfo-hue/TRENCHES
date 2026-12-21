export type PwaInstallPlatform =
  | 'ios_safari'
  | 'android_chromium'
  | 'desktop_chromium'
  | 'other';

export type PwaDisplayMode = 'standalone' | 'browser';

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

function getSafeWindow(win?: Window): Window | undefined {
  if (win) return win;
  return typeof window !== 'undefined' ? window : undefined;
}

function getSafeNavigator(nav?: Navigator): NavigatorWithStandalone | undefined {
  if (nav) return nav as NavigatorWithStandalone;
  return typeof navigator !== 'undefined' ? (navigator as NavigatorWithStandalone) : undefined;
}

function getSafeDocument(doc?: Document): Document | undefined {
  if (doc) return doc;
  return typeof document !== 'undefined' ? document : undefined;
}

function matchesMedia(win: Window | undefined, query: string): boolean {
  if (!win || typeof win.matchMedia !== 'function') return false;
  try {
    return Boolean(win.matchMedia(query).matches);
  } catch {
    return false;
  }
}

/**
 * SSR-safe standalone display detection supporting Chromium (`display-mode: standalone` /
 * `window-controls-overlay`) and iOS Safari (`navigator.standalone === true`).
 */
export function isStandaloneDisplayMode(win?: Window, nav?: Navigator): boolean {
  const w = getSafeWindow(win);
  const n = getSafeNavigator(nav);

  if (n?.standalone === true) return true;
  if (matchesMedia(w, '(display-mode: standalone)')) return true;
  if (matchesMedia(w, '(display-mode: window-controls-overlay)')) return true;
  return false;
}

/**
 * Identifies the platform installation flow without assuming a specific browser vendor API.
 * Correctly detects iPadOS desktop-class UAs (`Macintosh` with `maxTouchPoints > 1`).
 */
export function detectInstallPlatform(nav?: Navigator): PwaInstallPlatform {
  const n = getSafeNavigator(nav);
  if (!n) return 'other';

  const ua = n.userAgent || '';
  const maxTouchPoints = typeof n.maxTouchPoints === 'number' ? n.maxTouchPoints : 0;

  const isIosDevice =
    /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  const isIosExcludedBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  if (isIosDevice && /Safari/i.test(ua) && !isIosExcludedBrowser) {
    return 'ios_safari';
  }

  const isAndroid = /Android/i.test(ua);
  const isChromium = /Chrome|Chromium|EdgA|Edg\//i.test(ua) && !/OPR|SamsungBrowser/i.test(ua);
  if (isAndroid && isChromium) {
    return 'android_chromium';
  }
  if (!isAndroid && !isIosDevice && isChromium) {
    return 'desktop_chromium';
  }

  return 'other';
}

/**
 * Writes `data-display-mode="standalone" | "browser"` onto `<html>` for CSS/layout hooks
 * without surfacing any forced install prompt or banner.
 */
export function syncStandaloneDisplayAttribute(
  doc?: Document,
  win?: Window,
  nav?: Navigator
): PwaDisplayMode {
  const mode: PwaDisplayMode = isStandaloneDisplayMode(win, nav) ? 'standalone' : 'browser';
  const d = getSafeDocument(doc);
  if (d?.documentElement?.dataset) {
    d.documentElement.dataset.displayMode = mode;
  }
  return mode;
}

/**
 * Subscribes to runtime `display-mode` transitions (using both modern `addEventListener`
 * and legacy Safari `addListener`) and returns a cleanup callback.
 */
export function subscribeStandaloneDisplayMode(
  onChange: (mode: PwaDisplayMode) => void,
  win?: Window,
  nav?: Navigator
): () => void {
  const w = getSafeWindow(win);
  if (!w || typeof w.matchMedia !== 'function') {
    return () => {};
  }

  const queries = ['(display-mode: standalone)', '(display-mode: window-controls-overlay)'];
  const cleanups: Array<() => void> = [];

  for (const query of queries) {
    let mql: MediaQueryList | null = null;
    try {
      mql = w.matchMedia(query);
    } catch {
      mql = null;
    }
    if (!mql) continue;

    const handleChange = () => {
      onChange(isStandaloneDisplayMode(w, nav) ? 'standalone' : 'browser');
    };

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      cleanups.push(() => mql?.removeEventListener('change', handleChange));
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handleChange);
      cleanups.push(() => mql?.removeListener(handleChange));
    }
  }

  return () => {
    for (const fn of cleanups) fn();
  };
}

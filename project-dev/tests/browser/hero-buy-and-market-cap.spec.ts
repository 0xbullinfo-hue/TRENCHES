import { test, expect } from '@playwright/test';

const OFFICIAL_CA = '4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump';
const PUMP_URL = `https://pump.fun/coin/${OFFICIAL_CA}`;
const DEXSCREENER_URL = `https://dexscreener.com/solana/${OFFICIAL_CA}`;
const SOLSCAN_URL = `https://solscan.io/token/${OFFICIAL_CA}`;

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-320', width: 320, height: 700 },
] as const;

test.describe('Hero & Buy Section Official $GGOAT CA, Copy, and Links Verification', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.name}: hero CA + copy + links, footer-green Buy $GGOAT, buy section parity, zero legacy leaks or overflow`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      // Stub clipboard so copy verification is deterministic in headless Chromium across all viewports
      await page.addInitScript(() => {
        (window as unknown as { __copiedText?: string }).__copiedText = '';
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              (window as unknown as { __copiedText?: string }).__copiedText = text;
            },
          },
        });
      });

      const res = await page.goto('/', { waitUntil: 'domcontentloaded' });
      expect(res?.status()).toBe(200);

      const badge = page.getByTestId('hero-market-cap-badge');
      const followX = page.locator('#hero-section a[href="https://x.com/TrenchLabsHQ"]');
      const meetGreg = page.locator('#hero-section a[href="/#about"]');
      const buyToken = page.getByTestId('hero-buy-token');
      const heroCaBar = page.getByTestId('token-contract-bar-hero');
      const heroCaVal = page.getByTestId('token-ca-value-hero');
      const heroCopyBtn = page.getByTestId('copy-ca-button-hero');
      const heroDexLink = page.getByTestId('token-dexscreener-link-hero');
      const heroSolscanLink = page.getByTestId('token-solscan-link-hero');
      const footer = page.locator('footer');

      await expect(badge).toBeVisible();
      await expect(followX).toBeVisible();
      await expect(meetGreg).toBeVisible();
      await expect(buyToken).toBeVisible();
      await expect(buyToken).toHaveAttribute('href', PUMP_URL);
      await expect(buyToken).toContainText('Buy $GGOAT');

      // Hero Buy $GGOAT matches footer green background color rgb(20, 32, 21) (#142015)
      const [buyBg, footerBg] = await Promise.all([
        buyToken.evaluate((el) => getComputedStyle(el).backgroundColor),
        footer.evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(buyBg).toBe(footerBg);

      // Badge sits vertically above all three CTA buttons and matches row width
      const [badgeBox, followBox, meetBox, buyBox] = await Promise.all([
        badge.boundingBox(),
        followX.boundingBox(),
        meetGreg.boundingBox(),
        buyToken.boundingBox(),
      ]);
      expect(badgeBox && followBox && meetBox && buyBox).toBeTruthy();
      expect(badgeBox!.y + badgeBox!.height).toBeLessThanOrEqual(followBox!.y + 1);
      expect(badgeBox!.y + badgeBox!.height).toBeLessThanOrEqual(meetBox!.y + 1);
      expect(badgeBox!.y + badgeBox!.height).toBeLessThanOrEqual(buyBox!.y + 1);

      if (vp.width >= 1024) {
        expect(buyBox!.x).toBeGreaterThan(meetBox!.x);
        expect(Math.abs(buyBox!.y - meetBox!.y)).toBeLessThan(8);
        const rowRight = buyBox!.x + buyBox!.width;
        const rowWidth = rowRight - followBox!.x;
        expect(Math.abs(badgeBox!.x - followBox!.x)).toBeLessThanOrEqual(2);
        expect(Math.abs(badgeBox!.width - rowWidth)).toBeLessThanOrEqual(2);
      } else {
        expect(Math.abs(badgeBox!.x - followBox!.x)).toBeLessThanOrEqual(2);
        expect(Math.abs(badgeBox!.width - followBox!.width)).toBeLessThanOrEqual(2);
      }

      // Hero CA display, copy button, and external links
      await expect(heroCaBar).toBeVisible();
      await expect(heroCaBar).toContainText('GGOAT CONTRACT ADDRESS');
      await expect(heroCaVal).toHaveText(OFFICIAL_CA);
      await expect(heroDexLink).toHaveAttribute('href', DEXSCREENER_URL);
      await expect(heroSolscanLink).toHaveAttribute('href', SOLSCAN_URL);

      await heroCopyBtn.click();
      await expect(heroCopyBtn).toContainText('COPIED');
      const copiedHero = await page.evaluate(
        () => (window as unknown as { __copiedText?: string }).__copiedText
      );
      expect(copiedHero).toBe(OFFICIAL_CA);

      // Buy Section (#buy) displays CA bar + BUY $GGOAT Pump.fun CTA + DEX Screener + Solscan
      const buySection = page.locator('#buy');
      await buySection.scrollIntoViewIfNeeded();
      await expect(page.getByTestId('token-contract-bar-buy')).toBeVisible();
      await expect(page.getByTestId('token-ca-value-buy')).toHaveText(OFFICIAL_CA);
      await expect(page.getByTestId('token-dexscreener-link-buy')).toHaveAttribute(
        'href',
        DEXSCREENER_URL
      );
      await expect(page.getByTestId('token-solscan-link-buy')).toHaveAttribute(
        'href',
        SOLSCAN_URL
      );
      const buySectionCta = page.getByTestId('buy-section-pump-cta');
      await expect(buySectionCta).toBeVisible();
      await expect(buySectionCta).toHaveAttribute('href', PUMP_URL);
      await expect(buySectionCta).toContainText('Buy $GGOAT');

      // Zero legacy ticker/CA leaks or wallet connection prompts
      const bodyText = await page.locator('body').innerText();
      expect(bodyText).not.toContain('$H42');
      expect(bodyText).not.toContain('EM9M8Rax');
      expect(bodyText).not.toContain('Connect Wallet');

      // Zero horizontal overflow
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(hasOverflow, `${vp.name} horizontal overflow`).toBe(false);
    });
  }
});

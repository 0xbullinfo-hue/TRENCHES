import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';

const dom = installDomShim();
globalThis.self = globalThis;

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = React;

const tailwindConfig = (await import('../../tailwind.config.ts')).default;
const {
  GRAPHITE_SURFACES,
  INK_SURFACES,
  MINT_PALETTE,
  INK_TEXT_COLORS,
  INK_STATUS_COLORS,
  INK_FOCUS_RING,
  INK_LAYOUT,
  INK_BUTTON_RECIPES,
  INK_INPUT_RECIPES,
  INK_BADGE_RECIPES,
} = await import('../../src/lib/theme/inkTokens.ts');
const { Button } = await import('../../src/components/ui/Button.tsx');
const { Card } = await import('../../src/components/ui/Card.tsx');
const { Input } = await import('../../src/components/ui/Input.tsx');
const { Badge } = await import('../../src/components/ui/Badge.tsx');

test('Phase 1 [1/4]: Graphite × Mint Color System v1.0 exact hex tokens are defined additively alongside legacy tokens', () => {
  const expectedGraphite = {
    graphite950: '#09090C',
    graphite900: '#0E0E10',
    graphite850: '#121216',
    graphite800: '#16161A',
    graphite750: '#1C1C22',
    graphite700: '#22222A',
    graphite600: '#2E2E38',
    graphite500: '#4A4A56',
  };
  const expectedInk = {
    ink950: '#060D17',
    ink900: '#0A1628',
    ink850: '#0D1B30',
    ink800: '#101F38',
    ink750: '#142640',
    ink700: '#1A2E4D',
    ink600: '#243B5C',
    ink500: '#3A5170',
  };
  const expectedMint = {
    mint50: '#E8FFF7',
    mint100: '#C4FFE9',
    mint200: '#9BFAD5',
    mint300: '#6FF0BE',
    mint400: '#4BE5A8',
    mint500: '#2BD696',
    mint600: '#1DB47C',
    mint700: '#169165',
    mint800: '#0F6E4D',
    mint900: '#094B34',
  };
  assert.deepEqual(GRAPHITE_SURFACES, expectedGraphite);
  assert.deepEqual(INK_SURFACES, expectedInk);
  assert.deepEqual(MINT_PALETTE, expectedMint);
  assert.deepEqual(INK_TEXT_COLORS, {
    primary: '#E0F5EC',
    accent: '#4BE5A8',
    secondary: '#8DB8A8',
    tertiary: '#6A9686',
    disabled: '#3F5A50',
    inverse: '#0E0E10',
  });
  assert.deepEqual(INK_STATUS_COLORS, {
    success: '#4BE5A8',
    warning: '#F5B850',
    error: '#F87171',
    info: '#5BA9E8',
  });

  const globalsCss = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');
  for (const hex of Object.values(expectedGraphite).concat(Object.values(expectedMint))) {
    assert.ok(globalsCss.includes(hex), `globals.css must declare ${hex}`);
  }
  assert.ok(globalsCss.includes('--brand-primary: #34D399'), 'Legacy CSS variables must be preserved before Phase H');
  assert.ok(globalsCss.includes('--graphite-900: #0E0E10'));
  assert.ok(globalsCss.includes('--mint-400: #4BE5A8'));
  assert.ok(globalsCss.includes('.tl-focus-ring'));
});

test('Phase 1 [2/4]: tailwind.config.ts extends graphite, mint, text-*, and status tokens while preserving legacy palette', () => {
  const colors = tailwindConfig.theme.extend.colors;
  const bgColors = tailwindConfig.theme.extend.backgroundColor;
  assert.equal(bgColors.canvas, '#0E0E10');
  assert.equal(bgColors.surface, '#16161A');
  assert.equal(bgColors.elevated, '#1C1C22');
  assert.equal(bgColors.input, '#09090C');
  assert.equal(colors.graphite[950], '#09090C');
  assert.equal(colors.graphite[900], '#0E0E10');
  assert.equal(colors.graphite[500], '#4A4A56');
  assert.equal(colors.mint[50], '#E8FFF7');
  assert.equal(colors.mint[400], '#4BE5A8');
  assert.equal(colors.mint[900], '#094B34');
  assert.equal(colors['text-primary'], '#E0F5EC');
  assert.equal(colors['text-inverse'], '#0E0E10');
  assert.equal(colors.status.warning, '#F5B850');
  assert.equal(colors.status.error, '#F87171');
  assert.equal(colors.status.info, '#5BA9E8');
});

test('Phase 1 [3/4]: Component recipes obey Graphite × Mint Color System v1.0 (zero neon glow, zero mint card background, focus ring)', () => {
  assert.ok(INK_FOCUS_RING.includes('focus:ring-2'));
  assert.ok(INK_FOCUS_RING.includes('focus:ring-focus'));
  assert.ok(!INK_LAYOUT.card.includes('bg-mint'));
  assert.ok(!INK_LAYOUT.card.includes('backdrop-blur'));
  assert.ok(!INK_BUTTON_RECIPES.variants.primary.includes('border-mint'));
  assert.ok(INK_BUTTON_RECIPES.variants.primary.includes('text-text-inverse'));
  assert.ok(INK_BUTTON_RECIPES.sizes.sm.includes('h-10'));
  assert.ok(INK_BUTTON_RECIPES.sizes.hero.includes('h-12'));
  assert.ok(INK_INPUT_RECIPES.base.includes('bg-input'));
  assert.ok(INK_BADGE_RECIPES.variants.success.includes('text-mint-300'));
});

test('Phase 1 [4/4]: Extended Button, Card, Input, and Badge primitives render cleanly for Graphite × Mint theme', async () => {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(
      React.createElement(
        Card,
        { theme: 'ink', padding: 'md', 'data-testid': 'ink-card' },
        React.createElement(Button, { theme: 'ink', variant: 'primary', size: 'hero', 'data-testid': 'ink-btn' }, 'Begin'),
        React.createElement(Input, { theme: 'ink', error: true, placeholder: '0x...', 'data-testid': 'ink-input' }),
        React.createElement(Badge, { variant: 'success', 'data-testid': 'ink-badge' }, 'LIVE')
      )
    );
  });

  try {
    const card = container.querySelector('[data-testid="ink-card"]');
    const btn = container.querySelector('[data-testid="ink-btn"]');
    const input = container.querySelector('[data-testid="ink-input"]');
    const badge = container.querySelector('[data-testid="ink-badge"]');

    assert.ok(card.className.includes('bg-surface'));
    assert.ok(!card.className.includes('bg-mint'));
    assert.ok(btn.className.includes('bg-mint-400'));
    assert.ok(btn.className.includes('text-text-inverse'));
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.ok(input.className.includes('border-status-error'));
    assert.ok(badge.className.includes('text-mint-300'));
  } finally {
    await act(async () => {
      root.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});

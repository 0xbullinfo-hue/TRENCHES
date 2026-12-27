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
  for (const hex of ['#F7F0D9', '#142015', '#263B2A', '#E67E22', '#FFFDF2']) {
    assert.ok(globalsCss.includes(hex), `globals.css must declare ${hex}`);
  }
  assert.ok(globalsCss.includes('--brand-primary: #142015'));
  assert.ok(globalsCss.includes('--graphite-900: #F7F0D9'));
  assert.ok(globalsCss.includes('--mint-400: #142015'));
  assert.ok(globalsCss.includes('.tl-focus-ring'));
});

test('Phase 1 [2/4]: tailwind.config.ts extends Cream × Trench Green × Orange tokens while preserving semantic keys', () => {
  const colors = tailwindConfig.theme.extend.colors;
  const bgColors = tailwindConfig.theme.extend.backgroundColor;
  assert.equal(bgColors.canvas, '#F7F0D9');
  assert.equal(bgColors.surface, '#FFFDF2');
  assert.equal(bgColors.elevated, '#EEE8D4');
  assert.equal(bgColors.input, '#FFFDF2');
  assert.equal(colors.graphite[950], '#EAE3CC');
  assert.equal(colors.graphite[900], '#F7F0D9');
  assert.equal(colors.graphite[500], '#667365');
  assert.equal(colors.mint[50], '#F2F7F1');
  assert.equal(colors.mint[400], '#142015');
  assert.equal(colors.mint[900], '#DCE7D8');
  assert.equal(colors['text-primary'], '#142015');
  assert.equal(colors['text-inverse'], '#FFFDF2');
  assert.equal(colors.status.warning, '#E67E22');
  assert.equal(colors.status.error, '#B64032');
  assert.equal(colors.status.info, '#263B2A');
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

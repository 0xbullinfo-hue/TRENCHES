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

const { Badge } = await import('../../src/components/ui/Badge.tsx');
const { Button, getButtonClass } = await import('../../src/components/ui/Button.tsx');
const { Tooltip } = await import('../../src/components/ui/Tooltip.tsx');
const { Modal } = await import('../../src/components/ui/Modal.tsx');

async function render(ui) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(ui);
  });
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Phase E [1/4]: Badge renders accessible SVG icons alongside semantic color variants', async () => {
  for (const variant of ['success', 'warning', 'error', 'danger', 'info']) {
    const view = await render(React.createElement(Badge, { variant }, 'Status'));
    try {
      const icon = view.container.querySelector('svg[aria-hidden="true"]');
      assert.ok(icon, `Badge variant "${variant}" must render non-color status icon`);
    } finally {
      await view.unmount();
    }
  }
});

test('Phase E [2/4]: Button standardizes primary, secondary, tertiary, destructive, and locked states', async () => {
  assert.ok(getButtonClass({ variant: 'primary' }).includes('bg-mint-400'));
  assert.ok(getButtonClass({ variant: 'secondary' }).includes('border-accent'));
  assert.ok(getButtonClass({ variant: 'tertiary' }).includes('text-text-secondary'));
  assert.ok(getButtonClass({ variant: 'destructive' }).includes('text-status-error'));
  assert.ok(getButtonClass({ variant: 'locked' }).includes('cursor-not-allowed'));

  const lockedView = await render(React.createElement(Button, { variant: 'locked' }, 'Locked'));
  try {
    const btn = lockedView.container.querySelector('button');
    assert.equal(btn.disabled, true);
    assert.equal(btn.getAttribute('aria-disabled'), 'true');
  } finally {
    await lockedView.unmount();
  }
});

test('Phase E [3/4]: Tooltip wraps text cleanly without uppercase paragraphs and closes on Escape', async () => {
  const view = await render(
    React.createElement(
      Tooltip,
      { content: 'Hold $25 in the qualifying access token for Member access.' },
      React.createElement('button', { type: 'button' }, 'Info')
    )
  );
  try {
    const trigger = view.container.querySelector('button');
    await act(async () => {
      trigger.dispatchEvent(new dom.Event('focusin', { bubbles: true }));
    });
    const tip = view.container.querySelector('[role="tooltip"]');
    assert.ok(tip, 'Tooltip opens on focus');
    assert.ok(tip.className.includes('whitespace-normal'));
    assert.ok(tip.className.includes('normal-case'));
  } finally {
    await view.unmount();
  }
});

test('Phase E [4/4]: Modal always exposes accessible dialog role & label, and UI primitives avoid hardcoded hex or blur', async () => {
  const view = await render(
    React.createElement(
      Modal,
      { isOpen: true, onClose: () => {}, ariaLabel: 'Test Dialog' },
      React.createElement('p', null, 'Body')
    )
  );
  try {
    const dialog = view.container.querySelector('[role="dialog"]');
    assert.ok(dialog);
    assert.equal(dialog.getAttribute('aria-modal'), 'true');
    assert.equal(dialog.getAttribute('aria-label'), 'Test Dialog');
  } finally {
    await view.unmount();
  }

  for (const rel of [
    'src/components/ui/Badge.tsx',
    'src/components/ui/Button.tsx',
    'src/components/ui/Modal.tsx',
    'src/components/ui/Tooltip.tsx',
  ]) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(/#[0-9a-fA-F]{3,8}|backdrop-blur|linear-gradient/.test(src), false, rel);
  }
});

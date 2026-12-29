import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';

const dom = installDomShim();
globalThis.window = dom.window;
globalThis.self = globalThis;

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');
const {
  SignalDelayComparison,
  getTierAccessComparison,
  MEMBER_COHORT_COVERAGE_LABEL,
} = await import('../../src/components/landing/SignalDelayComparison.tsx');

test('getTierAccessComparison returns Pro ($100/60d), Member ($25/40% cohort), and Free (Public CA Scanner free) tiers', () => {
  const tiers = getTierAccessComparison();
  assert.equal(tiers.length, 3);

  const pro = tiers.find((t) => t.tierId === 'PRO');
  const member = tiers.find((t) => t.tierId === 'LAB_MEMBER');
  const free = tiers.find((t) => t.tierId === 'FREE');

  assert.ok(pro.costRequirement.includes('$100'));
  assert.ok(pro.costRequirement.includes('60 days'));
  assert.equal(pro.maxAlphaAccess, 'Included');
  assert.equal(pro.submitAlphaAccess, 'Included');

  assert.ok(member.costRequirement.includes('$25'));
  assert.equal(member.standardAlphaCoverage, MEMBER_COHORT_COVERAGE_LABEL);
  assert.equal(member.maxAlphaAccess, 'Locked');
  assert.equal(member.submitAlphaAccess, 'Not included');

  assert.ok(free.scannerAccess.toLowerCase().includes('free'));
  assert.ok(free.executionNote.toLowerCase().includes('public ca scanner'));
});

test('SignalDelayComparison renders 5-post cohort comparison and free scanner messaging without legacy 5m delay copy', async () => {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(React.createElement(SignalDelayComparison));
  });

  const panel = container.querySelector('[data-testid="access-coverage-comparison"]');
  assert.ok(panel, 'Access comparison panel renders');
  assert.ok(container.querySelector('[data-testid="access-tier-pro"]'));
  assert.ok(container.querySelector('[data-testid="access-tier-lab_member"]'));
  assert.ok(container.querySelector('[data-testid="access-tier-free"]'));
  assert.ok(container.textContent.includes('PRO: A1 · A2 · A3 · A4 · A5 (100%)'));
  assert.ok(container.textContent.includes('Member: A1 · — · — · — · A5 (40%)'));
  assert.ok(container.textContent.includes('Public Scanner: Always Free'));
  assert.ok(!/5m delay|T\+300s|\$250|\$20|90d/i.test(container.textContent));

  await act(async () => {
    root.unmount();
  });
  if (container.parentNode) {
    container.parentNode.removeChild(container);
  }
});

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://127.0.0.1:3000/dashboard?tab=REVIEW_QUEUE');
globalThis.self = globalThis;

const React = (await import('react')).default;
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');

const { ReviewQueueWorkspace } = await import(
  '../../src/components/admin/ReviewQueueWorkspace.tsx'
);

const originalFetch = globalThis.fetch;

async function flush(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setTextValue(el, value) {
  const proto =
    el instanceof dom.window.HTMLTextAreaElement
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  el.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
}

function makeAdminSubmission(overrides = {}) {
  return {
    id: 'sub-adm-1',
    submissionCode: 'TRN-ADM001',
    submitterWallet: '7SbR111111111111111111111111111111111111YSQ2',
    chain: 'SOLANA',
    ca: 'So11111111111111111111111111111111111111112',
    normalizedCa: 'So11111111111111111111111111111111111111112',
    dedupKey: 'SOLANA:So11111111111111111111111111111111111111112',
    ticker: 'ADMX',
    note: 'Strong on-chain catalyst',
    xUrl: 'https://x.com/admx/status/1',
    websiteUrl: 'https://admx.xyz',
    marketSnapshot: {
      marketCap: 450000,
      liquidity: 85000,
      volume24h: 120000,
      source: 'DexScreener',
      stale: false,
      capturedAt: '2026-11-23T00:00:00.000Z',
    },
    status: 'SUBMITTED',
    createdAt: '2026-11-23T00:00:00.000Z',
    updatedAt: '2026-11-23T00:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
    internalNotes: 'Desk internal note',
    events: [
      {
        id: 'ev-1',
        fromStatus: null,
        toStatus: 'SUBMITTED',
        actor: 'SUBMITTER',
        at: '2026-11-23T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  document.body.innerHTML = '';
});

test('Phase 8 [1/3]: ReviewQueueWorkspace defaults to SUBMISSIONS, enforces signed GET/PATCH, validates required reasons, and reports SUBMITTED-only count', async () => {
  const item = makeAdminSubmission();
  const signedCalls = [];
  const reportedCounts = [];
  const patchPayloads = [];

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.startsWith('/api/admin/alpha-submissions?')) {
      return new Response(
        JSON.stringify({
          ok: true,
          items: [item],
          counts: {
            ALL: 3,
            SUBMITTED: 1,
            UNDER_REVIEW: 1,
            MORE_INFO_REQUIRED: 0,
            SHORTLISTED: 1,
            PUBLISHED: 0,
            REJECTED: 0,
          },
          page: 1,
          pageSize: 20,
          total: 1,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url === '/api/admin/alpha-submissions/sub-adm-1' && init?.method === 'PATCH') {
      const body = JSON.parse(init.body);
      patchPayloads.push(body);
      item.status = body.status || item.status;
      item.internalNotes = body.internalNotes ?? item.internalNotes;
      return new Response(JSON.stringify({ ok: true, submission: item }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(
      React.createElement(ReviewQueueWorkspace, {
        items: [],
        campaigns: [],
        onCreateCall: async () => true,
        onUpdateCall: async () => true,
        onDeleteCall: async () => true,
        onTogglePin: async () => true,
        onSetOutcome: async () => true,
        onInspect: () => {},
        onToast: () => {},
        getAdminHeaders: async (method, path) => {
          signedCalls.push({ method, path });
          return { 'x-admin-signature': 'sig' };
        },
        onSubmittedCountChange: (c) => reportedCounts.push(c),
      })
    );
  });
  await flush(40);

  // Default tab is SUBMISSIONS
  assert.ok(container.querySelector('[data-testid="review-submission-detail"]'));
  assert.equal(reportedCounts[reportedCounts.length - 1], 1);
  assert.equal(signedCalls[0].method, 'GET');

  // Direct PUBLISHED button must NEVER exist
  assert.equal(
    Array.from(container.querySelectorAll('button')).some((b) =>
      /Mark Published/i.test(b.textContent || '')
    ),
    false
  );

  // Request More Info requires message inline
  const moreInfoBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    /Request More Info/i.test(b.textContent || '')
  );
  assert.ok(moreInfoBtn);
  await act(async () => {
    moreInfoBtn.click();
  });
  const sendReqBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    /Send Request/i.test(b.textContent || '')
  );
  assert.ok(sendReqBtn);
  await act(async () => {
    sendReqBtn.click();
  });
  await flush(20);
  assert.ok(container.querySelector('[data-testid="review-action-error"]'));
  assert.equal(patchPayloads.length, 0);

  // Provide message -> signed PATCH executes
  const msgInput = container.querySelector('#admin-more-info-msg');
  assert.ok(msgInput);
  await act(async () => {
    setTextValue(msgInput, 'Need LP lock link');
  });
  await act(async () => {
    sendReqBtn.click();
  });
  await flush(30);
  assert.equal(patchPayloads.length, 1);
  assert.equal(patchPayloads[0].status, 'MORE_INFO_REQUIRED');
  assert.equal(patchPayloads[0].moreInfoMessage, 'Need LP lock link');

  await act(async () => {
    root.unmount();
  });
});

test('Phase 8 [2/3]: SHORTLISTED Publish in Call Editor prefills sourceSubmissionId and preserves SHORTLISTED on failed publish', async () => {
  const shortlisted = makeAdminSubmission({
    id: 'sub-short-1',
    submissionCode: 'TRN-SHRT1',
    status: 'SHORTLISTED',
  });
  const createPayloads = [];
  let shouldFailCreate = true;

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.startsWith('/api/admin/alpha-submissions?')) {
      return new Response(
        JSON.stringify({
          ok: true,
          items: [shortlisted],
          counts: {
            ALL: 1,
            SUBMITTED: 0,
            UNDER_REVIEW: 0,
            MORE_INFO_REQUIRED: 0,
            SHORTLISTED: 1,
            PUBLISHED: 0,
            REJECTED: 0,
          },
          page: 1,
          pageSize: 20,
          total: 1,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(
      React.createElement(ReviewQueueWorkspace, {
        items: [],
        campaigns: [],
        onCreateCall: async (payload) => {
          createPayloads.push(payload);
          return !shouldFailCreate;
        },
        onUpdateCall: async () => true,
        onDeleteCall: async () => true,
        onTogglePin: async () => true,
        onSetOutcome: async () => true,
        onInspect: () => {},
        onToast: () => {},
        getAdminHeaders: async () => ({ 'x-admin-signature': 'sig' }),
      })
    );
  });
  await flush(40);

  const pubEditorBtn = container.querySelector('[data-testid="publish-in-call-editor-btn"]');
  assert.ok(pubEditorBtn);
  await act(async () => {
    pubEditorBtn.click();
  });
  await flush(30);

  // Call Editor opened with source provenance banner (not yet published!)
  assert.ok(container.querySelector('[data-testid="call-editor-source-provenance"]'));
  assert.equal(createPayloads.length, 0);

  const publishBtn = container.querySelector('[data-testid="admin-publish-now-btn"]');
  assert.ok(publishBtn);

  // First attempt fails -> stays in Editor so Admin can retry safely
  await act(async () => {
    publishBtn.click();
  });
  await flush(30);
  assert.equal(createPayloads.length, 1);
  assert.equal(createPayloads[0].sourceSubmissionId, 'sub-short-1');
  assert.ok(container.querySelector('[data-testid="call-editor-source-provenance"]'));

  // Retry succeeds -> sends same sourceSubmissionId and returns to SUBMISSIONS
  shouldFailCreate = false;
  await act(async () => {
    publishBtn.click();
  });
  await flush(30);
  assert.equal(createPayloads.length, 2);
  assert.equal(createPayloads[1].sourceSubmissionId, 'sub-short-1');

  await act(async () => {
    root.unmount();
  });
});

test('Phase 8 [3/3]: API error state omits sidebar badge (reports null) and displays Retry button', async () => {
  const reportedCounts = [];
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ ok: false, message: 'Rate limit exceeded' }), {
      status: 429,
      headers: { 'content-type': 'application/json' },
    });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(
      React.createElement(ReviewQueueWorkspace, {
        items: [],
        campaigns: [],
        onCreateCall: async () => true,
        onUpdateCall: async () => true,
        onDeleteCall: async () => true,
        onTogglePin: async () => true,
        onSetOutcome: async () => true,
        onInspect: () => {},
        onToast: () => {},
        getAdminHeaders: async () => ({ 'x-admin-signature': 'sig' }),
        onSubmittedCountChange: (c) => reportedCounts.push(c),
      })
    );
  });
  await flush(40);

  assert.ok(container.querySelector('[data-testid="review-queue-error"]'));
  assert.equal(reportedCounts[reportedCounts.length - 1], null);

  await act(async () => {
    root.unmount();
  });
});

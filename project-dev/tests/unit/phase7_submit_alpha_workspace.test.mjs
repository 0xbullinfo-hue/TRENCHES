import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://127.0.0.1:3000/dashboard?tab=SUBMIT_ALPHA');
globalThis.self = globalThis;

const React = (await import('react')).default;
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');

const { SubmitAlphaWorkspace } = await import(
  '../../src/components/dashboard/SubmitAlphaWorkspace.tsx'
);
const { validateHttpsWebsiteUrl } = await import('../../src/lib/alpha-submissions.ts');

const originalFetch = globalThis.fetch;

async function flush(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setInputValue(el, value) {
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

afterEach(() => {
  globalThis.fetch = originalFetch;
  document.body.innerHTML = '';
});

test('Phase 7 [1/3]: validateHttpsWebsiteUrl allows optional empty value while rejecting unsafe schemes & private hosts', () => {
  assert.equal(validateHttpsWebsiteUrl('').ok, true);
  assert.equal(validateHttpsWebsiteUrl(undefined).ok, true);
  assert.equal(validateHttpsWebsiteUrl('https://trenchlabs.xyz').ok, true);
  assert.equal(validateHttpsWebsiteUrl('http://trenchlabs.xyz').ok, false);
  assert.equal(validateHttpsWebsiteUrl('javascript:alert(1)').ok, false);
  assert.equal(validateHttpsWebsiteUrl('https://localhost:3000').ok, false);
});

test('Phase 7 [2/3]: PRO SubmitAlphaWorkspace validates inputs, tolerates lookup outage, reuses Idempotency-Key on retry & renders confirmation', async () => {
  const capturedPostHeaders = [];
  let postAttempt = 0;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/alpha-submissions' && (!init?.method || init.method === 'GET')) {
      return new Response(JSON.stringify({ ok: true, items: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url.startsWith('/api/alpha-submissions/lookup')) {
      return new Response(
        JSON.stringify({ ok: true, available: false, snapshot: null }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url === '/api/alpha-submissions' && init?.method === 'POST') {
      postAttempt += 1;
      const headers = new Headers(init.headers);
      capturedPostHeaders.push(headers.get('Idempotency-Key'));
      if (postAttempt === 1) {
        throw new Error('Simulated transient network failure');
      }
      return new Response(
        JSON.stringify({
          ok: true,
          replayed: false,
          submission: {
            id: 'sub-1',
            submissionCode: 'TRN-ABC123',
            submitterWallet: 'Wallet1111111111111111111111111111111111111',
            chain: 'SOLANA',
            ca: 'So11111111111111111111111111111111111111112',
            ticker: 'NOVA',
            xUrl: 'https://x.com/nova/status/1',
            websiteUrl: '',
            status: 'SUBMITTED',
            createdAt: '2026-11-23T00:00:00.000Z',
            updatedAt: '2026-11-23T00:00:00.000Z',
            events: [
              {
                id: 'ev-1',
                fromStatus: null,
                toStatus: 'SUBMITTED',
                actor: 'SUBMITTER',
                at: '2026-11-23T00:00:00.000Z',
              },
            ],
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(
      React.createElement(SubmitAlphaWorkspace, {
        canSubmit: true,
        isVerifiedSession: true,
      })
    );
  });
  await flush(30);

  assert.ok(container.querySelector('[data-testid="my-submissions-empty"]'));

  const caInput = container.querySelector('#alpha-sub-ca');
  const tickerInput = container.querySelector('#alpha-sub-ticker');
  const xInput = container.querySelector('#alpha-sub-xurl');
  assert.ok(caInput && tickerInput && xInput);

  const form = container.querySelector('form');
  assert.ok(form);

  await act(async () => {
    setInputValue(caInput, 'So11111111111111111111111111111111111111112');
    setInputValue(tickerInput, '$nova');
    setInputValue(xInput, 'https://evil.com/nova');
  });
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush(20);
  assert.match(container.textContent || '', /X URL host must be x\.com or twitter\.com/i);
  assert.equal(postAttempt, 0, 'Invalid form must not fire POST');

  await act(async () => {
    setInputValue(xInput, 'https://x.com/nova/status/1');
  });
  await flush(400);
  assert.ok(container.querySelector('[data-testid="contract-lookup-preview"]'));

  // First attempt fails with network error
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush(30);
  assert.ok(container.querySelector('[data-testid="submission-error"]'));

  // Retry same operation -> MUST reuse exact same Idempotency-Key
  await act(async () => {
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush(30);

  assert.ok(container.querySelector('[data-testid="submission-confirmation"]'));
  assert.equal(capturedPostHeaders.length, 2);
  assert.ok(capturedPostHeaders[0]);
  assert.equal(capturedPostHeaders[0], capturedPostHeaders[1]);
  assert.ok(container.querySelector('[data-testid="submission-card-TRN-ABC123"]'));

  await act(async () => {
    root.unmount();
  });
});

test('Phase 7 [3/3]: Expired PRO contributor (canSubmit=false) retains My Submissions & responds to MORE_INFO_REQUIRED', async () => {
  const existing = {
    id: 'sub-more-info',
    submissionCode: 'TRN-INFO99',
    submitterWallet: 'Wallet1111111111111111111111111111111111111',
    chain: 'BASE',
    ca: '0x1111111111111111111111111111111111111111',
    ticker: 'BASEX',
    xUrl: 'https://x.com/basex/status/1',
    websiteUrl: 'https://basex.xyz',
    status: 'MORE_INFO_REQUIRED',
    moreInfoMessage: 'Share LP lock tx link',
    createdAt: '2026-11-22T00:00:00.000Z',
    updatedAt: '2026-11-22T01:00:00.000Z',
    events: [
      {
        id: 'ev-1',
        fromStatus: null,
        toStatus: 'SUBMITTED',
        actor: 'SUBMITTER',
        at: '2026-11-22T00:00:00.000Z',
      },
      {
        id: 'ev-2',
        fromStatus: 'SUBMITTED',
        toStatus: 'MORE_INFO_REQUIRED',
        actor: 'ADMIN',
        at: '2026-11-22T01:00:00.000Z',
        message: 'Share LP lock tx link',
      },
    ],
  };

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/alpha-submissions' && (!init?.method || init.method === 'GET')) {
      return new Response(JSON.stringify({ ok: true, items: [existing] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === '/api/alpha-submissions/sub-more-info/respond' && init?.method === 'POST') {
      return new Response(
        JSON.stringify({
          ok: true,
          submission: {
            ...existing,
            status: 'UNDER_REVIEW',
            note: 'LP locked for 365 days',
            events: [
              ...existing.events,
              {
                id: 'ev-3',
                fromStatus: 'MORE_INFO_REQUIRED',
                toStatus: 'UNDER_REVIEW',
                actor: 'SUBMITTER',
                at: '2026-11-23T00:10:00.000Z',
                message: 'LP locked for 365 days',
              },
            ],
          },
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
      React.createElement(SubmitAlphaWorkspace, {
        canSubmit: false,
        isVerifiedSession: true,
      })
    );
  });
  await flush(30);

  assert.ok(container.querySelector('[data-testid="submission-card-TRN-INFO99"]'));
  assert.equal(container.querySelector('form'), null, 'Creation form must be hidden when canSubmit=false');
  assert.match(container.textContent || '', /Share LP lock tx link/);

  const replyTextarea = container.querySelector('#reply-note-sub-more-info');
  assert.ok(replyTextarea);
  await act(async () => {
    setInputValue(replyTextarea, 'LP locked for 365 days');
  });
  const replyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
    /Submit Response/i.test(b.textContent || '')
  );
  assert.ok(replyBtn);
  await act(async () => {
    replyBtn.click();
  });
  await flush(30);

  assert.match(container.textContent || '', /UNDER REVIEW/);

  await act(async () => {
    root.unmount();
  });
});

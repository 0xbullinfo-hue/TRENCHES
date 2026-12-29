import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';

installDomShim();
globalThis.self = globalThis;

const React = await import('react');
const ReactDOMServer = await import('react-dom/server');
const ReactDOMClient = await import('react-dom/client');
const { act } = React;

const ROOT = process.cwd();

const { tokenConfig, PRE_LAUNCH } = await import('../../src/lib/config/token.ts');
const { ADMIN_WALLET } = await import('../../src/lib/config.ts');
const {
  auditEpisodeFactualClaims,
  COMIC_CARD_TITLES,
  EXPERIMENT_EPISODES,
  selectPublishableEpisode,
  validateEpisodeCollection,
  validateEpisodeContinuity,
  validateEpisodeStructure,
} = await import('../../src/lib/experiments/comics.ts');
const {
  resolveExperimentRecord,
  resolveExperiments,
  deriveExperimentOutcome,
  deriveExperimentStatus,
} = await import('../../src/lib/experiments/resolve.ts');
const { getResolvedExperiments } = await import('../../src/server/experiments.ts');
const { executeAdminExperimentMutation } = await import('../../src/server/experiments-admin.ts');
const adminExperimentsRoute = await import('../../src/app/api/admin/experiments/route.ts');
const adminExperimentSlugRoute = await import(
  '../../src/app/api/admin/experiments/[slug]/route.ts'
);
const { ComicEpisode } = await import('../../src/components/experiments/ComicEpisode.tsx');
const { ExperimentFactSheet } = await import(
  '../../src/components/experiments/ExperimentFactSheet.tsx'
);
const { AdminExperimentsWorkspace } = await import(
  '../../src/components/admin/AdminExperimentsWorkspace.tsx'
);
const { buildAdminExperimentsPayload } = await import('../../src/server/experiments-admin.ts');

function makeBaseExp(overrides = {}) {
  return {
    id: 'EXP10',
    code: 'EXP10',
    slug: 'exp10',
    number: 10,
    title: 'Test Experiment',
    subtitle: 'Unit test episode',
    status: 'IN_PROGRESS',
    category: 'TEST',
    summary: 'Fixture experiment summary.',
    purpose: 'Unit testing.',
    documentation: [],
    details: [],
    linkedCallId: 'call-10',
    ...overrides,
  };
}

function makeCall(overrides = {}) {
  return {
    id: 'call-10',
    name: 'Test Goat Token',
    ticker: 'TESTGOAT',
    chain: 'SOL',
    ca: 'So11111111111111111111111111111111111111112',
    status: 'LIVE',
    entryMarketCap: '$120K',
    entryMarketCapUsd: 120000,
    takeProfits: [],
    stopLoss: '',
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    caller: '@secret-caller',
    allocation: '$5000',
    summary: 'internal alpha summary',
    art: { motif: 'RADAR' },
    lifecycleEvents: [
      { id: 'ev-2', state: 'TP_PARTIAL', at: '2026-12-21T12:00:00.000Z', note: 'Halfway', actor: '@admin-1' },
      { id: 'ev-1', state: 'ACTIVE', at: '2026-12-20T10:00:00.000Z', note: 'Opened', actor: '@admin-1' },
    ],
    ...overrides,
  };
}

function makeValidEpisode(overrides = {}) {
  const cards = COMIC_CARD_TITLES.map((title, cardIdx) => {
    const start = cardIdx * 4 + 1;
    return {
      index: cardIdx + 1,
      title,
      panels: [0, 1, 2, 3].map((offset) => {
        const number = start + offset;
        return {
          number,
          imageSrc: `/images/experiments/exp10/panel-${String(number).padStart(2, '0')}.webp`,
          alt: `Panel ${number} scene description`,
          caption: `Caption for panel ${number}`,
          dialogue: [{ speaker: 'Barnaby', line: `Line ${number}` }],
        };
      }),
    };
  });

  return {
    experimentSlug: 'exp10',
    episodeTitle: 'Barnaby Finds the Ridge',
    character: {
      id: 'barnaby-ram',
      name: 'Barnaby the Cartographer',
      appearance: 'Brass compass horn-ring and canvas poncho',
      personality: 'Dry, obsessive, refuses to guess directions',
      distinctiveFeatures: ['Cracked spyglass', 'Chalk-dusted hooves'],
      dialogueStyle: 'Short field-note observations',
      motivation: 'Map every ledge before dusk',
      experimentRole: 'Lead scout',
      universeRole: 'Recurring mapmaker',
    },
    cover: {
      imageSrc: '/images/experiments/exp10/cover.webp',
      alt: 'Barnaby holding a glowing map on a rocky ridge',
    },
    cards,
  narrativeOutcome: 'ONGOING',
    reviewStatus: 'APPROVED',
    reviewedBy: ADMIN_WALLET,
    approvedAt: '2026-12-22T09:00:00.000Z',
    ...overrides,
  };
}

test('Experiments [1/13]: Open record resolves to LIVE/OPEN with honest nulls and no fabricated defaults', () => {
  const exp = makeBaseExp();
  const call = makeCall({
    entryMarketCap: '$0',
    entryMarketCapUsd: 0,
    stopLoss: '   ',
    takeProfits: [],
  });
  const state = resolveExperimentRecord(exp, [call]);
  assert.equal(state.kind, 'RESOLVED');
  assert.equal(state.outcome.kind, 'OPEN');
  assert.equal(state.outcome.label, 'Live — outcome pending');
  assert.equal(deriveExperimentStatus(exp, state), 'LIVE');
  assert.equal(state.data.entryMarketCap, null);
  assert.equal(state.data.plannedStopLoss, null);
  assert.deepEqual(state.data.plannedTakeProfits, []);
});

test('Experiments [2/13]: Closed profit, loss, invalidated, and unrecorded resolve to SEALED with exact labels', () => {
  const cases = [
    { call: { status: 'CLOSED', outcome: 'PROFIT', lifecycleState: 'CLOSED_PROFIT' }, kind: 'CLOSED_PROFIT', label: 'Closed in profit' },
    { call: { status: 'CLOSED', outcome: 'LOSS', lifecycleState: 'CLOSED_LOSS' }, kind: 'CLOSED_LOSS', label: 'Closed at a loss' },
    { call: { status: 'CLOSED', lifecycleState: 'INVALIDATED' }, kind: 'INVALIDATED', label: 'Invalidated' },
    { call: { status: 'CLOSED' }, kind: 'CLOSED_UNRECORDED', label: 'Closed — outcome not recorded' },
  ];

  for (const c of cases) {
    const out = deriveExperimentOutcome(makeCall(c.call));
    assert.equal(out.kind, c.kind);
    assert.equal(out.label, c.label);
    assert.equal(out.closed, true);
    assert.equal(/tp hit/i.test(out.label), false, 'Outcome label must never say "TP hit"');
    const derived = deriveExperimentStatus(makeBaseExp(), {
      kind: 'RESOLVED',
      data: {
        name: 'X', ticker: 'X', chain: 'SOL', ca: 'CA',
        entryMarketCap: null, plannedTakeProfits: [], plannedStopLoss: null,
        publishedAt: null, updatedAt: null, events: [],
      },
      outcome: out,
    });
    assert.equal(derived, 'SEALED');
  }
});

test('Experiments [3/13]: Conflicting lifecycleState and outcome produce CONFLICT and stay LIVE', () => {
  const c1 = deriveExperimentOutcome(makeCall({ lifecycleState: 'ACTIVE', outcome: 'PROFIT' }));
  assert.equal(c1.kind, 'CONFLICT');
  assert.equal(c1.label, 'Record under review');
  assert.equal(c1.closed, false);

  const c2 = deriveExperimentOutcome(makeCall({ lifecycleState: 'CLOSED_PROFIT', outcome: 'LOSS' }));
  assert.equal(c2.kind, 'CONFLICT');
  assert.equal(c2.closed, false);

  const status = deriveExperimentStatus(makeBaseExp(), {
    kind: 'RESOLVED',
    data: {
      name: 'X', ticker: 'X', chain: 'SOL', ca: 'CA',
      entryMarketCap: null, plannedTakeProfits: [], plannedStopLoss: null,
      publishedAt: null, updatedAt: null, events: [],
    },
    outcome: c2,
  });
  assert.equal(status, 'LIVE');
});

test('Experiments [4/13]: DRAFT, ARCHIVED, and missing linked call resolve to NOT_PUBLISHED without leaking data', () => {
  const exp = makeBaseExp();
  assert.equal(resolveExperimentRecord(exp, [makeCall({ publishStatus: 'DRAFT' })]).kind, 'NOT_PUBLISHED');
  assert.equal(resolveExperimentRecord(exp, [makeCall({ publishStatus: 'ARCHIVED' })]).kind, 'NOT_PUBLISHED');
  assert.equal(resolveExperimentRecord(exp, [makeCall({ id: 'different-id' })]).kind, 'NOT_PUBLISHED');
  assert.equal(resolveExperimentRecord(exp, []).kind, 'NOT_PUBLISHED');
});

test('Experiments [5/13]: Unavailable registry marks linked experiments UNAVAILABLE and preserves base status', async () => {
  const exp = makeBaseExp({ status: 'IN_PROGRESS' });
  const [resolved] = resolveExperiments([exp], null, []);
  assert.equal(resolved.record.kind, 'UNAVAILABLE');
  assert.equal(resolved.status, 'IN_PROGRESS');

  const loaded = await getResolvedExperiments({
    loadCalls: async () => {
      throw new Error('registry down');
    },
  });
  assert.equal(loaded.length, 50);
  assert.equal(loaded[0].record.kind, 'NOT_LINKED');
});

test('Experiments [6/13]: PRE_LAUNCH hides any linked record matching a configured launch ticker without empty-ticker false positives', () => {
  assert.equal(PRE_LAUNCH, true);
  assert.equal(tokenConfig.ticker, '$GGOAT');
  const exp = makeBaseExp();
  assert.equal(resolveExperimentRecord(exp, [makeCall({ ticker: '$OTHER' })]).kind, 'RESOLVED');
  const hidden = resolveExperimentRecord(exp, [makeCall({ ticker: '$LAUNCH' })], '$LAUNCH');
  assert.equal(hidden.kind, 'NOT_PUBLISHED');
});

test('Experiments [7/13]: Public projection strictly whitelists fields (no caller, allocation, summary, art, actor)', () => {
  const state = resolveExperimentRecord(makeBaseExp(), [makeCall()]);
  assert.equal(state.kind, 'RESOLVED');
  assert.equal('caller' in state.data, false);
  assert.equal('allocation' in state.data, false);
  assert.equal('summary' in state.data, false);
  assert.equal('art' in state.data, false);
  assert.equal(state.data.events.length, 2);
  assert.equal(state.data.events[0].state, 'ACTIVE', 'Events must be sorted ascending by timestamp');
  assert.equal(state.data.events[1].state, 'TP_PARTIAL');
  for (const ev of state.data.events) {
    assert.equal('actor' in ev, false);
  }
});

test('Experiments [8/13]: validateEpisodeStructure accepts valid 16-panel comic and rejects structural defects', () => {
  assert.equal(validateEpisodeStructure(makeValidEpisode()).ok, true);

  // 15 panels
  const ep15 = makeValidEpisode();
  ep15.cards[3].panels.pop();
  assert.equal(validateEpisodeStructure(ep15).ok, false);

  // 5 panels in a card
  const ep5 = makeValidEpisode();
  ep5.cards[0].panels.push({
    number: 5,
    imageSrc: '/images/experiments/exp10/extra.webp',
    alt: 'Extra panel',
  });
  assert.equal(validateEpisodeStructure(ep5).ok, false);

  // Misordered panel numbers
  const epOrder = makeValidEpisode();
  epOrder.cards[1].panels[0].number = 6;
  epOrder.cards[1].panels[1].number = 5;
  assert.equal(validateEpisodeStructure(epOrder).ok, false);

  // Wrong card title
  const epTitle = makeValidEpisode();
  epTitle.cards[2].title = 'WRONG TITLE';
  assert.equal(validateEpisodeStructure(epTitle).ok, false);

  // Empty alt text
  const epAlt = makeValidEpisode();
  epAlt.cards[0].panels[2].alt = '   ';
  assert.equal(validateEpisodeStructure(epAlt).ok, false);

  // Bad imageSrc prefix
  const epPrefix = makeValidEpisode();
  epPrefix.cards[0].panels[0].imageSrc = '/images/brand/stickers/01-wagmi.webp';
  assert.equal(validateEpisodeStructure(epPrefix).ok, false);
});

test('Experiments [9/13]: selectPublishableEpisode blocks unapproved, mismatched, and outdated ONGOING episodes on closed records', () => {
  const openState = { kind: 'RESOLVED', outcome: { kind: 'OPEN', closed: false } };
  const closedProfit = { kind: 'RESOLVED', outcome: { kind: 'CLOSED_PROFIT', closed: true } };
  const closedLoss = { kind: 'RESOLVED', outcome: { kind: 'CLOSED_LOSS', closed: true } };

  assert.equal(
    selectPublishableEpisode(makeValidEpisode({ reviewStatus: 'DRAFT' }), openState),
    null
  );
  assert.equal(
    selectPublishableEpisode(makeValidEpisode({ narrativeOutcome: 'CLOSED_PROFIT' }), openState),
    null
  );
  assert.equal(
    selectPublishableEpisode(makeValidEpisode({ narrativeOutcome: 'CLOSED_PROFIT' }), closedLoss),
    null
  );

  // Phase 2 strict publication gate: outdated ONGOING comic cannot publish after experiment closes
  assert.equal(
    selectPublishableEpisode(makeValidEpisode({ narrativeOutcome: 'ONGOING' }), closedProfit),
    null
  );

  const matched = selectPublishableEpisode(
    makeValidEpisode({ narrativeOutcome: 'CLOSED_PROFIT' }),
    closedProfit
  );
  assert.ok(matched);
  assert.equal(matched.outdatedNarrative, false);
});

test('Experiments [10/13]: validateEpisodeCollection rejects duplicate character id/name and unknown cameos', () => {
  const ep1 = makeValidEpisode();
  const ep2DupId = makeValidEpisode({
    experimentSlug: 'exp11',
    character: { ...ep1.character, name: 'Different Name' },
  });
  assert.equal(validateEpisodeCollection([ep1, ep2DupId]).ok, false);

  const ep2DupName = makeValidEpisode({
    experimentSlug: 'exp11',
    character: { ...ep1.character, id: 'other-id' },
  });
  assert.equal(validateEpisodeCollection([ep1, ep2DupName]).ok, false);

  const ep2BadCameo = makeValidEpisode({
    experimentSlug: 'exp11',
    character: { ...ep1.character, id: 'other-id', name: 'Pip II' },
    cameoCharacterIds: ['nonexistent-character'],
  });
  assert.equal(validateEpisodeCollection([ep1, ep2BadCameo]).ok, false);

  const ep2ValidCameo = makeValidEpisode({
    experimentSlug: 'exp11',
    character: { ...ep1.character, id: 'other-id', name: 'Pip II' },
    cameoCharacterIds: ['barnaby-ram'],
  });
  assert.equal(validateEpisodeCollection([ep1, ep2ValidCameo]).ok, true);
});

test('Experiments [11/13]: EXPERIMENT_EPISODES manifest passes validation and every asset exists on disk', () => {
  assert.equal(validateEpisodeCollection(EXPERIMENT_EPISODES).ok, true);
  for (const ep of EXPERIMENT_EPISODES) {
    assert.equal(validateEpisodeStructure(ep).ok, true);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', ep.cover.imageSrc)));
    for (const card of ep.cards) {
      for (const panel of card.panels) {
        assert.ok(fs.existsSync(path.join(ROOT, 'public', panel.imageSrc)));
      }
    }
  }
});

test('Experiments [12/13]: ComicEpisode renders 4 card sections and 16 ordered panels in server HTML', () => {
  const episode = makeValidEpisode();
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(ComicEpisode, {
      code: 'EXP10',
      publishable: { episode, outdatedNarrative: false },
      outcomeLabel: 'Live — outcome pending',
    })
  );

  const cardMatches = [...html.matchAll(/id="card-(\d+)"/g)].map((m) => Number(m[1]));
  assert.deepEqual(cardMatches, [1, 2, 3, 4]);

  const figureMatches = html.match(/<figure\b/g) || [];
  assert.equal(figureMatches.length, 16);

  const panelBadgeMatches = [...html.matchAll(/rounded-full bg-\[#142015\][^>]*>(\d+)</g)].map(
    (m) => Number(m[1])
  );
  assert.deepEqual(
    panelBadgeMatches,
    Array.from({ length: 16 }, (_, i) => i + 1)
  );
});

test('Experiments [13/13]: ExperimentFactSheet separates Planned and Recorded groups and shows Not defined for missing SL', () => {
  const state = resolveExperimentRecord(makeBaseExp(), [makeCall({ stopLoss: '' })]);
  assert.equal(state.kind, 'RESOLVED');

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(ExperimentFactSheet, {
      code: 'EXP10',
      status: 'LIVE',
      record: state,
    })
  );

  assert.ok(html.includes('Planned levels (set at entry)'));
  assert.ok(html.includes('Recorded result'));
  assert.ok(html.includes('Not defined'));
  assert.ok(html.includes('Peaks are never counted as realized results.'));
});

test('Experiments [14/17]: Continuity and factual audit block empty panels, duplicate art, unknown speakers, and false profit claims', () => {
  const emptyPanelEp = makeValidEpisode();
  emptyPanelEp.cards[1].panels[2].caption = '';
  emptyPanelEp.cards[1].panels[2].dialogue = [];
  assert.equal(validateEpisodeContinuity(emptyPanelEp).ok, false);

  const dupArtEp = makeValidEpisode();
  dupArtEp.cards[2].panels[0].imageSrc = dupArtEp.cards[0].panels[0].imageSrc;
  assert.equal(validateEpisodeContinuity(dupArtEp).ok, false);

  const rogueSpeakerEp = makeValidEpisode();
  rogueSpeakerEp.cards[0].panels[1].dialogue = [{ speaker: 'RandomStrayDevs', line: 'Hi' }];
  assert.equal(validateEpisodeContinuity(rogueSpeakerEp).ok, false);

  const falseProfitEp = makeValidEpisode({ narrativeOutcome: 'CLOSED_LOSS' });
  falseProfitEp.cards[3].panels[1].dialogue = [{ speaker: 'Barnaby', line: 'TP hit in the dark!' }];
  const closedLoss = { kind: 'RESOLVED', outcome: { kind: 'CLOSED_LOSS', label: 'Closed at a loss', closed: true } };
  const audit = auditEpisodeFactualClaims(falseProfitEp, closedLoss);
  assert.equal(audit.ok, false);
  assert.ok(audit.errors.some((e) => e.includes('realized take-profit')));
});

test('Experiments [15/17]: Admin API routes fail closed (404) for unauthenticated requests', async () => {
  const getRes = await adminExperimentsRoute.GET(new Request('http://127.0.0.1/api/admin/experiments'));
  assert.equal(getRes.status, 404);

  const slugGetRes = await adminExperimentSlugRoute.GET(
    new Request('http://127.0.0.1/api/admin/experiments/exp10'),
    { params: Promise.resolve({ slug: 'exp10' }) }
  );
  assert.equal(slugGetRes.status, 404);

  const putRes = await adminExperimentSlugRoute.PUT(
    new Request('http://127.0.0.1/api/admin/experiments/exp10', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    }),
    { params: Promise.resolve({ slug: 'exp10' }) }
  );
  assert.equal(putRes.status, 404);
});

test('Experiments [16/17]: Admin workflow links calls, blocks spoofed/invalid/missing-asset approvals, approves cleanly, and demotes outdated comics on relink', async () => {
  let overridesMem = {};
  const openCall = makeCall({ id: 'call-open-10', status: 'LIVE', outcome: 'PENDING' });
  const closedLossCall = makeCall({
    id: 'call-loss-10',
    status: 'CLOSED',
    outcome: 'LOSS',
    lifecycleState: 'CLOSED_LOSS',
  });
  const callsMem = [openCall, closedLossCall];

  const deps = {
    loadCalls: async () => callsMem,
    loadOverrides: async () => structuredClone(overridesMem),
    saveOverrides: async (next) => {
      overridesMem = structuredClone(next);
      return { success: true };
    },
    assetExists: (relPath) => relPath.startsWith('/images/experiments/exp10/'),
  };

  // Unknown call link fails closed (400)
  const badLink = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'link_call',
    linkedCallId: 'does-not-exist',
    adminWallet: ADMIN_WALLET,
    deps,
  });
  assert.equal(badLink.httpStatus, 400);

  // Link to real open call succeeds
  const linkOpen = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'link_call',
    linkedCallId: 'call-open-10',
    adminWallet: ADMIN_WALLET,
    deps,
  });
  assert.equal(linkOpen.httpStatus, 200);
  assert.equal(linkOpen.body.experiment.status, 'LIVE');

  // Trying to save spoofed APPROVED via save_draft strips approval & keeps DRAFT
  const spoofedEp = makeValidEpisode({
    experimentSlug: 'exp10',
    reviewStatus: 'APPROVED',
    approvedAt: '2026-12-20T00:00:00.000Z',
    reviewedBy: 'Spoofer',
  });
  const draftRes = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'save_draft',
    episode: spoofedEp,
    adminWallet: ADMIN_WALLET,
    deps,
  });
  assert.equal(draftRes.httpStatus, 200);
  assert.equal(draftRes.body.experiment.episode.reviewStatus, 'DRAFT');
  assert.equal(draftRes.body.experiment.publishedEpisode, null);

  // Approving when assets are missing on disk fails closed (400)
  const missingAssetsRes = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'approve',
    episode: makeValidEpisode({ experimentSlug: 'exp10' }),
    adminWallet: ADMIN_WALLET,
    deps: { ...deps, assetExists: () => false },
  });
  assert.equal(missingAssetsRes.httpStatus, 400);
  assert.ok(missingAssetsRes.body.errors.some((e) => e.includes('asset missing')));

  // Submitting for review validates continuity then approves cleanly with existing assets
  const reviewRes = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'submit_review',
    episode: makeValidEpisode({ experimentSlug: 'exp10' }),
    adminWallet: ADMIN_WALLET,
    deps,
  });
  assert.equal(reviewRes.httpStatus, 200);
  assert.equal(reviewRes.body.experiment.episode.reviewStatus, 'IN_REVIEW');

  const approveRes = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'approve',
    adminWallet: ADMIN_WALLET,
    deps,
  });
  assert.equal(approveRes.httpStatus, 200);
  assert.equal(approveRes.body.experiment.episode.reviewStatus, 'APPROVED');
  assert.ok(approveRes.body.experiment.publishedEpisode);

  // Re-linking to a CLOSED_LOSS call makes the ONGOING episode outdated and auto-demotes it
  const relinkClosed = await executeAdminExperimentMutation({
    slug: 'exp10',
    action: 'link_call',
    linkedCallId: 'call-loss-10',
    adminWallet: ADMIN_WALLET,
    deps,
  });
  assert.equal(relinkClosed.httpStatus, 200);
  assert.equal(relinkClosed.body.experiment.status, 'SEALED');
  assert.equal(relinkClosed.body.experiment.episode.reviewStatus, 'IN_REVIEW');
  assert.equal(relinkClosed.body.experiment.publishedEpisode, null);
});

test('Experiments [17/17]: Canonical lifecycle terms reserve SEALED for closed experiments (never pre-launch/unopened)', () => {
  const tierSrc = fs.readFileSync(path.join(ROOT, 'src/components/landing/TierSection.tsx'), 'utf8');
  const heroExpSrc = fs.readFileSync(path.join(ROOT, 'src/components/brand/ExperimentHero.tsx'), 'utf8');
  const bannerSrc = fs.readFileSync(path.join(ROOT, 'src/components/brand/ExpeditionBanner.tsx'), 'utf8');

  assert.equal(tierSrc.includes('EXP01 SEALED'), false, 'TierSection must use EXP01 LOCKED pre-launch');
  assert.ok(tierSrc.includes('EXP01 LOCKED'));
  assert.equal(heroExpSrc.includes('forty-nine stay sealed'), false);
  assert.equal(bannerSrc.includes('50 SEALED CONTAINERS') || bannerSrc.includes('status="DOCUMENTED"'), false);
});

test('Experiments [18/18]: AdminExperimentsWorkspace initializes a 16-panel draft and blocks Approve until valid', async () => {
  const payload = buildAdminExperimentsPayload({
    calls: [makeCall({ id: 'call-10', status: 'LIVE', outcome: 'PENDING' })],
    overrides: {},
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(
      React.createElement(AdminExperimentsWorkspace, {
        initialExperiments: payload.experiments,
        availableCalls: payload.availableCalls,
        registryAvailable: true,
        storeAvailable: true,
        storeError: null,
      })
    );
  });

  try {
    const initBtn = container.querySelector('[data-testid="admin-exp-init-episode"]');
    assert.ok(initBtn, 'Workspace must render Create 16-Panel Draft button');

    await act(async () => {
      initBtn.click();
    });

    const approveBtn = container.querySelector('[data-testid="admin-exp-approve"]');
    assert.ok(approveBtn, 'Workspace must render Approve & Publish button once draft is initialized');
    assert.equal(
      approveBtn.hasAttribute('disabled'),
      true,
      'Approve button must be disabled while checklist has missing fields or unlinked record'
    );
    const tabs = Array.from(container.querySelectorAll('[role="tab"]'));
    assert.equal(tabs.length, 4, 'Workspace must render 4 sequential comic card tabs');
    assert.ok(container.textContent?.includes('01 — THE ARRIVAL'));
    assert.ok(container.textContent?.includes('04 — THE AFTERMATH'));
  } finally {
    await act(async () => {
      root.unmount();
    });
    if (typeof container.remove === 'function') container.remove();
  }
});

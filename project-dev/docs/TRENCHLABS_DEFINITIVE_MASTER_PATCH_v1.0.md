# TRENCHLABS — DEFINITIVE MASTER PATCH v1.0

**Reconstructed working copy — Parts 0–14**  
**Repository:** `0xbullinfo-hue/TRENCHES`  
**Application directory:** `project-dev/`  
**Implementation branch:** `feat/alpha-research-ux`  
**Baseline:** local `fix/hobby-deployment-cron-stakepoint` at `70fdcb3831367b201b46c8bebcdffa4b70ca54dd`  
**Production deployment:** NOT AUTHORIZED  
**Merge to `main`:** NOT AUTHORIZED

> **Source-integrity notice:** This document is a detailed reconstruction from the project decisions and technical requirements retained in the conversation context. It is **not a verbatim recovery of the original user-pasted master patch**. The original full text was not available as a file or retrievable source during preparation. This copy is supplied as a usable working specification because it was requested, but it must not be represented as the exact original text. Where a precise original wording or omitted sub-detail is unavailable, implementation must follow the explicit requirements below and record any unresolved ambiguity rather than inventing behavior.

---

# PART 0 — EXECUTIVE SUMMARY AND PRODUCT INTENT

## 0.1 Product definition

TRENCHLABS is a **curated on-chain research incubator**. It is a research and contribution environment where users discover desk-reviewed Alpha research, eligible PRO users submit research candidates, administrators review submissions, and approved research is published through the existing Alpha Call Editor.

It is not a trading terminal, automated trading product, token-discovery feed, social trading signal room, or generic crypto dashboard. The interface must communicate research quality, provenance, membership access, and participation without overwhelming users with decorative market widgets or duplicated controls.

## 0.2 Six dashboard workspaces

The dashboard has exactly six primary workspaces:

1. **Overview** — account state, membership, a small latest-research preview, and available Raids.
2. **Alpha Feed** — published Alpha Calls and Max Alpha research, subject to server-enforced entitlement.
3. **Submit Alpha** — PRO-only research submission form and the submitter's private status tracker.
4. **Raids** — existing community raid/campaign discovery and proof workflows.
5. **Stake** — existing staking and membership entitlement workflows.
6. **Review Queue** — administrator-only submission review and existing admin content-management functions.

There is no separate top-level Max Alpha workspace, Admin workspace, Social workspace, Market Pulse workspace, or token-discovery menu. Max Alpha is an inner tab of Alpha Feed. Administrative submission review is a tab inside Review Queue. Raids is the canonical home for the existing community campaign/raid functionality.

## 0.3 Product experience principles

- One verification location: the Overview verification block.
- One coherent visual system: Ink Navy × Mint Green.
- One primary action per screen/state.
- One primary staking CTA per state.
- Only show navigation items the current user is entitled to access.
- Server-side authorization is always authoritative.
- Keep the interface calm, clear, dense enough for research, and responsive.
- Do not invent market values, activity, counts, testimonials, performance, or production records.
- Preserve all existing business logic and working subsystems unless this specification explicitly directs a user-interface relocation or a specific behavior change.

## 0.4 Explicit exclusions

Do not add or restore:

- DexScreener trending or token-discovery feeds.
- Market Pulse or generic market overview widgets.
- Fake analytics, seeded production-looking data, fabricated activity counts, fake testimonials, or fake performance statistics.
- Auto-publishing of community submissions.
- Client-controlled tier, admin, wallet, or verification authorization.
- Duplicate verification CTAs, duplicate membership panels, or repeated features/cards across workspaces.

## 0.5 Preservation and release constraints

Preserve existing wallet authentication, Member/PRO entitlement logic, StakePoint, staking transaction verification, staking lock/unlock/cooldown behavior, Telegram linking and notifications, Raids and proof/reward workflows, Admin authorization, Alpha publishing lifecycle, multi-destination publishing, and individual-token market data already attached to a specific Alpha record.

A function removed from a primary page because it is out of place must be relocated to the Account Drawer or the correct workspace, not deleted. Do not remove backend functionality merely because a card or menu item is hidden.

No merge to `main`, no production deployment, no production migration, and no environment-secret modification without separate explicit owner authorization.

---

# PART 1 — NON-NEGOTIABLE IMPLEMENTATION RULES

1. **Server-side authorization is authoritative.** Client state can improve presentation but cannot grant access, verification, tier, or admin rights.
2. **Wallet verification UI exists only in Overview Block 0.** Do not add a second verification banner, modal, or verification CTA to Alpha Feed, Submit Alpha, Raids, Stake, headers, or drawers.
3. **One primary action per screen/state.** Do not place competing primary CTAs next to each other. Stake has exactly one primary CTA for each state.
4. **Hide inaccessible navigation entries.** Do not render disabled, greyed-out, locked, or decorative placeholders for unauthorized workspaces. Direct URL attempts must still be checked server-side and return a clear restriction state.
5. **No mock production data.** Use real persisted records and actual server-computed counts. Empty states are preferable to invented values.
6. **No generic discovery feed.** Do not add DexScreener trending, Market Pulse, or a general token discovery surface.
7. **Submissions never publish automatically.** Only an administrator, through the existing Admin Call Editor and existing publishing route, can publish a reviewed submission.
8. **Every published Alpha originating from a user submission must preserve provenance** with `sourceSubmissionId`.
9. **Extend existing design tokens first.** Add the new tokens alongside existing values; do not replace the theme until the designated design-system phase has been reviewed.
10. **Landing page uses one hero mint moment maximum.** Avoid multiple competing mint blocks or glowing accents.
11. **Preserve all working functionality.** Audit before changing. Do not simplify by deleting a workflow that is still required.
12. **Do not merge or deploy.** Complete implementation on the authorized feature branch and report the exact state.

## 1.1 Preservation ledger

The following must remain operational and be regression-tested:

- Wallet connect, disconnect, switch, signature challenge, session creation, and wallet-bound session validation.
- Member/PRO entitlement computation and expiry.
- StakePoint accounting and existing stake transaction verification.
- Stake lock, unlock, and cooldown rules.
- Existing Alpha lifecycle: draft, published, archived, and supported multi-destination publishing.
- Telegram connection, membership linking, and already-existing notification behavior.
- Raids/campaign listings, challenge issuance, proof submission, review, rewards, replay controls, and recovery logic.
- Admin authentication and existing admin content tools.
- Individual-token market-data panels associated with an Alpha record.

Any existing item removed from a dashboard surface must be mapped into the Account Drawer or the correct destination in the Part 6 relocation table. No backend schema or route is to be removed merely because navigation changes.

---

# PART 2 — RESOLVED ARCHITECTURE AND PRODUCT DECISIONS

## 2.1 One canonical AuthSession

Define or consolidate the canonical session type in `src/lib/types.ts`:

```ts
export interface AuthSession {
  walletAddress: string | null;
  walletConnected: boolean;
  cryptoVerified: boolean; // true only after server-verified signature/session
  tier: 'guest' | 'member' | 'pro' | 'admin';
  tierExpiresAt: string | null;
  telegramConnected: boolean;
  onboardingComplete: boolean;
}
```

All dashboard components must consume this canonical session context. Do not create parallel tier/verification stores in individual pages. Do not infer `cryptoVerified` from wallet connection, a locally stored flag, a client callback, or a query parameter. It becomes true only when the server has validated the wallet signature and the corresponding session.

If existing application types contain additional required properties, preserve them while making the fields above canonical. Do not erase required existing data for the sake of matching this interface exactly.

## 2.2 `returnTo` workspace restoration

When an unverified user attempts a gated action:

1. Record the destination workspace in `sessionStorage` under `returnTo:${walletAddress.toLowerCase()}`.
2. Navigate to Overview using `router.replace`.
3. Display the single Overview verification block.
4. After successful server verification, consume the stored workspace once and navigate back to it.
5. Clear the key immediately after consumption.
6. If the wallet changes or disconnects, clear the previous wallet's pending return target.
7. Do not automatically execute the action that caused the gate. The user must deliberately trigger it again after returning.

The return target stores a recognized workspace identifier, not an arbitrary URL. Validate it against the canonical workspace enum before navigation.

## 2.3 Verification dismissal

- Dismissal is held in React context in memory, keyed by normalized wallet address.
- It survives SPA navigation while the app remains mounted.
- It resets on a hard refresh.
- On first load, remove legacy local-storage keys matching `trenches_verified*` and `trenches_verify_dismissed*`; do not use those values as proof of verification.
- On disconnect or wallet switch, clear the old wallet's in-memory dismissal and pending return target.
- Server-confirmed session state may be restored after refresh; browser storage may not promote a wallet to verified.

## 2.4 Getting Started visibility

Hide the Getting Started tab only when all are true:

- Wallet is connected.
- Crypto verification is server-confirmed.
- Telegram is connected.
- Onboarding is complete.

Onboarding is complete when the checklist is done or the user explicitly dismisses it. If one of the four conditions later becomes false, the tab must reappear. Do not permanently mark onboarding complete based solely on a local visual dismissal if the product's existing persisted completion state says otherwise.

## 2.5 Header and Stake CTA

- Header `CONNECT` is a small/ghost action, not a competing prominent primary CTA.
- Disconnected Stake state uses the exact primary label `CONNECT TO STAKE`.
- The Stake workspace owns the primary staking action; Overview must not add a second competing staking CTA.

## 2.6 Contextual notice behavior

Overview Block 4 is a contextual notice placed below Block 3. It occupies no reserved/blank space when absent. It appears only for real events:

- Submission status changed.
- Submission requires additional information.
- PRO membership expires within 7 days.
- A published Alpha the user follows/has access to is updated.
- A Raid reward is approved.

Dismissal is sticky by event ID, not by broad notice category. Do not show Max Alpha notices to Member/Free users. Do not repeat the same event through both membership strip and contextual notice if the strip already communicates the persistent fact.

## 2.7 Overview block cap

Overview has no more than three persistent blocks, with a conditional verification banner above them and a conditional contextual notice below them:

- Block 0: verification banner, only when wallet connected and not verified.
- Persistent membership strip.
- Latest Alpha teaser.
- Raids Available.
- Block 4 contextual notice, only when an actual event exists.

Latest Alpha and Raids Available collapse completely when there is no eligible record. Do not reserve empty card space.

## 2.8 Connected-but-unverified Stake behavior

If a wallet is connected but not verified and the user opens Stake directly, redirect to Overview on page load. The Stake client component must not mount and must not render a verification panel. Verification remains exclusively in Overview Block 0.

## 2.9 Raids verification gate

When a guest/unverified user triggers a gated Raid action:

- Keep the existing wallet connector flow.
- Store `RAIDS` as the return target.
- Route to Overview.
- Verify through Block 0.
- Return to Raids.
- Require the user to re-trigger the Raid action.

Never auto-submit a proof, claim a reward, or execute an action after the verification redirect.

## 2.10 Submission status and resubmission decisions

Active submission statuses:

- `SUBMITTED`
- `UNDER_REVIEW`
- `SHORTLISTED`
- `MORE_INFO_REQUIRED`

A rejected submission may be resubmitted after 30 days. A submission that reaches `PUBLISHED` permanently blocks a second submission for the same chain/contract identity. The server must enforce this; client-side checks alone are insufficient.

## 2.11 Notifications v1

Notifications are in-app only in this patch:

- Overview Block 4 contextual notice.
- Submission tracker badge/state.

Do not add new email delivery or new Telegram notification templates in this phase. Preserve existing Telegram functionality as-is.

## 2.12 Supported chains

The submission API accepts only:

```ts
export const SUPPORTED_CHAINS = [
  'SOLANA',
  'ETHEREUM',
  'BASE',
  'BSC',
] as const;
```

Unknown chains return HTTP 400. Chain-specific contract validation must use the project's existing canonical validation helpers where available; do not invent a permissive validator.

## 2.13 Rate limits and idempotency

Default limits, configurable by environment:

- Submission POST: 5 per wallet per hour.
- Submission POST: 20 per IP per hour.
- Contract lookup: 30 per wallet per hour.
- Admin queue GET: 120 per wallet per minute.
- Admin PATCH: 60 per wallet per minute.
- On limit: HTTP 429 with `Retry-After`.

Submission POST requires a UUIDv4 `Idempotency-Key`. Store the resulting response for 24 hours. An identical retry returns the stored response and must not create another submission. Validate UUIDv4 shape server-side.

Publishing must enforce at most one published Alpha per `sourceSubmissionId`, atomically. If publishing partially succeeds, reconcile on the next Review Queue load and append a `SYSTEM` event describing the reconciliation.

## 2.14 Admin membership strip

Admin sees the exact membership strip label:

`ADMIN ACCESS · FULL RESEARCH DESK ACCESS`

Admin presentation must not imply a fabricated paid tier or bypass actual authorization.

## 2.15 Verification error copy

- Signature rejected/cancelled: `Verification cancelled. Sign the message to verify your wallet.`
- Server verification error: `Verification unavailable. Try again.` with a retry action in the same block.
- Session expired: reconnect and preserve `returnTo`; do not execute the previous action automatically.
- No new modal, global toast, or second verification button.

---

# PART 3 — DESIGN SYSTEM: INK NAVY × MINT GREEN

## 3.1 Design direction

Use a refined, professional dark research-platform interface. The brand remains TRENCHLABS. The new direction is quieter, more structured, and more readable than the legacy neon-heavy visual language. Do not clone Binance; use its clarity, spacing discipline, information hierarchy, and restrained component styling as a quality benchmark.

## 3.2 Color tokens

### Ink surfaces

| Token | Hex |
|---|---|
| Ink 950 | `#060D17` |
| Ink 900 | `#0A1628` |
| Ink 850 | `#0D1B30` |
| Ink 800 | `#101F38` |
| Ink 750 | `#142640` |
| Ink 700 | `#1A2E4D` |
| Ink 600 | `#243B5C` |
| Ink 500 | `#3A5170` |

### Mint palette

| Token | Hex |
|---|---|
| Mint 50 | `#E8FFF7` |
| Mint 100 | `#C4FFE9` |
| Mint 200 | `#9BFAD5` |
| Mint 300 | `#6FF0BE` |
| Mint 400 | `#4BE5A8` |
| Mint 500 | `#2BD696` |
| Mint 600 | `#1DB47C` |
| Mint 700 | `#169165` |
| Mint 800 | `#0F6E4D` |
| Mint 900 | `#094B34` |

### Text and semantic colors

- Primary text: `#E0F5EC`.
- Accent text: `#4BE5A8`.
- Secondary text: `#8DB8A8`.
- Tertiary text: `#6A9686`.
- Disabled text: `#3F5A50`.
- Inverse text: `#0A1628`.
- Success: Mint accent.
- Warning: `#F5B850`.
- Error: `#F87171`.
- Info: `#5BA9E8`.
- Price up: Mint.
- Price down: red/error.
- Price flat: secondary text.

Semantic colors must be used for their actual meaning only. Do not use red/green as decorative brand accents.

## 3.3 Typography

- Primary UI typeface: Inter.
- Market figures, timestamps, compact technical values, and status labels: JetBrains Mono.
- Use a clear hierarchy with larger workspace titles, medium section titles, readable body copy, and compact secondary metadata.
- Avoid dense all-caps sentence-length labels. Preserve all-caps only for short status tokens where established (e.g. `LIVE`, `FAILED`, `OPEN`).
- Numerical columns should align consistently; use tabular numerals where supported.

## 3.4 Spacing and layout

- Base spacing unit: 4 px.
- Common spacing increments: 4, 8, 12, 16, 20, 24, 32, 40, 48 px.
- Desktop dashboard page padding: 24 px.
- Use a consistent content max-width and shared workspace gutters.
- Dashboard buttons: 40–44 px height.
- Landing-page primary buttons: 48–56 px height.
- Use consistent card radii and border weights; avoid mixing unrelated card styles.

## 3.5 Component recipes

- **Primary button:** solid mint fill, dark inverse text, one per view/state, clear hover/focus state.
- **Secondary button:** ink surface, subtle border, primary text.
- **Ghost button:** transparent/low-emphasis; used for header CONNECT and tertiary actions.
- **Destructive button:** restrained error treatment and confirmation for destructive admin actions.
- **Card:** ink surface with subtle neutral border; no mint card background.
- **Input:** ink surface, visible border, readable placeholder, clear error/help text.
- **Badge:** compact; use semantic color only when the status has that meaning.
- **Sidebar:** neutral ink surfaces; mint accent reserved for current selection or key action, not repeated on every icon.
- **Header:** compact, aligned, clear separation from content.
- **Focus:** visible high-contrast keyboard focus ring on all interactive elements.

## 3.6 CSS and Tailwind implementation

Add new CSS variables to `src/app/globals.css` alongside the existing theme first. Extend `tailwind.config.ts` with named tokens rather than replacing existing values before all consumers have been migrated. Use a single source of truth for each token. Remove obsolete values only during the designated final design-system cleanup phase after a repository-wide reference audit.

## 3.7 Forbidden visual patterns

- Mint text on mint background except intentional inverse button text.
- Mint borders on mint-filled components.
- Multiple dominant mint accents on one screen.
- Neon glow, glow shadows, decorative gradients, glassmorphism, and blurred dashboard cards.
- Mint-colored card surfaces.
- Green used to mean something other than success/positive state.
- Over-saturated semantic fills.
- Decorative mascot gradients or effects.
- Repeated badges, labels, or CTA cards that compete for attention.

## 3.8 Accessibility

Target WCAG AA contrast. Every interactive element must be keyboard accessible and visibly focused. Status must not be communicated by color alone. Mobile drawers must trap focus while open, close on Escape, lock background scrolling, and return focus to the trigger on close. Use semantic headings, landmarks, labels, and accessible names for icon-only buttons.

---

# PART 4 — NAVIGATION, ROUTING, AND AUTHORIZATION

## 4.1 Canonical sidebar

The six entries and access rules are:

| Workspace | Guest / Free | Verified Member | Verified PRO | Authorized Admin |
|---|---:|---:|---:|---:|
| Overview | Yes | Yes | Yes | Yes |
| Alpha Feed | No | Yes | Yes | Subject to actual entitlement |
| Submit Alpha | No | No | Yes | According to admin entitlement policy |
| Raids | Yes | Yes | Yes | Yes |
| Stake | Yes | Yes | Yes | Yes |
| Review Queue | No | No | No | Yes |

For verified Member, Alpha Feed exposes Alpha Calls; Max Alpha shows a single PRO upgrade panel. Verified PRO can access both Alpha and Max Alpha. Admin authorization is still server-enforced; do not use a client role string as the sole check.

## 4.2 Workspace and feed identifiers

```ts
export type Workspace =
  | 'OVERVIEW'
  | 'ALPHA_FEED'
  | 'SUBMIT_ALPHA'
  | 'RAIDS'
  | 'STAKE'
  | 'REVIEW_QUEUE';

export type AlphaFeedTab = 'ALPHA' | 'MAX_ALPHA';
```

## 4.3 Canonical routes

Use the existing dashboard route with canonical query state:

- `/dashboard`
- `/dashboard?tab=ALPHA_FEED&feed=ALPHA`
- `/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA`
- `/dashboard?tab=SUBMIT_ALPHA`
- `/dashboard?tab=RAIDS`
- `/dashboard?tab=STAKE`
- `/dashboard?tab=REVIEW_QUEUE`

Legacy route mappings:

- `ALPHA` → `ALPHA_FEED`, inner tab `ALPHA`.
- `MAX_ALPHA` → `ALPHA_FEED`, inner tab `MAX_ALPHA`.
- `SOCIAL` → `RAIDS`.
- `ADMIN` → `REVIEW_QUEUE`.
- Recognized canonical values remain unchanged.
- Unknown values normalize to Overview.

Back/forward navigation must stay synchronized with visible workspace and inner Alpha tab. Avoid multiple competing sources of navigation state and avoid duplicate history entries/events.

## 4.4 Sidebar behavior

- Desktop sidebar supports the existing compact/collapsed mode if present.
- Mobile sidebar is an accessible drawer.
- Clicking an item updates active styling and canonical URL.
- Active state must survive page refresh and browser back/forward.
- No hidden workspace remains reachable through a stale menu item.
- The Review Queue badge counts `SUBMITTED` records only. It clears when the submission is no longer in `SUBMITTED` state.
- No independent Max Alpha or Admin sidebar entry.

## 4.5 Server authorization and direct URL behavior

The UI hides unauthorized menu items, but every workspace data request and every protected API action must independently verify the session and entitlement server-side. Direct URLs to inaccessible workspaces must render a restriction state without fetching or leaking protected records. Return HTTP 401 when unauthenticated and HTTP 403 when authenticated but not entitled, consistent with the existing API convention.

## 4.6 Verification gate helper

Create `src/lib/verification-gate.ts` as the shared client navigation helper. It must:

- Accept a recognized return workspace.
- Resolve the normalized current wallet.
- Store the wallet-scoped `returnTo` key.
- Navigate to Overview.
- Do nothing if the wallet cannot be resolved safely.
- Never set a verified flag.
- Never execute the pending action on return.

## 4.7 Overview verification block

Only render when `walletConnected && !cryptoVerified`. It must present a concise explanation and a single action to verify the connected wallet. Dismissal is in-memory per wallet and does not alter server verification. No guest-only verification banner appears when no wallet is connected.

Use the exact failure copy from Part 2.15. A retry is kept inside the same block. Do not create another modal, toast-based verification flow, or verification location elsewhere.

## 4.8 Wallet switching and session lifecycle

On disconnect or wallet switch:

- Invalidate the previous wallet's session state locally and refresh authoritative session state.
- Clear pending return target for the previous wallet.
- Clear its in-memory dismissal.
- Do not carry verified state to the newly selected wallet.
- Do not derive a new tier from cached prior state.

After hard refresh, restore verification only through a server-confirmed session response.

---

# PART 5 — WORKSPACE REQUIREMENTS

## 5.1 Overview

### Structure

Overview contains only:

- Conditional Block 0 verification banner.
- Membership strip.
- Latest Alpha teaser.
- Raids Available.
- Conditional Block 4 contextual notice.

Do not exceed three persistent content blocks. Latest Alpha and Raids Available collapse when empty or when no record is eligible for that user.

### Membership strip variants

Use the appropriate exact state label:

- `PRO ACTIVE · 25,000 TRN LOCKED · EXPIRES 12 MAR`
- `MEMBER ACTIVE · ALPHA CALLS UNLOCKED · PRO REQUIRED FOR MAX ALPHA`
- `NOT PRO · STAKE TO UNLOCK ALPHA FEED`
- `PRO EXPIRED · RESTAKE TO UNLOCK ALPHA FEED`
- `WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP`
- Admin: `ADMIN ACCESS · FULL RESEARCH DESK ACCESS`

Dynamic values must come from authoritative server state. Do not use the sample amount/date as hard-coded production data.

### Latest Alpha teaser

Show one eligible call only, with:

- Ticker.
- Chain.
- One-line thesis.
- Publication time.
- One CTA to open the research.

Member must never receive a Max Alpha teaser. PRO/Admin may see the latest eligible Alpha or Max Alpha item according to the user's actual entitlement. For users with no entitlement, show the concise state `New research has been published.`, with no restricted metadata. Collapse the whole block if no eligible call exists.

### Raids Available

Show a real available count, relevant timing, reward information, and one CTA. Only render from real server data. Collapse when empty.

### Greeting

The greeting row has no counts, badges, or duplicate status information.

### Remove from Overview and relocate

Remove these from the Overview surface and relocate to Account Drawer or the appropriate workspace:

- New Calls.
- Pinned post count.
- Multi-Chain EVM Binding.
- Account Call History.
- Weekly Performance Digest.
- Onboarding Checklist.
- EVM settings.
- Secondary verification UI.
- Duplicate membership panels.
- Decorative analytics.

Do not delete their underlying logic/data.

## 5.2 Alpha Feed

### Tabs and entitlement

Two inner tabs only: `ALPHA` and `MAX ALPHA`.

- Member: Alpha Calls; Max Alpha shows one clear PRO upgrade panel without exposing restricted records.
- PRO: both tabs.
- Admin: access follows the admin's actual entitlement/policy, not an assumed bypass.
- Free/unverified: sidebar hidden; direct URL renders restriction state.

### Feed layout

- Single-column research feed.
- Maximum five visible groups/sections.
- No inline market charts in the card feed.
- Compact toolbar: `Search | Chain | Sort | Filters`.
- Search and filters operate only on the active feed tab.
- Sort options: `Newest`, `Ticker A–Z`, `Status`, `Market cap`.
- Chain control is a clear dropdown/multi-select aligned with the existing filter component; do not create duplicate chain selectors.
- Alpha filters do not leak into Max Alpha and vice versa.

### Alpha research card

Show the concise research summary and one action to inspect details. Keep metadata hierarchy consistent. Do not add fake values or speculative performance badges.

### AlphaResearchDrawer

- Desktop: right-side drawer approximately 480–560 px wide.
- Mobile: full-screen detail experience.
- Independent vertical scroll.
- Three collapsible groups: `Thesis`, `Token`, `Meta`.
- Chart is lazy-loaded and must not block the initial drawer display.
- Heavy content should be code-split/lazy-loaded where practical.
- External links open in a new tab with safe `rel` attributes.
- Preserve existing individual-token market data for the selected Alpha.

### Lifecycle and event history

Support the existing lifecycle states:

- `ACTIVE`
- `TP_PARTIAL`
- `CLOSED_PROFIT`
- `CLOSED_LOSS`
- `INVALIDATED`

Lifecycle updates are represented as append-only events. Do not overwrite historical evidence in a way that loses the call's prior state transitions.

### Attribution

Default display: `TrenchLabs Research`. Optional source contributor attribution is behind the configuration flag `SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED`, default `false`. When disabled, do not expose submitter wallet identity or handle in the public Alpha card. If enabled after explicit product decision, use the admin-approved attribution value; never infer it from the wallet address.

## 5.3 Submit Alpha

### Access

PRO-only, enforced by server. Unauthorized users must not see the sidebar item and direct API calls must be rejected.

### Form fields

- Contract address.
- X link.
- HTTPS website URL.
- Ticker, 1–16 characters, normalized consistently.
- Optional research note, maximum 280 characters.
- Chain selection from the supported chain set.

### Validation and lookup

- Contract lookup preview is read-only and may fail gracefully; it must not block submission solely because a lookup provider is unavailable.
- URLs must be strictly validated; reject `javascript:`, `data:`, malformed, non-HTTPS website URLs, and unsafe redirects.
- Normalize ticker and contract values before duplicate checks.
- Detect duplicate chain/contract identities on the server.
- Never accept client-supplied wallet, tier, reviewer, or status as authoritative.

### Submit action

Single primary action: `SUBMIT FOR REVIEW`.

### Submission tracker

Users see only their own submissions and status timeline. Provide the administrator's `MORE_INFO_REQUIRED` message and a response action. Do not expose a public submission browser, community leaderboard, or another user's submission history.

## 5.4 Stake

Preserve the existing backend, StakePoint, transaction signature verification, amount rules, lock/unlock/cooldown logic, and server-derived entitlement.

### State behavior

- Disconnected: one primary CTA `CONNECT TO STAKE`.
- Connected but unverified: redirect to Overview; Stake component does not mount.
- Verified: show amount and one primary CTA `LOCK TOKENS`.
- Transaction pending: show spinner/progress on the same CTA; prevent duplicate submissions; do not show a second CTA.
- Success: refresh authoritative stake/membership status without a full page reload.
- Errors: clear actionable inline feedback, preserve entered amount where safe, and never claim a transaction succeeded until server verification confirms it.

### Remove duplicate UI

Remove duplicate verify/auth buttons, repeated banners, duplicate staking CTAs, APY/TVL/leaderboards or similar decorative staking analytics that are not part of the existing verified staking model. Do not remove underlying stake functions or alter financial calculations.

## 5.5 Raids

### Filters

Use `ALL | AVAILABLE | COMPLETED` as the primary filter grouping. The completed label refers to approved completion, not merely submitted proof.

A submitted but not approved proof must show a `PENDING REVIEW` sub-badge. Approved completion uses `APPROVED`.

### Cards

Each Raid card contains:

- Platform.
- Task description.
- Reward.
- Duration/deadline.
- Current status.
- One contextual action.

Completed cards are visually subdued. Keep the existing backend verification, challenge/signature flow, replay protection, persistence, counters, reward logic, and recovery behavior.

### Guest gating

Use the Part 2.9 return-to-RAIDS verification flow. Never execute the gated task automatically after returning.

## 5.6 Review Queue

### Access and layout

Admin-only, server-authorized. Internal tabs:

- `SUBMISSIONS` (default).
- `CONTENT`.
- `CAMPAIGNS`.

Preserve existing Admin tools in the appropriate internal tab; do not discard them when the queue is added.

### Submissions queue

Filters:

- `PENDING`
- `UNDER REVIEW`
- `SHORTLISTED`
- `PUBLISHED`
- `REJECTED`

Counts must be computed from persisted records. Use a single queue list panel and a full-screen detail view; do not create competing dashboards of duplicated submission information.

### Submission detail

Three information groups:

1. `Submitted Info` — data supplied by the contributor.
2. `Market Info` — immutable lookup/snapshot data, clearly labelled as a snapshot.
3. `Internal Research` — private admin-only notes and editorial fields.

Private notes must never be serialized into user responses or public Alpha data.

### Admin actions

- `SHORTLIST`.
- `REJECT` with a required reason.
- `MORE INFORMATION REQUIRED` with a required message.

### Publication hand-off

`Prepare publication` opens the existing Admin Call Editor, prefilled from the selected submission where safe. The submission remains `SHORTLISTED` until the existing publish operation succeeds and the backend atomically records publication provenance. Admin must provide/confirm the required research data in the editor, including thesis, entry, market cap, risk, stop-loss, take-profit, category, and destinations (`ALPHA`, `MAX_ALPHA`, or `BOTH`).

Never publish directly from the queue. Never auto-fill a guessed entry or risk value. The Admin Call Editor remains the only publishing surface.

---

# PART 6 — ACCOUNT DRAWER AND RELOCATED FEATURES

## 6.1 Entry point

Open the Account Drawer from the avatar in the dashboard header. Do not add it as a permanent sidebar workspace. Do not duplicate the drawer launch action across every page.

## 6.2 Tabs

The drawer contains:

- `CONTENT`
- `HISTORY`
- `NOTIFICATIONS`
- `WALLET`
- `GETTING STARTED`

Default tab: `CONTENT`. If the user has been redirected with a pending notice/return flow that needs review, default to `HISTORY` as appropriate to the stored event.

## 6.3 Relocation map

| Existing feature | Destination |
|---|---|
| Pinned content management | CONTENT |
| Saved Alpha | CONTENT |
| Account call history | HISTORY |
| Weekly performance digest | HISTORY |
| Telegram connection/status and existing alert preferences | NOTIFICATIONS |
| Multi-chain EVM binding | WALLET |
| Existing EVM settings | WALLET |
| Onboarding checklist | GETTING STARTED |

Use existing components wherever possible. Relocate and integrate them; do not rewrite their backend logic unnecessarily.

## 6.4 Getting Started visibility

Apply the four-condition rule in Part 2.4. If all requirements are met, hide the tab. If any becomes incomplete later, restore it. A per-wallet/session hint may appear once to communicate where account functions live; do not repeatedly display onboarding hints.

## 6.5 Accessibility

Drawer tabs must be keyboard accessible with correct tab semantics, visible focus, predictable focus order, Escape close, focus trap while open, body scroll lock, and focus return to the avatar trigger. Support reduced-motion preferences.

---

# PART 7 — PUBLIC LANDING PAGE

## 7.1 Section order and maximum structure

The landing page has no more than nine primary sections, in this exact order:

1. Sticky navigation.
2. Hero.
3. What TRENCHLABS is.
4. How it works.
5. Alpha teaser.
6. Trust strip.
7. FAQ / risk disclosure.
8. Final CTA.
9. Footer.

Do not create additional feature grids, ticker marquees, countdowns, video blocks, testimonial carousels, fabricated stat bars, logo clouds, or extra mascot illustrations.

## 7.2 Navigation

- Compact sticky navigation, approximately 64 px high.
- Use a restrained background treatment; subtle backdrop blur is permitted on the navigation only.
- Keep the primary CTA clear and do not repeat it in multiple competing styles.

## 7.3 Hero

Hero background: deep Ink surface. Two-column layout. Mascot on the right at approximately 400 px display size where space permits.

Headline:

`Curated alpha. Researched, not shilled.`

Use concise supporting copy to explain the research incubator and its desk-reviewed approach. Include one primary CTA. Use one mint hero moment maximum. Do not reintroduce the legacy neon-glow treatment.

## 7.4 What TRENCHLABS is

A single concise paragraph explaining that TRENCHLABS is a curated research incubator with desk-reviewed Alpha research and a controlled contribution process. Follow with one concise proof/policy line. Do not turn this into a feature-card grid.

## 7.5 How it works

Four steps:

1. Discover.
2. Contribute.
3. Curate.
4. Participate.

Use restrained, consistent visual treatment and short copy.

## 7.6 Alpha teaser

Show a sanitized sample of published research only. Do not expose entry, contract address, X link, take-profit, stop-loss, or other sensitive/restricted detail in the public teaser. Use real approved publication data when available; otherwise use a clearly labelled empty state, not fake Alpha records.

## 7.7 Trust strip

Permitted policy statements:

- `100% desk reviewed`
- `0 paid listings`
- `100% traceable provenance`

These are policy commitments, not performance metrics. Do not add numeric claims unless the product owner has verified and approved them.

## 7.8 FAQ and risk disclosure

Include a clear research/risk explanation. The risk disclaimer is mandatory on every public page, not only the landing page. Never imply guaranteed results, guaranteed returns, financial advice, or certainty of performance.

## 7.9 Final CTA and footer

Use one clear final CTA. Footer includes legal/risk links and the risk disclaimer. Keep hierarchy simple and avoid duplicating the hero's full content.

## 7.10 Motion

Only three restrained motion types are allowed across the landing experience. Respect `prefers-reduced-motion`. No looping decorative background animations, pulsing text, or glow effects.

---

# PART 8 — MASCOT SYSTEM

## 8.1 Role

The mascot is a supporting brand illustration, not a primary UI control, not a live assistant, and not a substitute for clear product copy.

## 8.2 Palette and form

- Palette locked to the new Ink Navy × Mint Green system.
- Body primarily ink/dark neutral.
- One mint feature/accent element maximum.
- Outline may use a restrained Mint 700 treatment.
- No gradients, glow, neon effects, or decorative reflections.

## 8.3 Approved variants and sizes

Support:

- Mono variant.
- Full-color variant using the locked palette.
- Static neutral state.
- One restrained alert face/state.

Target readable usage sizes: 32 px icon, approximately 280 px supporting illustration, and approximately 400 px hero illustration. Maintain legibility and silhouette at all sizes.

## 8.4 Usage restrictions

No speech bubbles, reactions, extra expressions, new animation loops, page-specific costumes, or additional mascot scenes in this patch. Use the hero mascot only where specified and avoid repetitive mascot placement throughout the dashboard.

---

# PART 9 — BACKEND, DATA MODEL, API, SECURITY, AND PERSISTENCE

## 9.1 Existing database first

Extend the current persistence architecture in `src/server/db.ts` and related helpers. Do not introduce a new database or an unreviewed persistence model. Preserve the existing KV/file-mode behavior and its established locking/fencing guarantees. New collection operations must use the same safe mutation/locking approach as existing canonical data.

## 9.2 Submission statuses and events

```ts
export type AlphaSubmissionStatus =
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'SHORTLISTED'
  | 'MORE_INFO_REQUIRED'
  | 'REJECTED'
  | 'PUBLISHED';

export type AlphaSubmissionActor = 'USER' | 'ADMIN' | 'SYSTEM';
```

Events are append-only. Each event records the transition/action, actor, timestamp, and relevant safe message/metadata. Do not rewrite prior events when status changes.

## 9.3 Submission record

The record includes, at minimum:

- `id`.
- `submissionCode` in `TRN-XXXXXX` form.
- Wallet address (normalized and stored server-side).
- Chain and token identity fields.
- Submitted X link and website URL.
- Submitted ticker and research note.
- Immutable market lookup snapshot and capture timestamp, when lookup succeeds.
- Current status.
- Public/user-safe derived fields.
- Private admin notes (never public).
- Reviewer identity and relevant timestamps.
- Created/updated timestamps.
- Published Alpha call ID and publication timestamp when published.
- Append-only event history.

Do not expose private notes, internal reviewer metadata, or another user's submission data through public/user endpoints.

## 9.4 Storage and migration

Extend the existing KV/schema collection for `alpha_submissions`. Migrations must safely default newly introduced arrays/fields without deleting existing data. Use shared locks/mutation helpers already established by the project. Do not bypass database lock ownership, compare-and-swap, or fencing guarantees.

Provide a deterministic seed script for local/test-only fixtures at `scripts/seed-submissions.ts`. Do not seed production records or run the script automatically in production.

## 9.5 Duplicate and cooldown rules

Canonical duplicate identity:

`CHAIN:lowercase(contractAddress)`

Enforce active duplicate detection across the relevant active statuses. A rejected submission can be resubmitted after 30 days. A `PUBLISHED` record permanently blocks a second publication/submission for the same underlying token identity according to the policy. The server is authoritative. Concurrent requests must not both pass the duplicate check.

## 9.6 Pagination and event retention

- Default queue page size: 20.
- Maximum page size: 100.
- Validate cursor/page parameters and apply bounded search/filter values.
- If event history exceeds 200 entries, archive/compact according to a documented retention policy without losing required audit provenance. Never silently delete evidence required for published Alpha provenance or security investigation.

## 9.7 API endpoints

Implement or extend the following endpoints using existing route conventions:

- `POST /api/alpha-submissions` — create a user submission.
- `GET /api/alpha-submissions` — fetch only the authenticated user's own submissions.
- Contract lookup endpoint — read-only lookup using supported-chain validation and wallet rate limit.
- Response endpoint — submitter response to `MORE_INFO_REQUIRED`.
- Admin queue GET — admin-only, paginated queue and filters.
- Admin submission PATCH — admin-only status/review action.
- Extend `POST /api/alphas` — accept/persist `sourceSubmissionId` through the existing publishing lifecycle.

Use the actual current route layout if it differs, but preserve these endpoint semantics. Document any path substitution in the Phase 0 file map.

## 9.8 State transitions

Enforce transitions server-side. At minimum:

- New submission → `SUBMITTED`.
- `SUBMITTED` → `UNDER_REVIEW`.
- `UNDER_REVIEW` → `SHORTLISTED`, `REJECTED`, or `MORE_INFO_REQUIRED`.
- `MORE_INFO_REQUIRED` → return to review after a valid submitter response.
- `SHORTLISTED` → remains `SHORTLISTED` while Admin Call Editor is prepared/edited.
- `SHORTLISTED` → `PUBLISHED` only after the existing Alpha publish operation succeeds.
- Invalid transitions return HTTP 409 and must not mutate state.

Rejected resubmission after cooldown creates a new valid submission record linked by history as appropriate; do not rewrite a prior rejected record into a new active submission.

## 9.9 Publishing provenance and reconciliation

The existing Alpha publishing operation remains the only publication route. When an Alpha is successfully published:

1. Persist the Alpha with `sourceSubmissionId`.
2. Atomically update the source submission to `PUBLISHED` and record `publishedAlphaId`/timestamp/event.
3. Enforce a uniqueness constraint/atomic guard so only one published Alpha exists for a given `sourceSubmissionId`.
4. If one side succeeds and the other fails, do not pretend the full operation completed. Reconcile on the next Review Queue load in a bounded batch and write a `SYSTEM` event describing the repair.
5. A repeated publish request must return the existing publication result or a safe conflict; never create a second Alpha from the same submission.

## 9.10 Security requirements

- Derive wallet identity from the authenticated server session; ignore or reject a client-provided wallet.
- Ignore or reject client-supplied tier, admin role, review status, and reviewer identity.
- Require existing Admin signed authentication for admin queue operations.
- CSRF protection must follow the existing project pattern.
- Validate supported chain and chain-specific contract syntax.
- Strict URL validation; prevent `javascript:`, `data:`, malformed schemes, SSRF, redirects to private/internal networks, and arbitrary server-side URL fetches.
- Request body maximum: 8 KB for submission payloads.
- Validate ticker length and normalization.
- Bound search, pagination, notes, URLs, and all arrays.
- Do not return stack traces, secrets, private admin notes, or internal provider details.
- Apply rate limits and idempotency as specified in Part 2.13.
- Fail closed when authorization or persistence authority cannot be established.

## 9.11 Environment configuration

Document and validate these configuration defaults in `.env.example` and server-side config:

```env
RATE_LIMIT_SUBMIT_PER_WALLET=5
RATE_LIMIT_SUBMIT_PER_IP=20
RATE_LIMIT_LOOKUP_PER_WALLET=30
RATE_LIMIT_ADMIN_QUEUE=120
RATE_LIMIT_ADMIN_PATCH=60
SUBMISSION_RESUBMIT_COOLDOWN_DAYS=30
ADMIN_REVIEW_RECONCILE_BATCH_SIZE=10
SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED=false
```

Keep production secret values out of documentation and source control. These variables control limits/policy only; do not create secrets or deployment configuration without owner authorization.

---

# PART 10 — FILE MAP AND IMPLEMENTATION SURFACE

## 10.1 Pre-flight rule

Before changing code, inspect the current checked-out branch and actual file tree. For every expected file below, report `EXISTS`, `RENAMED`, or `MISSING`. If missing or renamed, identify the real equivalent and explain the substitution. Do not blindly create a parallel replacement component when an existing equivalent is already present.

## 10.2 Existing files expected to be reviewed/modified where present

- `src/components/dashboard/DashboardSidebar.tsx` (or actual sidebar path).
- `src/components/dashboard/DashboardNavigationContext.tsx` (or actual navigation context).
- `src/components/dashboard/DashboardOverview.tsx`.
- `src/components/dashboard/IncubatorHub.tsx`.
- `src/components/dashboard/AlphaCallCard.tsx`.
- `src/components/dashboard/AlphaInspectorModal.tsx`.
- `src/components/dashboard/WorkspaceFilterBar.tsx`.
- Actual dashboard header component.
- `src/components/stake/StakeClientView.tsx`.
- `src/components/stake/DashboardStakingCard.tsx`.
- `src/components/campaigns/CampaignSection.tsx`.
- `src/components/admin/AdminWorkspace.tsx` or actual Admin workspace.
- `src/contexts/AuthContext.tsx` or current auth provider.
- `src/contexts/GenesisContext.tsx` or current membership provider.
- `src/contexts/WalletContext.tsx` or current wallet provider.
- `src/lib/types.ts`.
- `src/server/db.ts`.
- `src/server/alphas-data.ts` or actual Alpha data module.
- `src/app/api/alphas/route.ts` or actual Alpha route.
- `src/app/globals.css`.
- `tailwind.config.ts`.

Preserve actual code organization; these are expected review locations, not permission to overwrite their current implementation wholesale.

## 10.3 New files expected where no equivalent exists

- `src/lib/chains.ts`.
- `src/lib/verification-gate.ts`.
- `src/lib/alpha-submissions.ts`.
- Server-side Alpha submission data/service module.
- API route(s) for Alpha submissions, lookup, user response, and admin queue/review.
- `src/components/account/AccountDrawer.tsx`.
- `src/components/dashboard/AlphaResearchDrawer.tsx`.
- `src/components/dashboard/SubmitAlphaWorkspace.tsx`.
- `src/components/dashboard/SubmissionStatus.tsx`.
- `src/components/admin/ReviewQueueWorkspace.tsx`.
- `scripts/seed-submissions.ts` (test/local only).

If equivalent files already exist, extend them rather than creating duplicates.

## 10.4 Phase 0 file map deliverable

Produce a table with:

- Expected path.
- Actual path.
- State (`EXISTS`, `RENAMED`, `MISSING`).
- Current responsibility.
- Proposed action.
- Risk/preservation notes.

No Phase 1 coding until this inventory and the gap report are complete.

---

# PART 11 — TESTING AND ACCEPTANCE VERIFICATION

## 11.1 Unit tests

Add or update tests for:

- Legacy workspace normalization.
- Canonical Alpha inner-tab routing.
- Sidebar/menu visibility for every role/tier state.
- Supported-chain validation.
- Contract address validation per chain.
- URL validation and unsafe scheme rejection.
- Ticker normalization and 1–16 length boundary.
- Duplicate detection and concurrent duplicate prevention.
- 30-day rejection cooldown.
- Valid/invalid submission status transitions.
- Private-note/user-response privacy sanitization.
- Source provenance and one-publication-per-submission uniqueness.
- `returnTo` validation, single-use consumption, and wallet-switch clearing.
- Verification dismissal in-memory behavior and hard-refresh reset.

## 11.2 API and security tests

Verify at least:

- Unauthenticated submit: HTTP 401.
- Authenticated but non-PRO submit: HTTP 403.
- Valid PRO submit: HTTP 201.
- Duplicate or idempotency conflict: HTTP 409 or stored idempotent response according to the same-key/different-key case.
- Invalid chain, address, URL, ticker, or payload: HTTP 400.
- Oversized payload: HTTP 413.
- Rate limit: HTTP 429 plus `Retry-After`.
- Own submission list contains only own records.
- User cannot retrieve another wallet's submission.
- Private notes never appear in user-facing serialization.
- Client-forged wallet/tier/admin/status fields are ignored/rejected.
- Admin endpoints reject non-admin sessions.
- Idempotency key retry returns stored result for 24 hours.
- Concurrent duplicate submissions yield exactly one accepted record.
- Persistence/KV/lock failures fail safely.
- Partial publication reconciles and does not duplicate Alpha records.
- `sourceSubmissionId` uniqueness is enforced atomically.

## 11.3 Browser / Playwright tests

Test desktop and mobile flows for:

- All six workspace navigation items.
- Correct sidebar visibility for Guest/Free, Member, PRO, and Admin.
- Active item and query URL synchronization.
- Browser back/forward synchronization.
- Legacy URL normalization.
- Refresh persistence of current workspace.
- Mobile drawer open, click navigation, Escape, focus trap, scroll lock, and focus return.
- Account Drawer tabs and relocation of existing features.
- Getting Started visibility conditions.
- Overview verification banner conditions and dismissal.
- `returnTo` workflow and no automatic execution after return.
- Wallet switch/disconnect handling.
- Alpha/Max Alpha entitlement and filter separation.
- Research drawer desktop/mobile, lazy chart load, and external links.
- Submit Alpha access denial and PRO workflow.
- Submission status tracker and `MORE_INFO_REQUIRED` response.
- Review Queue admin-only access and publication hand-off to existing Call Editor.
- Stake disconnected, unverified, verified, pending, and success states.
- Raids available/completed/pending-review and guest verification flow.
- Responsive screenshots at agreed breakpoints.

## 11.4 Accessibility

Use `@axe-core/playwright` or equivalent. Require zero critical and serious violations across the six workspaces and Account Drawer states. Test keyboard-only interaction, visible focus, accessible names, contrast, dialog semantics, and reduced motion. Do not fix tests by removing interactive elements or weakening assertions.

## 11.5 Required project commands

Run the actual scripts from `project-dev/` and report real exit codes/results:

```bash
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:e2e
npm run test:browser
npm run build
```

If any script does not exist, report that fact and use the repository's actual equivalent. Do not invent a passing result. Do not skip an existing suite silently. Do not weaken assertions, delete failing tests, or convert blocked tests to passes.

---

# PART 12 — IMPLEMENTATION PHASES AND EXECUTION ORDER

Implementation must follow this sequence. Do not jump ahead or combine phases in a way that hides regression evidence.

## Phase 0 — Audit and baseline

- Confirm working directory is `project-dev/`.
- Confirm current branch is `feat/alpha-research-ux` and baseline commit is the authorized local `70fdcb3` ancestry.
- Preserve the five Amendment 04 commits already on the base branch.
- Preserve pre-existing uncommitted runtime/test artifacts. Do not clean or reset them without explicit instruction.
- Confirm no accidental source changes exist before starting.
- Produce the file-existence map from Part 10.
- Run baseline tests and record actual outcomes.
- Audit every sidebar item on desktop and mobile; identify root causes for any item that is visually present but does not respond or navigate correctly.
- Inspect the supplied dashboard screenshot directly in Antigravity; compare it with this spec and document design gaps.
- Review `PRE_FLIGHT.md` and `DECISIONS.md`; update them with current verified facts and resolved decisions.
- Produce the Phase 0 gap report and risks.
- **Stop for review before Phase 1.**

## Phase 1 — Design foundation

- Add Ink/Mint CSS variables alongside existing values.
- Extend Tailwind tokens.
- Create/confirm reusable button, card, input, badge, typography, and focus recipes.
- Do not remove old tokens until migration is verified.
- Capture baseline and post-foundation screenshots.

## Phase 2 — Navigation and auth foundation

- Implement one canonical AuthSession context.
- Normalize workspace routing and legacy route mappings.
- Implement six-item sidebar and access-based visibility.
- Synchronize query, active item, back/forward, and refresh.
- Implement verification gate and wallet-scoped returnTo.
- Ensure server authorization remains authoritative.

## Phase 3 — Overview and Account Drawer

- Simplify Overview to the approved blocks.
- Add single verification block and membership strip.
- Add eligible Latest Alpha and Raids Available blocks.
- Add conditional contextual notice.
- Move existing account utilities to Account Drawer tabs without deleting them.
- Verify empty-state collapse and drawer accessibility.

## Phase 4 — Stake and verification routing

- Enforce unverified redirect before Stake component mount.
- Implement exactly one CTA per state.
- Preserve StakePoint, transaction verification, lock/unlock/cooldown, and server entitlement.
- Test transaction pending, failure, success, refresh, and duplicate-click behavior.

## Phase 5 — Alpha Feed

- Implement Alpha and Max Alpha inner tabs.
- Enforce entitlement on both frontend and backend.
- Implement isolated filters/sorts.
- Add AlphaResearchDrawer with lazy chart and responsive behavior.
- Preserve lifecycle event history and existing market data.

## Phase 6 — Submission backend

- Add supported-chain helpers.
- Extend DB/KV schema safely.
- Implement submission service, idempotency, rate limits, duplicate prevention, cooldown, user list, lookup, response endpoint, admin queue/PATCH, and audit events.
- Add security and concurrency tests before frontend integration.

## Phase 7 — Submission UI

- Add PRO-only Submit Alpha workspace.
- Implement form validation and graceful lookup preview.
- Add private user submission tracker and status timeline.
- Implement `MORE_INFO_REQUIRED` response.

## Phase 8 — Review Queue

- Add Admin-only Review Queue and internal tabs.
- Implement paginated queue, filters/counts, detail panel, private notes, and valid transitions.
- Connect Prepare Publication to the existing Admin Call Editor.

## Phase 9 — Publishing integration

- Extend the existing Alpha publish path with `sourceSubmissionId`.
- Atomically mark source submission PUBLISHED only after successful publication.
- Enforce publication uniqueness.
- Implement partial-failure reconciliation.
- Verify existing draft/published/archived/multi-destination workflows are not regressed.

## Phase 10 — Raids

- Align Raid workspace filters/status labels.
- Implement PENDING REVIEW sub-badge for submitted but unapproved proof.
- Apply guest verification return flow.
- Preserve all Raid challenge, signature, persistence, anti-replay, reward, and recovery behavior.

## Phase 11 — Full QA and final design cleanup

- Run the complete test matrix and project scripts.
- Run desktop/mobile manual interaction audit.
- Run accessibility tests.
- Verify no hidden duplicate features remain.
- Remove obsolete design tokens only after confirming no active references.
- Capture final screenshots and document known limitations.
- Produce final execution report.
- Stop without merge or deployment.

---

# PART 13 — REQUIRED EXECUTION REPORT

At completion, deliver a factual report with the following structure:

1. **Executive summary** — completed, partial, blocked, and not started.
2. **Baseline and branch** — current branch, base branch, starting SHA, final SHA.
3. **Phase-by-phase status** — evidence for each of Phases 0–11.
4. **Files changed** — added, modified, deleted (deletions require explicit approval), and why.
5. **Navigation audit** — six entries, desktop/mobile behavior, routes, role visibility, and root causes fixed.
6. **Design report** — tokens, layout, typography, component changes, screenshots.
7. **Backend report** — model/schema, routes, authorization, rate limits, idempotency, concurrency, audit trail, reconciliation.
8. **Frontend report** — Overview, Feed, Submit Alpha, Raids, Stake, Review Queue, Account Drawer.
9. **Preservation regression** — wallet, tiers, StakePoint, Telegram, Alpha publishing, Raids, Admin tools, and token market data.
10. **Test results** — exact command, exit code, pass/fail/skip/blocked count, and reason. No invented results.
11. **Outstanding issues** — severity, impact, workaround, and owner action required.
12. **Git status** — branch, commit, working tree, uncommitted artifacts, and PR state.
13. **Deployment status** — explicitly state that no merge to `main` and no production deployment occurred.

The report must distinguish `PASS`, `FAIL`, `BLOCKED`, `NOT RUN`, and `NOT APPLICABLE`. Do not describe a test as passing if it only compiled or was listed without being executed.

---

# PART 14 — DEFINITION OF DONE AND FINAL DIRECTIVE

## 14.1 Navigation and authorization

- Exactly six primary workspaces are present.
- Sidebar visibility matches the access matrix.
- No independent Max Alpha or Admin menu item.
- Every menu item works on desktop and mobile.
- Current workspace, URL, refresh, and browser history stay synchronized.
- Direct URLs are independently authorized server-side.
- Wallet switch/disconnect cannot carry verification or entitlement to a different wallet.

## 14.2 Overview and Account Drawer

- Overview contains only the approved blocks.
- Verification appears only in Block 0.
- Membership strip reflects authoritative state.
- Latest Alpha never leaks Max Alpha content to Members.
- Empty Latest Alpha and Raids blocks collapse.
- Contextual notices appear only for real events and dismiss by event ID.
- Existing account features are relocated into the proper drawer tabs and remain functional.

## 14.3 Alpha Feed

- Alpha and Max Alpha are inner tabs.
- Member/PRO restrictions work in UI and API.
- Filters are independent by tab.
- Research drawer is responsive and lazy-loads heavy chart content.
- Lifecycle history remains append-only.
- Provenance/attribution behavior respects the feature flag.

## 14.4 Submit Alpha

- Only verified PRO users can submit.
- Fields and validation follow Part 5.3.
- No unsafe URL or unsupported chain is accepted.
- Duplicate, cooldown, rate-limit, and idempotency rules are enforced server-side.
- Submitter sees only their own records.
- User cannot access private admin notes or another user's data.

## 14.5 Review Queue and publishing

- Only authorized Admin can access the queue and admin APIs.
- Status filters/counts are based on persisted records.
- Private notes remain private.
- Invalid state transitions fail safely.
- Prepare Publication opens the existing Call Editor.
- Submission remains SHORTLISTED until publish succeeds.
- Published Alpha records include `sourceSubmissionId`.
- At most one published Alpha exists for each source submission.
- Partial publication failure is reconciled without duplication.

## 14.6 Stake and Raids

- Stake uses one primary CTA in each state.
- Unverified Stake access redirects before the component mounts.
- Existing StakePoint, signature verification, lock/unlock/cooldown, and entitlement calculations remain intact.
- Raids distinguish proof submitted from proof approved.
- Guest gating returns to Raids without auto-executing the gated action.
- Existing Raid replay protection, persistence, recovery, and rewards remain intact.

## 14.7 Design, accessibility, and reliability

- New Ink/Mint system is consistently applied.
- No forbidden glow/gradient/glass patterns remain in the migrated surfaces.
- Layout is consistent at desktop, tablet, and mobile widths.
- Keyboard navigation, visible focus, screen-reader semantics, and reduced motion are verified.
- Axe critical/serious issues are zero or explicitly documented as blocked with a concrete reason.
- All relevant tests and scripts have actual recorded results.
- No fake production data or fabricated metrics are introduced.

## 14.8 Process controls

- All implementation remains on `feat/alpha-research-ux`.
- Existing Amendment 04 commits and pre-existing runtime/test artifacts are preserved.
- No destructive cleanup or reset is performed without explicit approval.
- No unapproved secret or deployment setting is changed.
- No merge to `main`.
- No production deployment.
- Stop after the final report and wait for separate owner authorization before any merge/deployment action.

## 14.9 Final directive

Treat this reconstructed working copy as the implementation brief supplied in response to the owner's latest request. Treat any ambiguity as an item to report, not an invitation to invent product behavior. Preserve the existing application and security invariants. Implement in the prescribed order, verify every interaction, and stop before merge or production deployment.

**END OF PARTS 0–14**
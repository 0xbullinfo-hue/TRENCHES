# TRENCHLABS — Product-Wide Feature Preservation Matrix (Phases 3–11)

**Governing Directives:**
- [TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md](TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md) *(Reconstructed working specification)*
- Product-Wide Feature Preservation Directive (`Phases 3–11`)
- [../DECISIONS.md](../DECISIONS.md) (`D1–D8`, `S1–S4`)

> Every feature removed from Overview or reorganized across workspaces MUST remain functionally intact with its backend APIs, database operations, entitlement guards, and user workflows verified by regression tests. Removing UI from Overview never authorizes deleting functionality from the application.

---

## A. Wallet & Authentication

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| Solana wallet connect, switch, disconnect | `TerminalHeader.tsx`, `TrenchWalletModal.tsx`, `WalletContext.tsx`, `AuthContext.tsx` | Wallet adapter + `DELETE /api/auth/session` on wallet switch/disconnect | Available to all users; clears session cookie + pending state immediately on switch | Top utility header (`CONNECT` / wallet pill) + `Account Drawer -> WALLET` | Top header right cluster or `Account Drawer -> Wallet -> Switch / Disconnect` | [phase1_auth_and_navigation.test.mjs](../tests/unit/phase1_auth_and_navigation.test.mjs), [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [phase3-overview-and-drawer.spec.ts](../tests/browser/phase3-overview-and-drawer.spec.ts) |
| Signature-based wallet verification | `DashboardOverview.tsx` (Block 0), `AuthContext.tsx` | `POST /api/auth/session` (`verifySolanaSignature`, replay protection via KV/memory) | Triggered **only** on Overview Block 0 (`Verify Wallet`) per Part 4.7; zero duplicate verification prompts elsewhere | `Overview` (Block 0 signature alert banner) | Overview top banner (`VERIFY WALLET`); other gated tabs redirect to Overview via wallet-scoped `returnTo:<wallet>` and return automatically on verification | [phase1-auth-and-navigation.spec.ts](../tests/browser/phase1-auth-and-navigation.spec.ts), [phase3-stake-and-raids.spec.ts](../tests/browser/phase3-stake-and-raids.spec.ts) |
| Session creation, refresh, expiration, & `hasPublishedAlpha` availability | `src/app/api/auth/session/route.ts`, `sessionState.ts`, `AuthContext.tsx` | `GET / POST / DELETE /api/auth/session`, `resolveWalletEntitlement`, `hasPublishedAlphaRecords()` (`src/server/alphas-data.ts`) | Fail-closed (`401` when unauthenticated; `cryptoVerified === false` until verified matching wallet); `hasPublishedAlpha` leaks no call metadata | Used across Overview, Header, Account Drawer, Sidebar | Automatic on load, connect, verify, and reload (`GET /api/auth/session`) | [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[2/9]`, [social-posts-e2e.spec.ts](../tests/browser/social-posts-e2e.spec.ts) |

---

## B. Membership & Staking

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| Membership status summary & PRO stake expiry countdown | `DashboardOverview.tsx` (Block 1), `sessionState.ts` | `GET /api/auth/session` (`stakedAmount`, `tokenSymbol = 'GENESIS'`, `tierExpiresAt`), `resolveWalletEntitlement` (`src/server/entitlements.ts`) | Reflects holding/staking tier (`free`, `member`, `pro`, `unknown`); Admin isolated separately (`isAdmin`) per `D1` | `Overview` (Block 1 membership strip) + `Account Drawer` header | `/dashboard` top membership card & Account Drawer header | [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[1/9]` |
| Staking, unstaking, StakePoint pools, tx verification & cooldowns | `StakeClientView.tsx`, `CurrentStakeCard.tsx`, `StakeForm.tsx`, `StakeRouteGuard.tsx`, `IncubatorHub.tsx` *(redundant `DashboardStakingCard.tsx` deduplicated per D9 while kept preserved for unrelated tests)* | `GET /api/stake/status`, `POST /api/stake/confirm`, `GET /api/stakepoint/pools`, `GET /api/tiers/current`, `src/server/db.ts` | Connected & server-verified required before mounting `StakeClientView`; disconnected sees single `CONNECT TO STAKE` CTA; verified sees single `LOCK TOKENS` CTA & restrained StakePoint pool link | Dedicated `Stake` workspace (`/dashboard?tab=STAKE` and `/dashboard/stake`) | Sidebar `Stake`, Overview `View Stake` (verified non-PRO), or Drawer `Stake to unlock Pro` | [phase3_stake_and_raids.test.mjs](../tests/unit/phase3_stake_and_raids.test.mjs), [phase4_stake_and_routing.test.mjs](../tests/unit/phase4_stake_and_routing.test.mjs), [phase3-stake-and-raids.spec.ts](../tests/browser/phase3-stake-and-raids.spec.ts), [phase4-stake-routing.spec.ts](../tests/browser/phase4-stake-routing.spec.ts), [stakepoint.test.mjs](../tests/stakepoint.test.mjs) |
| PRO Unlock USD Progress Bar & TWAP Provenance | `src/components/dashboard/ProProgressBar.tsx` *(relocated from Overview)* | `GET /api/stake/status` (`gap_to_pro_usd`, `thresholds.pro.usd_target`, `twap_source`, `stale`) + `MarketDataBadge` | Verified wallets fetch live gap; Guest/Unverified keep local baseline without triggering premature 401 session calls | `Account Drawer -> WALLET` tab | Top header Avatar -> `WALLET` tab -> `PRO TIER UNLOCK PROGRESS` + `Stake to unlock Pro` link | [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[9/9]` |

---

## C. Alpha Research & Personal Portfolio

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| Alpha Calls & Max Alpha feeds, search, chain filters, sorting, inspector modal & live market data | `IncubatorHub.tsx`, `WorkspaceFilterBar.tsx`, `AlphaCard.tsx`, `AlphaInspectorModal.tsx` | `GET /api/alphas`, `src/server/market-data.ts`, `src/server/market-view.ts` | Member unlocks `ALPHA`; PRO unlocks `ALPHA` + `MAX_ALPHA`; Free/Guest/Unverified sidebar items hidden & direct URL shows fail-closed restriction screen | `Alpha Feed` workspace (`/dashboard?tab=ALPHA_FEED&feed=ALPHA|MAX_ALPHA`) + Overview Block 2 Latest Alpha teaser | Sidebar `Alpha Feed` (inner `Alpha Calls` / `Max Alpha` tabs) or Overview `OPEN ALPHA CALLS` / `OPEN MAX ALPHA` | [dashboard_redesign.test.mjs](../tests/unit/dashboard_redesign.test.mjs), [dashboard-responsive.spec.ts](../tests/browser/dashboard-responsive.spec.ts), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[3/9]` |
| Unified Saved / Pinned Alpha & Raid Posts (`MyPinnedPosts`) | `src/components/dashboard/MyPinnedPosts.tsx` *(relocated from Overview)* | `GET / POST / DELETE /api/favorites`, `/api/alphas`, `/api/campaigns`, wallet-scoped storage | Enforces tier rules (`isMemberOrAbove` for Alpha, `isProTier` for Max Alpha; Admin alone does not bypass); unpin triggers `toggleFavorite` | `Account Drawer -> CONTENT` tab (`#pinned-posts`) | Top header Avatar -> `CONTENT` tab -> filter (`All`/`Alpha`/`Max Alpha`/`Raid`), `Open`, `Unpin` | [unified_favorites_and_overview.test.mjs](../tests/unit/unified_favorites_and_overview.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[9/9]` |
| Personal Call History & Claim Log (`UserCallHistoryPanel`) | `src/components/dashboard/UserCallHistoryPanel.tsx` *(relocated from Overview)* | `portfolio` from `GET /api/alphas` (`claimedCount`, `totalRealizedPnl`, `history`) | Connected & verified wallet allocation history; unentitled sees connect/verify guidance | `Account Drawer -> HISTORY` tab (`#account-activity`) | Top header Avatar -> `HISTORY` tab -> call rows / `Show all` / `Explore Active Calls` | [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[9/9]` |
| Weekly Performance Digest & Public Ledger link (`WeeklyPerformanceDigest`) | `src/components/dashboard/WeeklyPerformanceDigest.tsx` *(relocated from Overview)* | `GET /api/ledger?limit=100&sort=newest` + `/ledger` page | Free/Unverified viewers receive ticker-sanitized preview (`Free preview`); Member/PRO view full 7-day tickers & multipliers | `Account Drawer -> HISTORY` tab + `/ledger` route | Top header Avatar -> `HISTORY` tab -> `Weekly performance digest` + `Full ledger` link | [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[9/9]` |

---

## D. Alpha Submission & Administration

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| Submit Alpha research flow *(PRO submission form/placeholder until Phase 6 pipeline)* | `IncubatorHub.tsx` | Existing `POST /api/alphas` & planned Phase 6 submission endpoints | Verified **PRO** holding/staking entitlement only per `D1` (Admin alone does not unlock `SUBMIT_ALPHA`) | `Submit Alpha` workspace (`/dashboard?tab=SUBMIT_ALPHA`) | Sidebar `Submit Alpha` | [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [dashboard-responsive.spec.ts](../tests/browser/dashboard-responsive.spec.ts) |
| Admin Review Queue, Call Editor, Publication Lifecycles, & Admin Ledger | `AdminWorkspace.tsx`, `src/app/(terminal)/admin/ledger/*`, `IncubatorHub.tsx` | `GET / POST / PUT / DELETE /api/alphas`, `/api/admin/campaigns*`, `/api/admin/ledger*`, `/api/admin/market-data` | Strictly server-verified Admin (`authSession.isAdmin === true`) per `D1`; direct URL shows fail-closed unauthorized panel | `Review Queue` workspace (`/dashboard?tab=REVIEW_QUEUE`) + `/admin/ledger` | Sidebar `Review Queue` (Admin only) or Admin Ledger management links | [admin_role_isolation.test.mjs](../tests/unit/admin_role_isolation.test.mjs), [phase1_auth_and_navigation.test.mjs](../tests/unit/phase1_auth_and_navigation.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[3/9]` |

---

## E. Raids & Campaigns

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| Campaign discovery, proof challenge/submission, anti-replay, & Admin reward approval | `CampaignSection.tsx`, `CampaignCard.tsx`, `AdminWorkspace.tsx`, `DashboardOverview.tsx` (Block 3 teaser) | `GET /api/campaigns`, `POST /api/campaigns/[id]/challenge`, `POST /api/campaigns/[id]/submit`, `/api/admin/campaigns*`, `/api/admin/campaign-recovery` | Public browse; verified wallet required for proof submission (guests route cleanly via Overview + `returnTo`); Admin required for approval/airdrop | `Raids` workspace (`/dashboard?tab=RAIDS`) + Overview Block 3 active Raid teaser | Sidebar `Raids`, Overview `OPEN RAIDS`, Drawer Pinned `Open` (`?raidId=...`) | [social-posts-e2e.spec.ts](../tests/browser/social-posts-e2e.spec.ts), [phase3-stake-and-raids.spec.ts](../tests/browser/phase3-stake-and-raids.spec.ts), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[4/9]` |
| Real-event Overview Block 4 notices & Submission Status Updates | `DashboardOverview.tsx`, `overviewModel.ts`, `AccountDrawerContext.tsx`, `AccountDrawer.tsx` | `/api/campaigns?wallet=...`, `localStorage` dismissal keyed by `walletAddress + event.id`, `acknowledgeSubmissionNotifications` | Sanitized by tier (`sanitizeContextualNoticeForTier` strips Max Alpha references from unentitled users); cleared immediately on wallet switch | `Overview` (Block 4 single high-priority notice) + `Account Drawer -> HISTORY` & notification dot | Overview Block 4 action/dismiss (`[×]`), Header avatar mint dot -> `HISTORY` (`Mark reviewed` / `View Raid ->`) | [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[5/9]`, `[7/9]`, `[9/9]` |

---

## F. Telegram Integration

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| Bot linking, 4-state status readout, group invite & notification preferences (`New Calls`, `TP Hits`, `SL Triggers`, chains) | `TelegramVerificationCard.tsx`, `TelegramStatusBanner.tsx` *(relocated from Overview/header)* | `GET /api/verification/status`, `POST /api/verification/session`, `POST /api/verification/notifications`, `/api/telegram/*` | Requires verified wallet + Member/PRO holding/staking entitlement; Admin passes `isAdmin` separately without faking PRO group access | `Account Drawer -> NOTIFICATIONS` tab + compact `TelegramStatusBanner` | Top header Avatar -> `NOTIFICATIONS` tab (unverified wallets get `Go to Overview ->` guidance without duplicate Verify buttons) | [telegram_ui_states.test.mjs](../tests/unit/telegram_ui_states.test.mjs), [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[9/9]` |

---

## G. Multi-Chain EVM Binding & Wallet Management

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| 0x EVM address binding (`setBoundEvmAddress`), validation & clear | `AccountDrawer.tsx`, `GenesisContext.tsx` *(relocated from Overview)* | Client wallet-scoped persistence in `GenesisContext` (`0x[a-fA-F0-9]{40}` validation) | Connected wallet scoped (`evmState.wallet === publicKeyBase58` prevents cross-wallet draft leaks) | `Account Drawer -> WALLET` tab (`Multi-Chain EVM Binding`) | Top header Avatar -> `WALLET` tab -> `MAP 0x` / `Change` | [phase2-overview-and-drawer.spec.ts](../tests/browser/phase2-overview-and-drawer.spec.ts), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[9/9]` |

---

## H. Onboarding Checklist & Setup Requirements

| Existing Feature | Existing Component & File Path | Backend / API / DB Dependencies | Permissions & Entitlement Rules | New Dashboard Location | New Access / Navigation Path | Regression Test Proof |
|---|---|---|---|---|---|---|
| 4-step Onboarding Checklist + 4-condition Part 2.4 Getting Started visibility | `OnboardingChecklist.tsx`, `AccountDrawer.tsx`, `AccountDrawerContext.tsx` *(relocated from Overview)* | Per-wallet `localStorage` dismissal (`trenchlabs_onboarding_dismissed_v1:<wallet>`), `/api/verification/status` | Step 1 stays incomplete (`sign once in Overview to verify`) until `cryptoVerified === true`; tab stays visible unless all 4 Part 2.4 conditions hold | `Account Drawer -> GETTING STARTED` tab (`#drawer-panel-GETTING_STARTED`) | Top header Avatar -> `GETTING STARTED` tab -> `Stake on StakePoint`, `Browse Calls ->`, or `Dismiss` | [onboarding_checklist.test.mjs](../tests/unit/onboarding_checklist.test.mjs), [phase2_overview_and_drawer.test.mjs](../tests/unit/phase2_overview_and_drawer.test.mjs), [phase3_overview_and_drawer.test.mjs](../tests/unit/phase3_overview_and_drawer.test.mjs) `[6/9]`, `[9/9]` |

---

## Known Limitations & Scheduled Improvements (Phase 3 Closure Baseline)

The following existing scope boundaries remain active at Phase 3 closure and must be preserved until their dedicated implementation phases:

1. **Pinned Alpha Detail Navigation (`AccountDrawer -> CONTENT`):** Clicking `Open` on a saved Alpha Call or Max Alpha setup in [MyPinnedPosts.tsx](../src/components/dashboard/MyPinnedPosts.tsx) via [AccountDrawer.tsx](../src/components/account/AccountDrawer.tsx#L453-L455) navigates directly to `ALPHA_FEED` (`ALPHA` or `MAX_ALPHA` feed) with `?callId=<id>`, verifies server entitlement, and opens [AlphaResearchDrawer.tsx](../src/components/dashboard/AlphaResearchDrawer.tsx) for the selected item (fail-closed if unentitled, stale, or disconnected).
2. **Legacy `?tab=WATCHLIST` Route Handling:** Per Part 4, `/dashboard?tab=WATCHLIST` normalizes cleanly to `OVERVIEW`, while saved Alpha and Raid items reside in **Account Drawer -> `CONTENT`** (`MyPinnedPosts`) rather than auto-opening the drawer on page load.
3. **Client-Side Wallet-Scoped EVM Binding:** Multi-chain `0x` EVM binding in [AccountDrawer.tsx](../src/components/account/AccountDrawer.tsx#L653-L713) (`setBoundEvmAddress` in [GenesisContext.tsx](../src/context/GenesisContext.tsx)) persists client-side per connected wallet rather than through a backend database endpoint.
4. **Submit Alpha Backend Pipeline:** Full PRO research submission persistence, duplicate detection, cooldown enforcement, `MORE_INFO_REQUIRED` resubmission endpoints, and audit event logs remain scheduled for **Phase 6** (backend) and **Phase 7** (UI) per [DECISIONS.md](../DECISIONS.md) (`S3`).


### Phase 6 Update — Alpha Submission Backend Complete
- **Backend Implemented (Phase 6):**
  - `src/lib/chains.ts` & `src/lib/alpha-submissions.ts`: Canonical chain/CA normalization, status transition rules, URL/note/ticker validators, and contributor DTO sanitization (`internalNotes` / `reviewedBy` stripped).
  - `src/server/db.ts`: `alpha_submissions`, `alpha_submission_idempotency`, `alpha_submission_dedup_index`, and `alpha_submission_reconcile_markers` collections + `withDbLock` export.
  - `src/server/alpha-submissions.ts`: Locked submission creation, UUIDv4 `Idempotency-Key` replay/conflict, active/published + `calls_registry` dedup, 30-day rejection cooldown, `MORE_INFO_REQUIRED` contributor response, Admin queue & review transitions, 1-to-1 publication provenance, and reconciliation.
  - Endpoints: `GET/POST /api/alpha-submissions`, `GET /api/alpha-submissions/lookup`, `POST /api/alpha-submissions/[id]/respond`, `GET /api/admin/alpha-submissions`, `PATCH /api/admin/alpha-submissions/[id]`, plus `sourceSubmissionId` provenance integration in `POST /api/alphas`.
- **Remaining UI Work (Phase 7 & 8 — Scheduled):**
  - `SubmitAlphaWorkspace` UI and `ReviewQueueWorkspace` UI remain to be wired to these Phase 6 backend endpoints in Phases 7 and 8.

### Phase 7 Update — Submit Alpha Workspace Complete
- **UI Implemented (Phase 7):**
  - `src/components/dashboard/SubmitAlphaWorkspace.tsx` wired into `SUBMIT_ALPHA` in `src/components/dashboard/IncubatorHub.tsx`.
  - **Submit Alpha form:** Canonical chains (`SOLANA | ETHEREUM | BASE | BSC`), chain-aware CA normalization, ticker, X/Twitter URL, optional HTTPS website (`validateHttpsWebsiteUrl` updated to accept empty), optional 280-char research note, real-time validation, read-only contract lookup preview with honest unavailable fallback, and UUIDv4 `Idempotency-Key` reuse on retry / rotation on completion.
  - **My Submissions tracker:** Real API-backed submission list (`GET /api/alpha-submissions`), semantic status badges (`SUBMITTED`, `UNDER_REVIEW`, `MORE_INFO_REQUIRED`, `SHORTLISTED`, `PUBLISHED`, `REJECTED`), expandable event timeline, and `MORE_INFO_REQUIRED` response flow (`POST /api/alpha-submissions/[id]/respond`) accessible to original verified contributors even after PRO expiry.
- **Remaining UI Work (Phase 8 — Scheduled):**
  - `ReviewQueueWorkspace` Admin UI remains to be wired to `/api/admin/alpha-submissions` in Phase 8.

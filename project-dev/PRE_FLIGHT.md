# TRENCHLABS — Phase 0 Audit & Baseline (`DEFINITIVE MASTER PATCH v1.0`)

**Date:** 2026-11-22  
**Working Specification:** [docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md](docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md) *(Reconstructed working copy — Parts 0–14, 1,374 lines; supersedes Master Spec V2.0, Amendment 03, and Amendment 04)*  
**Application Root:** `c:\Users\1\repos\Trench_Lab\project-dev`  
**Repository:** `0xbullinfo-hue/TRENCHES`  
**Current Phase Status:** Phase 3 Complete & Audited Under Product-Wide Feature Preservation Directive — Decision Lock ([DECISIONS.md](DECISIONS.md) `D1–D8`), Preservation Matrix ([docs/FEATURE_PRESERVATION_MATRIX.md](docs/FEATURE_PRESERVATION_MATRIX.md))

> **Specification Provenance & Source-Integrity Notice:**  
> `project-dev/docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md` is a **1,374-line reconstructed working specification** supplied in-session from project decisions and requirements. Per its internal notice, it is **not a verbatim or independently verified recovery** of the original ChatGPT prompt/document. Original wording and omitted sub-details were not independently verified against an external source file; its contents are preserved as supplied, and any product/technical decisions beyond explicit wording follow the owner-locked decisions in [DECISIONS.md](DECISIONS.md) (D1–D7).

---

## 1. Branch, SHA, and Working-Tree Baseline

- **Feature branch:** `feat/alpha-research-ux`
- **Local base branch & full SHA:** `fix/hobby-deployment-cron-stakepoint` @ `70fdcb3831367b201b46c8bebcdffa4b70ca54dd` (`70fdcb3`)
- **Remote base branch SHA (`origin/fix/hobby-deployment-cron-stakepoint`):** `07134177103db3faf980db3b7102098f7d45933f` (`0713417`) — checked via `git ls-remote origin`.
- **`origin/main` SHA:** `30b76df6a84349f9cf7fcf6bc5347189af6ca903` (local `main` at `a8088a7`); PR #4 `refs/pull/4/head` at `5ac0c69fc270cfa35eea28edfd8206cb38cc038f`.
- **Preserved Amendment 04 commits on `feat/alpha-research-ux` (above `0713417`):**
  1. `fe4a3e0` — Phase 1: Auth & Navigation Foundation
  2. `857bc00` — Phase 2: Overview Simplification & Account Drawer
  3. `e10b1f1` — Phase 3: Stake Single CTA, Tx Safety & Raids Guest Flow
  4. `0d39118` — Phase 4: E2E & Full Regression Validation
  5. `70fdcb3` — Post-review tab sync, Account Drawer SPA reload fix & unverified Admin gate fix
- **Preserved pre-existing uncommitted artifacts (0 changes to `src/` or existing tests before Phase 0):**
  - Modified tracked runtime files: `project-dev/data/campaign_submissions.json`, `project-dev/data/campaigns.json`
  - Untracked runtime/test outputs: `project-dev/data/campaign_submissions.json` runtime dir (`data/campaign_side_effects/`, `data/submission_reservations/`, `data/submissions_by_challenge/`, `data/*.lock.gen`), `project-dev/test-results/`, `project-dev/tests/browser/screenshots/`
- **New Phase 0 documentation artifact:** `project-dev/docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md`

---

## 2. Baseline Verification Results (Recorded at `70fdcb3` Prior to Phase 1)

| Script | Command / Scope | Observed Result | Notes |
|---|---|---|---|
| `npm run lint` | `eslint src` | PASS (0 errors, 0 warnings) | Verified post-`70fdcb3` |
| `npm run typecheck` | `tsc --noEmit` | PASS (0 errors) | Verified post-`70fdcb3` |
| `npm test` | `node --import tsx --test tests/unit/*.test.mjs tests/auth.test.mjs tests/ratelimit.test.mjs tests/telegram.test.mjs tests/tiers_and_verification.test.mjs tests/wallet.test.mjs` | PASS (400 passed, 0 failed, 0 skipped) | Verified post-`70fdcb3` |
| `npm run test:integration` | `--test-concurrency=1 tests/integration/*.test.mjs` | PASS (131 passed, 0 failed, 0 skipped) | Real Redis & security suites |
| `npm run test:e2e` | `tests/acceptance_criteria.test.mjs tests/stakepoint.test.mjs` vs `127.0.0.1:3000` | PASS (20 passed, 0 failed, 0 skipped) | Dev server `http://localhost:3000` |
| `npm run test:browser` | `playwright test` (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000`) | PASS (23 passed, 0 failed, 0 skipped) | **Note:** `playwright.config.ts` defaults `baseURL` to `http://127.0.0.1:3008` when `PLAYWRIGHT_BASE_URL` is unset |
| `npm run build` | `next build --webpack` | PASS (exit 0) | Clean static + dynamic App Router build |
| Accessibility (`@axe-core/playwright`) | Part 11.4 requirement | MISSING | `@axe-core/playwright` not installed in `package.json` devDependencies yet |

**Baseline screenshots captured:**
- `phase0-baseline-desktop.png` (1440×900 `/dashboard` Guest)
- `phase0-baseline-mobile.png` (375×812 `/dashboard` Guest)
- `phase0-baseline-landing.png` (1440×900 `/`)
- User-uploaded preview screenshot inspected: `media_1795363544656_3ec30f2e.png`

---

## 3. Sidebar Responsiveness & Navigation Root-Cause Audit

Inspected across `DashboardSidebar.tsx`, `DashboardNavigationContext.tsx`, `IncubatorHub.tsx`, `TerminalHeader.tsx`, `AccountDrawer.tsx`, and live Chromium Playwright probes against `http://127.0.0.1:3000/dashboard` (Desktop Expanded, Desktop Collapsed, Admin Preset, Back/Forward, Reload, Mobile `375×812`).

### Observed Root Causes

1. **Wrong Workspace Taxonomy & Split Top-Level Items (`DashboardSidebar.tsx:38-53`, `DashboardNavigationContext.tsx:27-55`, `IncubatorHub.tsx:63-94`):**
   - Sidebar defines 6 default entries (`Overview`, `Alpha Calls`, `Max Alpha`, `Raid`, `Stake`, `Submit Alpha`) plus `Admin` instead of Part 4.1's 6 canonical items (`Overview`, `Alpha Feed`, `Submit Alpha`, `Raids`, `Stake`, `Review Queue` [Admin only]).
   - `Max Alpha` is a standalone sidebar tab instead of an inner tab inside `Alpha Feed`, and `Review Queue` does not exist yet (standalone `Admin` sits in its place with call count instead of `SUBMITTED`-only badge).
   - Canonical URLs emit legacy `?tab=ALPHA`, `?tab=MAX_ALPHA`, `?tab=SOCIAL`, `?tab=ADMIN` instead of `?tab=ALPHA_FEED&feed=ALPHA`, `?tab=ALPHA_FEED&feed=MAX_ALPHA`, `?tab=RAIDS`, `?tab=REVIEW_QUEUE`.

2. **Unauthorized Menu Items Shown With Lock Icons Instead of Hidden (`DashboardSidebar.tsx:79-102, 183-189`, `IncubatorHub.tsx:821-843`, user screenshot `media_1795363544656_3ec30f2e.png`):**
   - Guest/Free/Member users see `Alpha Calls 🔒`, `Max Alpha PRO 🔒`, and `Submit Alpha 🔒` in the sidebar. Clicking them renders `MembershipRestrictionScreen`, creating confusing dead-ends instead of hiding unauthorized entries per Part 1 Rule 4 & Part 4.1.
   - Connected-but-unverified users clicking `Stake` or entitled gated sidebar items are immediately bounced back to `?tab=OVERVIEW` (`IncubatorHub.tsx:249-280`), making clicks appear ignored when verification UI on Overview isn't noticed.

3. **Hydration Flash & Two Competing Navigation Sources (`DashboardNavigationContext.tsx:75-106`, `IncubatorHub.tsx:142-206`):**
   - `DashboardNavigationProvider` initializes `useState<DashboardWorkspace>('OVERVIEW')` and syncs URL inside a deferred `useEffect(() => { queueMicrotask(syncFromUrl); ... })`. Live Playwright check on reload at `/dashboard?tab=ALPHA` measured `afterReloadActive: "tab-overview"` before asynchronously flipping to `"tab-alpha"` (~300–500 ms later).
   - `IncubatorHub.tsx` also maintains duplicate `fallbackTab` and `readTabFromUrl` logic alongside `DashboardNavigationContext`. Back/forward works via `popstate`, but `ALPHA` vs `MAX_ALPHA` feed state is not unified under `ALPHA_FEED&feed=...`.

4. **Fixed `NEXTJS-PORTAL` Overlay Intercepts Desktop `Collapse` Button (`DashboardSidebar.tsx:327-340`, `phase0-baseline-desktop.png`, live `elementFromPoint` check):**
   - Live browser hit-testing on `[data-testid="sidebar-collapse-toggle"]` (`x=12, y=849, w=223, h=40`) returned `{ intercepted: true, hitTag: "NEXTJS-PORTAL" }` — the fixed Next.js DevTools `(N)` badge at bottom-left covers the left chevron area of `Collapse` (also visibly overlapping `< Collapse` in `media_1795363544656_3ec30f2e.png`). Giving footer/collapse controls bottom clearance in dev or repositioning avoids pointer interception on collapsed/expanded desktop views.

5. **Sticky Collapsed Sidebar Scroll Drift (`DashboardSidebar.tsx:285`, `DashboardNavigationContext.tsx:118`):**
   - Calling `window.scrollTo({ top: 0, behavior: 'smooth' })` inside `selectWorkspace` while `<aside>` sits sticky (`md:sticky md:top-20 md:h-[calc(100vh-5rem)]`) caused `tab-alpha` bounding rect `y: -174` during rapid collapsed-sidebar Playwright navigation.

6. **Mobile Drawer Lacks Dialog Semantics & Focus Trap (`DashboardSidebar.tsx:274-303`, live `375×812` probe):**
   - Opening the mobile sidebar drawer (`#dashboard-sidebar`) sets `body.style.overflow = 'hidden'`, closes cleanly on item click and `Escape`, and returns focus to `mobile-nav-trigger` *when the trigger had focus*. However:
     - `<aside id="dashboard-sidebar">` has `drawerRole: null` (missing `role="dialog"` / `aria-modal="true"` on mobile).
     - `focusInsideDrawerAfterTabs` was `false` (12 `Tab` presses escaped the mobile drawer into background page elements; no focus trap or initial focus into the drawer on open).

---

## 4. Design System & Screenshot Conflict Analysis (`Part 3` & `Part 7` vs Current Code)

Inspected `src/app/globals.css`, `tailwind.config.ts`, `src/lib/theme/roles.ts`, `src/components/ui/Button.tsx`, `src/components/HeroTerminal.tsx`, `src/app/(public)/page.tsx`, `phase0-baseline-landing.png`, `phase0-baseline-desktop.png`, and `media_1795363544656_3ec30f2e.png`.

| Area | Current Implementation | Definitive Master Patch v1.0 (`Part 3` & `Part 7`) |
|---|---|---|
| **Palette surfaces** | Charcoal `#0A0E13`, `#11161D`, `#161C24`, `#1C232D` (`globals.css`, `tailwind.config.ts`) | Ink Navy `950..500`: `#060D17`, `#0A1628`, `#0D1B30`, `#101F38`, `#142640`, `#1A2E4D`, `#243B5C`, `#3A5170` |
| **Brand / Accent** | Bright emerald `#34D399` / `#6EE7B7` + category purple (`#A78BFA`) + raid orange (`#FB923C`) | Restrained Mint `50..900` (`#4BE5A8` / `#2BD696` / `#1DB47C` / `#169165`); single dominant mint per view |
| **Text tokens** | `#F8FAFC`, `#9AA3B2`, `#64748B` | Primary `#E0F5EC`, accent `#4BE5A8`, secondary `#8DB8A8`, tertiary `#6A9686`, disabled `#3F5A50`, inverse `#0A1628` |
| **Header CTAs** | `TerminalHeader`: solid bright-green `COMMUNITY` + solid bright-green `CONNECT` side by side | Compact header; ghost/low-emphasis header `CONNECT` button; no competing bright-green CTAs |
| **Landing Hero** | `"A research platform for on-chain communities"`, bright-green glowing beaker cat, 2 solid emerald CTAs visible at fold (`JOIN COMMUNITY` + `JOIN THE SOFT LAUNCH`), plus 4 trust metric tiles | `"Curated alpha. Researched, not shilled."`, Ink Navy surface, mascot in locked palette without neon glow/gradients, max **1** hero mint CTA, exact 9-section order + policy trust strip (`100% desk reviewed`, `0 paid listings`, `100% traceable provenance`) + mandatory risk disclaimer |
| **Locked Sidebar Items** | Purple `PRO` pills + Lock icons (`#A78BFA`), orange Raid counters (`#FB923C`) | Hide unauthorized entries completely; neutral Ink sidebar with Mint accent only on active item / key action |

---

## 5. Part 10.4 Complete File Inventory & Migration Map

| Expected Path (`Part 10`) | Actual Path in Repo | State | Current Responsibility | Proposed Action (`Phase`) | Risk / Preservation Notes |
|---|---|---|---|---|---|
| `src/components/dashboard/DashboardSidebar.tsx` | `src/components/dashboard/DashboardSidebar.tsx` | `EXISTS` | 6+1 sidebar items, lock badges, collapse toggle, mobile slide-out drawer | Refactor to 6 canonical workspaces, role-based hiding, `SUBMITTED` Review Queue badge, dialog/focus-trap (`Phase 2`) | Preserve collapsed mode & mobile scroll lock; prevent footer overlap |
| `src/components/dashboard/DashboardNavigationContext.tsx` | `src/components/dashboard/DashboardNavigationContext.tsx` | `EXISTS` | `?tab=` workspace state + `SearchParamsTabSync` | Add `Workspace`, `AlphaFeedTab`, `normalizeLegacyWorkspace`, canonical `?tab=ALPHA_FEED&feed=...` + synchronous URL init (`Phase 2`) | Eliminate dual state in `IncubatorHub`; keep back/forward/refresh sync |
| `src/components/dashboard/DashboardOverview.tsx` | `src/components/dashboard/DashboardOverview.tsx` | `EXISTS` | Overview Blocks 0–4 via `overviewModel.ts` | Align membership strip copy/dynamic values, greeting cleanliness, Latest Alpha unentitled fallback copy, event-ID notice dismissal (`Phase 3`) | Preserve existing Block 0 verification error/dismissal flow |
| `src/components/dashboard/IncubatorHub.tsx` | `src/components/dashboard/IncubatorHub.tsx` | `EXISTS` | Orchestrates all tabs, Alpha feeds, Stake status, Raids, Admin mount | Split Alpha Feed (`ALPHA` / `MAX_ALPHA` inner tabs), mount `SubmitAlphaWorkspace` & `ReviewQueueWorkspace`, remove `fallbackTab` (`Phases 2–8`) | Preserve Stake fetch, call filters isolation, and modal/drawer state |
| `src/components/dashboard/AlphaCallCard.tsx` | `src/components/dashboard/AlphaCallCard.tsx` | `EXISTS` | Multi-chain Alpha call card with Copy CA, Watchlist, outcome badges | Align to concise research card recipe + Ink/Mint styling + `TrenchLabs Research` default attribution (`Phase 5`) | Respect `SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED`; no fake metrics |
| `src/components/dashboard/AlphaInspectorModal.tsx` | `src/components/dashboard/AlphaInspectorModal.tsx` | `EXISTS` | Modal call inspector with CA, TP/SL, market data, admin quick edits | Refactor / supersede user-facing inspect flow with responsive `AlphaResearchDrawer` (`Thesis`, `Token`, `Meta`, lazy chart) (`Phase 5`) | Keep admin editor edit hooks & per-token `marketDataSource` intact |
| `src/components/dashboard/WorkspaceFilterBar.tsx` | `src/components/dashboard/WorkspaceFilterBar.tsx` | `EXISTS` | Search, chain pills, status filters, sort, grid/table mode | Refactor into compact `Search \| Chain \| Sort \| Filters` toolbar (`Newest`, `Ticker A–Z`, `Status`, `Market cap`) per `AlphaFeedTab` (`Phase 5`) | Keep Alpha & Max Alpha filters strictly isolated |
| Actual dashboard header | `src/components/TerminalHeader.tsx` | `RENAMED` | Sticky bar with Search, Dashboard, Community, Ghost/Outline Wallet, Avatar trigger | Style `CONNECT` as restrained ghost action + Ink Navy × Mint tokens (`Phases 1–3`) | Preserve `account-drawer-trigger`, `header-wallet-control`, CommandPalette trigger |
| Actual public header | `src/components/PublicHeader.tsx` | `EXISTS` | Landing + Ledger sticky nav, section spy, mobile menu | Align to Ink/Mint compact 64px nav without competing emerald CTA (`Phases 1, 7`) | Preserve `/ledger` & responsive navigation |
| `src/components/stake/StakeClientView.tsx` | `src/components/stake/StakeClientView.tsx` | `EXISTS` | Verified Stake form wrapper, current stake & timeline | Refine Ink/Mint surface hierarchy & remove duplicate/decorative staking panels (`Phase 4`) | Preserve `StakeRouteGuard`, lock/unlock/cooldown & entitlement refresh |
| `src/components/stake/DashboardStakingCard.tsx` | `src/components/stake/DashboardStakingCard.tsx` | `EXISTS` | StakePoint pool summary & tier comparison card | Remove duplicate/decorative APY/TVL clutter in Stake per Part 5.4 while preserving verified StakePoint integration (`Phase 4`) | Verify `stakepoint.test.mjs` compatibility carefully |
| `src/components/campaigns/CampaignSection.tsx` | `src/components/campaigns/CampaignSection.tsx` | `EXISTS` | Raid campaign feed, initiation card, filter & proof submission | Align filters to `ALL \| AVAILABLE \| COMPLETED`, add `PENDING REVIEW` vs `APPROVED`, Ink/Mint polish (`Phase 10`) | Preserve challenge, proof, anti-replay, reward & guest `returnTo` flows |
| `src/components/admin/AdminWorkspace.tsx` | `src/components/admin/AdminWorkspace.tsx` | `EXISTS` | Admin Call Editor, Content lifecycle (`PUBLISHED/DRAFT/ARCHIVED`), `AdminCampaignManager` | Embed existing Call Editor & Campaigns inside `ReviewQueueWorkspace` (`CONTENT`, `CAMPAIGNS`) + add prefill from `SHORTLISTED` submission (`Phases 8–9`) | Never publish outside Call Editor; preserve `getAdminHeaders` |
| `src/contexts/AuthContext.tsx` | `src/context/AuthContext.tsx` | `RENAMED` | Server session bootstrap, `requestUnlockSignature`, alphas/favorites | Consolidate with `AuthSession` fields (`telegramConnected`, `onboardingComplete`, `tierExpiresAt`) (`Phase 2`) | Directory is `src/context/` (singular), keep exports & consumers unbroken |
| `src/contexts/GenesisContext.tsx` | `src/context/GenesisContext.tsx` | `RENAMED` | Combined `WalletContext` + `AuthContext` facade (`useGenesisBalance`) | Surface canonical `AuthSession` fields across workspaces (`Phase 2`) | Preserve `useGenesisBalance()` hook API for existing tests |
| `src/contexts/WalletContext.tsx` | `src/context/WalletContext.tsx` | `RENAMED` | Solana wallet adapters, demo presets, EVM binding | Ensure clean disconnect/switch cache invalidation alongside `AuthContext` (`Phase 2`) | Never promote `isAdmin`/`PRO` without server `cryptoVerified` |
| `src/lib/types.ts` | `src/lib/types.ts` | `EXISTS` | Core `AlphaItem`, `Campaign`, `Chain`, `CampaignSubmission` types | Add canonical `AuthSession` alongside `AlphaSubmission` / event types (`Phase 2, 6`) | Preserve all existing `AlphaItem` & `Campaign` fields |
| `src/server/db.ts` | `src/server/db.ts` | `EXISTS` | Main KV + file DB (`stakes`, `telegram_members`, `ledger_entries`, locking/fencing) | Safely extend schema/migrations & locking helpers for `alpha_submissions` + idempotency records (`Phase 6`) | Preserve `ALLOW_FILE_PERSISTENCE` & Upstash KV locking semantics |
| `src/server/alphas-data.ts` | `src/server/alphas-data.ts` | `EXISTS` | Alpha calls registry (`withRegistryLock`, lifecycle, destinations) | Extend with `sourceSubmissionId` + append-only lifecycle events + atomic publish uniqueness guard (`Phases 5, 6, 9`) | Preserve `PUBLISHED`/`DRAFT`/`ARCHIVED` & multi-destination logic |
| `src/app/api/alphas/route.ts` | `src/app/api/alphas/route.ts` | `EXISTS` | Alpha GET/POST/PATCH/DELETE, Telegram fan-out, market hydration | Extend `POST` (and publish path) to persist `sourceSubmissionId` & atomically transition submission -> `PUBLISHED` (`Phase 9`) | Guard against partial publish failure & duplicate publication |
| `src/app/globals.css` | `src/app/globals.css` | `EXISTS` | Current root palette vars, dark scrollbars, wallet-adapter CSS | Add Ink Navy × Mint Green CSS vars alongside existing vars (`Phase 1`), restyle wallet-adapter modal in Phase 1/11 | Do not drop legacy vars until Phase 11 audit |
| `tailwind.config.ts` | `tailwind.config.ts` | `EXISTS` | Current `canvas`/`surface`/`brand`/`alpha`/`raid` Tailwind tokens | Extend `colors` with `ink-*` (`950..500`), `mint-*` (`50..900`), semantic Ink text/status aliases (`Phase 1`) | Keep existing classes compiling until all screens migrate |
| `src/lib/chains.ts` | — | `MISSING` | Chain validation currently split (`src/lib/ledger/format.ts` & `src/lib/config.ts`) | Create `SUPPORTED_CHAINS` + canonical validator delegating to `validateContractAddress` (`Phase 6`) | Prevent divergent chain/address rules |
| `src/lib/verification-gate.ts` | `src/lib/auth/verificationRouting.ts` (+ `returnNavigation.ts`) | `RENAMED` | Approved wallet-scoped `returnTo` storage, dismissal clearing, redirect helper | Add/alias canonical `src/lib/verification-gate.ts` supporting Part 4.2/4.6 canonical workspaces (`Phase 2`) | Preserve strict destination allowlist & 1-use consumption |
| `src/lib/alpha-submissions.ts` | — | `MISSING` | Submission domain validation & types do not exist yet | Create types, ticker/URL/note validators, canonical key helper (`Phase 6`) | Reject `javascript:`, `data:`, non-HTTPS websites, unsafe redirects |
| Server submission service | — | `MISSING` | User Alpha submission service does not exist yet | Create `src/server/alpha-submissions.ts` using `db.ts` locking/KV primitives (`Phase 6`) | Enforce 30d cooldown, atomic dedup, 24h idempotency, reconciliation |
| Submission API routes | — | `MISSING` | No `/api/alpha-submissions` endpoints exist yet | Create `/api/alpha-submissions` (`GET`/`POST`), `/[id]/respond`, `/lookup`, `/api/admin/alpha-submissions` (`GET`), `/[id]` (`PATCH`) (`Phase 6`) | Rate limits (`429 + Retry-After`), signed admin auth, 8KB payload cap |
| `src/components/account/AccountDrawer.tsx` | `src/components/account/AccountDrawer.tsx` | `EXISTS` | 5-tab Account Drawer + `AccountDrawerContext.tsx` | Align focus trap/ARIA/Ink-Mint styling & contextual pending notice routing (`Phase 3`) | Keep `CONTENT`, `HISTORY`, `NOTIFICATIONS`, `WALLET`, `GETTING STARTED` intact |
| `src/components/dashboard/AlphaResearchDrawer.tsx` | — | `MISSING` (currently `AlphaInspectorModal.tsx`) | No dedicated right/mobile research drawer exists yet | Create responsive `AlphaResearchDrawer` (`Thesis`, `Token`, `Meta`, lazy chart) (`Phase 5`) | Admin editor can retain `AlphaInspectorModal` or share safely |
| `src/components/dashboard/SubmitAlphaWorkspace.tsx` | — | `MISSING` (placeholder in `IncubatorHub.tsx:1286`) | Only 3-line static placeholder text for PRO users | Build full PRO form (`SUBMIT FOR REVIEW`) + read-only contract lookup preview (`Phase 7`) | Graceful lookup fallback; never expose private/other-user data |
| `src/components/dashboard/SubmissionStatus.tsx` | — | `MISSING` | Private submission tracker does not exist yet | Build own-submission list, timeline, and `MORE_INFO_REQUIRED` reply control (`Phase 7`) | Strict user-scoped view only |
| `src/components/admin/ReviewQueueWorkspace.tsx` | — | `MISSING` (currently `AdminWorkspace.tsx`) | Only Content/Editor/Campaigns tabs exist | Create Admin Review Queue (`SUBMISSIONS`, `CONTENT`, `CAMPAIGNS`), filters/counts, detail view, Prepare Publication hand-off (`Phases 8–9`) | Never publish directly from queue without Call Editor |
| `scripts/seed-submissions.ts` | — | `MISSING` | No submission fixture script exists | Add deterministic local/test-only fixture script (`Phase 6`) | Never auto-run in production |

---

## 6. High-Level Part 14 Gap Summary

- **Design System (Part 3 & Part 7):** Current styling uses `#0A0E13` + `#34D399` emerald + neon glow hero mascot + 7 landing sections + wrong hero headline + dual emerald CTAs. Target requires Ink Navy × Mint Green tokens, restrained Mint contrast, 9-section public landing page with `"Curated alpha. Researched, not shilled."`, and risk disclaimer on all public surfaces.
- **Navigation & Access Matrix (Part 4):** Currently has `Max Alpha` & `Admin` as top-level sidebar items, shows locked items (`Lock` icons) to unauthorized users, leaks non-canonical `?tab=ALPHA`/`MAX_ALPHA`/`SOCIAL`/`ADMIN` URLs, suffers hydration flash to Overview on direct reload, lacks mobile focus trap/dialog role, and has bottom-left `NEXTJS-PORTAL` covering `Collapse` in dev mode.
- **Alpha Feed & Drawer (Part 5.2):** Currently uses `AlphaInspectorModal` modal instead of responsive `AlphaResearchDrawer` (`Thesis`/`Token`/`Meta` + lazy chart), `WorkspaceFilterBar` shows segmented preset pills instead of `Search | Chain | Sort | Filters` with `Newest | Ticker A–Z | Status | Market cap`, and lacks append-only lifecycle events + `sourceSubmissionId` attribution flag.
- **Submit Alpha & Review Queue Backend/UI (Parts 5.3, 5.6, 9):** Currently a static stub (`IncubatorHub.tsx:1286-1297`) with no `src/lib/chains.ts`, `alpha_submissions` persistence, UUIDv4 idempotency, rate limits, 30d cooldown, private-note separation, admin Review Queue tabs, Prepare Publication hand-off, or atomic `sourceSubmissionId` reconciliation.
- **Raids & Stake Refinement (Parts 5.4, 5.5, 10):** Raids lacks `ALL | AVAILABLE | COMPLETED` filter grouping with `PENDING REVIEW` vs `APPROVED` badges; Stake still mounts decorative `DashboardStakingCard` metrics alongside `StakeClientView` and has redundant header/overview copy conflicts with Part 5.4.
- **Accessibility & QA (Part 11):** `@axe-core/playwright` must be installed and wired into browser tests; `playwright.config.ts` default port `3008` mismatch with dev port `3000` must be cleanly resolved or documented.


---

## Phase 6 Pre-Flight & Backend Verification Baseline
- **Backend Scope:** `src/lib/chains.ts`, `src/lib/alpha-submissions.ts`, `src/server/alpha-submissions.ts`, `src/server/db.ts`, `src/server/ratelimit.ts`, `src/app/api/alpha-submissions/**`, `src/app/api/admin/alpha-submissions/**`, and `POST /api/alphas` (`sourceSubmissionId` 1-to-1 provenance).
- **Verified Checks:** `npm run lint` (0 errors/warnings), `npm run typecheck` (0 errors), `npm test` (443/443), `npm run test:integration` (134/134).
- **Remaining UI Scope:** Phase 7 (`SubmitAlphaWorkspace`) and Phase 8 (`ReviewQueueWorkspace`) remain scheduled and not yet started.

---

## Phase 9 Telegram Notification Deployment Qualification
- **Multi-Instance Coordination:** Upstash Redis (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) is required for shared multi-instance notification coordination (`claimNewCallNotification` via `kvLock`).
- **In-Memory Fallback:** The process-local `notifiedNewCallIds` set is only a single-instance fallback and does **not** provide a multi-instance guarantee.
- **Observability & Delivery Semantics:** Notification failures are logged and recoverable, and external Telegram Bot API delivery is not represented as exactly-once across external network retries.

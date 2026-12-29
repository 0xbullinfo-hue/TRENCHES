# TRENCHLABS — Implementation Decisions Log

**Working Specification:** [docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md](docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md) *(Reconstructed working copy — Parts 0–14, 1,374 lines)*  
**Status:** Authoritative working specification for `feat/alpha-research-ux` — supersedes Master Spec V2.0, Amendment 03, and Amendment 04  
**Base Branch / Commit:** Local `fix/hobby-deployment-cron-stakepoint` @ `70fdcb3831367b201b46c8bebcdffa4b70ca54dd`  
**Implementation Branch:** `feat/alpha-research-ux`  
**Preserved Checkpoints:** Amendment 04 commits (`fe4a3e0..70fdcb3`) + Phase 1 Design Foundation (`5f16f83a7f02a3d9d6dd36cc1d0207716aac3732`)

---

## 1. Document Provenance, Authority & Source-Integrity Limitation

- **Reconstructed Working Specification:** `project-dev/docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md` (1,374 lines, Parts 0–14 + Final Directive) is the working specification supplied by the owner for `feat/alpha-research-ux`.
- **Source-Integrity Limitation:** This Markdown document originated from a reconstructed working copy prepared from session context and explicitly discloses that it is **not a verbatim or unabridged recovery** of the original ChatGPT prompt/specification. Original phrasing and omitted sub-details were **not independently verified** against an external original source file.
- **Operating Rule:** Preserve `docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md` intact. Follow its explicit requirements together with the owner-locked decisions (**D1–D7**) and core platform specifications (**S1–S4**) below; never silently invent unapproved product behavior if an additional ambiguity surfaces.
- **Branch & Safety Preservation:** Preserve Amendment 04 commits (`fe4a3e0`, `857bc00`, `e10b1f1`, `0d39118`, `70fdcb3`), Phase 1 commit (`5f16f83a7f02a3d9d6dd36cc1d0207716aac3732`), and all pre-existing runtime/test artifacts (`data/*`, `test-results/`, `tests/browser/screenshots/`). Do not merge to `main` or deploy to production.

---

## 2. Locked Product & Technical Decisions (Confirmed Before Phase 2)

### D1 — Admin Entitlement Separation
- **Rule:** Keep Admin authorization strictly separate from membership entitlement (`free` / `member` / `pro` / `unknown`).
- **Review Queue (`REVIEW_QUEUE`) & Admin Endpoints:** Access to Review Queue and Admin routes (`/api/admin/*`, `GET /api/alphas?scope=admin`, alpha/campaign mutations) is governed exclusively by server-side Admin authorization (`isAdminWallet` + signed session/admin headers).
- **Alpha Feed (`ALPHA` / `MAX_ALPHA`) & Submit Alpha:** Access MUST follow the wallet's actual server-authorized membership entitlement (`member` for Alpha Calls, `pro` for Max Alpha and Submit Alpha). **Do not silently manufacture a `PRO` entitlement by overriding an Admin wallet's membership tier.**
- **Admin UI Presentation (Overview & Account Drawer):** Admin continues to see the Admin Overview membership strip (`ADMIN ACCESS · FULL RESEARCH DESK ACCESS`) when verified as Admin, without synthesizing a fake paid holding/staking tier in entitlement payloads.

### D2 — Wallet-Scoped `returnTo` Verification Routing
- **Storage & Exact Key:** Store pending post-verification destinations in `sessionStorage` under the exact key:
  `returnTo:${walletAddress.toLowerCase()}`
- **Lifecycle & Security:**
  - Save only allowlisted, eligible destinations (`STAKE`, `RAIDS` [+ optional `raidId`], `ALPHA_FEED` [+ `feed`], `SUBMIT_ALPHA`). Never store external links (`EXTERNAL_POST`).
  - Consume and delete the entry **once** after server-confirmed verification (`cryptoVerified: true`) and server-rechecked entitlement.
  - Clear any pending `returnTo` record on wallet disconnect or wallet switch so it can never transfer across wallets.
  - **Never automatically execute** the gated action (stake transaction, raid proof submission, reward claim, etc.) after redirecting back to the destination; the user must re-trigger the action explicitly.

### D3 — Token Identity & Dynamic Configuration (Confirmed Before Phase 3)
- **Authoritative Strip Symbol (`GENESIS`):** [src/lib/config.ts](src/lib/config.ts) defines `TOKEN_SYMBOL = 'GENESIS'` and `TOKEN_DECIMALS = 6`, which `/api/stake/status` ([src/server/db.ts](src/server/db.ts)) returns as the canonical stake symbol and [src/server/entitlements.ts](src/server/entitlements.ts) uses to compute `proEligibility.stakedTokens`. Therefore **`GENESIS`** is the authoritative membership-strip token symbol. Keep existing server and DB token identity unchanged.
- **Session Exposure & Formatting:** Expose `tokenSymbol` (`TOKEN_SYMBOL` = `'GENESIS'`) and actual decimal-normalized `stakedTokens` (`entitlement.proEligibility.stakedTokens` / `TOKEN_DECIMALS = 6`) through `/api/auth/session` and canonical `AuthSession` (`stakedAmount?: number | null`, `tokenSymbol?: string | null`). Use `tierExpiresAt` (`entitlement.proEligibility.latestUnlockAt`), confirmed as canonical Pro access expiry in [src/server/db.ts](src/server/db.ts) and [src/components/stake/CurrentStakeCard.tsx](src/components/stake/CurrentStakeCard.tsx).
- **Honest Display Rule:** Use dynamic token configuration (`TOKEN_SYMBOL`, `tokenConfig.ticker`) and neutral pre-contract wording until the deployed token contract and ticker are configured. Never hardcode legacy tickers (`$H42`, `$GENESIS`, `TRN`), never publish unverified contract addresses, and never fabricate placeholder staked amounts or expiry dates. When real `stakedAmount` or `tierExpiresAt` is unavailable, render an honest abbreviated PRO membership strip label (`PRO ACTIVE · FULL ALPHA ACCESS`, or omit only the missing fragment).

### D8 — Published Alpha Availability Signal (`hasPublishedAlpha`) (Confirmed Before Phase 3)
- **Rule:** Add boolean `hasPublishedAlpha: boolean` derived server-side solely from whether at least one published non-`WATCHLIST` Alpha record exists (`publishStatus === 'PUBLISHED'`).
- **Response Exposure & Unauthenticated HTTP Semantics:** Include `hasPublishedAlpha` in both unauthenticated `GET /api/auth/session` (`401`) and verified `GET /api/auth/session` (`200`) payloads without altering HTTP `401` semantics.
- **Metadata Protection:** Never expose tickers, contract addresses, chains, theses, counts, or Max Alpha existence through this boolean. On client session refresh, safely read `hasPublishedAlpha` from session JSON without promoting a `401` response to an authenticated/verified state. Overview renders `New research has been published.` for unentitled users (`guest`, `free`, or unverified) only when `hasPublishedAlpha === true`, and collapses Block 2 completely when `hasPublishedAlpha === false`.

### D9 — Stake Workspace Deduplication (Approved Before Phase 4)
- **Rule:** Remove the redundant [src/components/stake/DashboardStakingCard.tsx](src/components/stake/DashboardStakingCard.tsx) presentation and duplicate `TrustStrip` sidebar panel from the `STAKE` workspace inside [src/components/dashboard/IncubatorHub.tsx](src/components/dashboard/IncubatorHub.tsx) so `/dashboard?tab=STAKE` and `/dashboard/stake` present one coherent Ink Navy × Mint Green staking interface built around [src/components/stake/StakeClientView.tsx](src/components/stake/StakeClientView.tsx).
- **Removed Duplicate/Decorative UI:** Eliminate duplicate `PRO`/`FREE` status panels, duplicate staking CTAs, decorative StakePoint APR/TVL cards, and redundant banners/verification triggers in the Stake workspace.
- **Preserved Functionality & Endpoints:** Keep [src/components/stake/DashboardStakingCard.tsx](src/components/stake/DashboardStakingCard.tsx) intact for unrelated consumers/regression suites without deleting it; keep `src/server/db.ts`, `src/server/entitlements.ts`, `/api/stake/status`, `/api/stake/confirm`, `/api/stakepoint/pools`, and `src/lib/verification-gate.ts` unaltered; preserve genuine StakePoint pool resolution (`/api/stakepoint/pools`) through a single restrained pool link/status line inside `StakeClientView` / `StakeForm`.

### D4 — Submission Chain Enum & Boundary Mapping
- **Canonical Submission Values:** The submission domain and API accept strictly:
  `SOLANA | ETHEREUM | BASE | BSC`
- **Boundary Mapping:** Map legacy internal `AlphaItem.chain` identifiers (`SOL`, `ETH`, `BSC`, `BASE`) only at integration boundaries (e.g., Admin Call Editor prefill and market-data adapter lookups) without loosening submission-API chain validation.

### D5 — Public Landing Page Structure & `/ledger`
- **Rule:** Preserve **exact 9 sections** on `/` in the order defined in Part 7.1 of the working specification (`Sticky nav`, `Hero`, `What TRENCHLABS is`, `How it works`, `Alpha teaser`, `Trust strip`, `FAQ / risk disclosure`, `Final CTA`, `Footer`). Do not introduce a separate tenth membership or performance section.
- **Preservation:** Preserve `/ledger` as a separate route and maintain access to existing membership tier information via the approved sections/links.

### D6 — Category Badge Styling vs Semantic Status Colors
- **Rule:** Use **neutral Ink styling** (`ink-850`/`ink-800` surfaces, `ink-600` subtle border, `tl-text-secondary`/`primary` labels) for category badges (`Alpha`, `Raid`, chain/category pills).
- **Constraint:** Apply Mint/Warning/Error/Info semantic colors strictly to genuine status/action states (live/active/success, warning/pending, error/rejected, info). Differentiate categories via labels and icons rather than legacy purple (`#A78BFA`), legacy orange (`#FB923C`), or decorative success-green styling.

### D7 — Playwright Base URL & Port Discipline
- **Isolated Default:** Keep `http://127.0.0.1:3008` as the default `baseURL` fallback in `playwright.config.ts` for isolated CI/test-runner servers.
- **Explicit Override:** Support explicit `PLAYWRIGHT_BASE_URL` overrides (including `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000` for manually running dev servers).

---

## 3. Core Architecture Constraints Carried Across Phases 2–11

### S1 — Design System Tokens (`Part 3` & Phase 1 `5f16f83`)
- Extend and adopt **Ink Navy (`#060D17`..`#3A5170`) × Mint Green (`#E8FFF7`..`#094B34`)** via `globals.css`, `tailwind.config.ts`, and `src/lib/theme/inkTokens.ts`. Remove obsolete legacy tokens (`--brand-primary`, `#0A0E13`, unapproved purple/orange accents) only in **Phase 11** after zero remaining references are verified.

### S2 — Six-Item Canonical Navigation (`Part 4`)
- Replace legacy 7-entry navigation with the 6 canonical destinations:
  1. `OVERVIEW` -> `/dashboard`
  2. `ALPHA_FEED` -> `/dashboard?tab=ALPHA_FEED&feed=ALPHA` (with inner `MAX_ALPHA` tab -> `/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA`)
  3. `SUBMIT_ALPHA` -> `/dashboard?tab=SUBMIT_ALPHA`
  4. `RAIDS` -> `/dashboard?tab=RAIDS`
  5. `STAKE` -> `/dashboard?tab=STAKE`
  6. `REVIEW_QUEUE` -> `/dashboard?tab=REVIEW_QUEUE` (Authorized Admin only; badge counts `SUBMITTED` records only)
- Legacy tab normalization via shared helper: `ALPHA -> ALPHA_FEED (ALPHA)`, `MAX_ALPHA -> ALPHA_FEED (MAX_ALPHA)`, `SOCIAL -> RAIDS`, `ADMIN -> REVIEW_QUEUE`, unknown/`WATCHLIST` -> `OVERVIEW`.
- **Hide unauthorized entries completely** (no disabled/locked sidebar items); direct URL attempts render fail-closed restriction screens without fetching protected data.

### S3 — Submission Pipeline & Publication Provenance (`Parts 5.3, 5.6, 9`)
- Add `src/lib/chains.ts`, `src/lib/alpha-submissions.ts`, `src/server/alpha-submissions.ts`, `/api/alpha-submissions*`, and `/api/admin/alpha-submissions*` in Phase 6 using `db.ts` locking/fencing, UUIDv4 `Idempotency-Key`, rate limits (`429 + Retry-After`), atomic `CHAIN:lowercase(ca)` dedup, and 30-day rejection cooldown.
- Never publish directly from Review Queue; only Admin Call Editor (`POST /api/alphas`) publishes, recording `sourceSubmissionId` with 1-to-1 publication uniqueness and partial-failure reconciliation.

### S4 — Preservation Commitments (`Parts 0.5, 6`)
- Preserve Account Drawer 5-tab utilities (`CONTENT`, `HISTORY`, `NOTIFICATIONS`, `WALLET`, `GETTING STARTED`), StakePoint tx verification & cooldown rules, Raid challenge/signature/anti-replay/reward logic, Telegram linking & dispatch cron, `/ledger` admin & public records, and per-token market-data hydration.


---

## Phase 6 Decisions — Secure Alpha Submission Backend
- **Submission Persistence (`S5`):** Reuse `src/server/db.ts` (`withDbLock`, `loadDb`, `saveDb`) with `alpha_submissions`, `alpha_submission_idempotency`, `alpha_submission_dedup_index`, and `alpha_submission_reconcile_markers` rather than introducing a parallel store.
- **Chain & Contract Address Normalization (`S6`):** Canonical submission chains are `SOLANA`, `ETHEREUM`, `BASE`, and `BSC` (`src/lib/chains.ts`). Solana preserves case-sensitive Base58; EVM normalizes to lowercase hex. Deduplication keys use `CHAIN:normalizedCa`.
- **Idempotency & Replay Protection (`S7`):** `POST /api/alpha-submissions` requires a UUIDv4 `Idempotency-Key` header. Replays within 24 hours with identical payload SHA-256 hash return `200` with the stored submission; mismatched payloads return `409`.
- **30-Day Rejection Cooldown & Active/Published Dedup (`S8`):** Active (`SUBMITTED`, `UNDER_REVIEW`, `MORE_INFO_REQUIRED`, `SHORTLISTED`) and published submissions or existing calls in `calls_registry` block duplicate `CHAIN:normalizedCa` submissions (`409`). Rejected submissions enforce a 30-day cooldown (`409` with `retryAfter`).
- **1-to-1 Publication Provenance & Reconciliation (`S9`):** `POST /api/alphas` validates `sourceSubmissionId` (`SHORTLISTED` and unlinked, returning `404`/`409` otherwise), binds `publishedAlphaId` 1-to-1 to the submission, writes reconcile markers to prevent half-committed states, and exposes `sourceSubmissionId` on `AlphaRecord` / `AlphaItem`.
- **Contributor DTO Privacy (`S10`):** Contributor-facing responses (`toContributorSubmissionDto`) strip `internalNotes` and `reviewedBy` at the API boundary; only Admin endpoints expose them.

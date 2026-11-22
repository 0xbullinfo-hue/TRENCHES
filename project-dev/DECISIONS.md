# TRENCHLABS — Implementation Decisions Log

**Authoritative Specification:** [docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md](docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md) *(Parts 0–14 + Final Directive; reconstructed working copy supplied in-session)*  
**Status:** Authoritative — supersedes TRENCHLABS V2.0 Master Spec, Amendment 03, and Amendment 04  
**Base Branch / Commit:** Local `fix/hobby-deployment-cron-stakepoint` @ `70fdcb3831367b201b46c8bebcdffa4b70ca54dd`  
**Implementation Branch:** `feat/alpha-research-ux` (branched cleanly from `70fdcb3`)

---

## 1. Document Authority & Precedence

- **TRENCHLABS — DEFINITIVE MASTER PATCH v1.0** (`project-dev/docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md`) is the sole governing specification for all work on `feat/alpha-research-ux`.
- Existing Amendment 04 commits (`fe4a3e0`, `857bc00`, `e10b1f1`, `0d39118`, `70fdcb3`) on the base branch are preserved and upgraded/refactored in the prescribed **Phase 1 → Phase 11** order (Part 12), rather than rewritten from scratch or prematurely discarding working backend invariants.
- **Source-integrity note:** Per the header notice in `docs/TRENCHLABS_DEFINITIVE_MASTER_PATCH_v1.0.md`, this file is an owner-supplied working reconstruction rather than a verbatim external file recovery. Any technical ambiguity is logged in Section 3 below rather than silently invented.

---

## 2. Locked Decisions Adopted from Definitive Master Patch v1.0

### D1 — Design System Tokens (`Part 3`)
- Adopt **Ink Navy (`#060D17` .. `#3A5170`) × Mint Green (`#E8FFF7` .. `#094B34`)** in `src/app/globals.css` and `tailwind.config.ts` alongside legacy variables during Phases 1–10.
- Remove legacy tokens (`--brand-primary: #34D399`, `#0A0E13`, legacy glow/purple/orange decorative leftovers where unapproved) only in **Phase 11** after verifying zero remaining references.
- Strictly enforce Part 3.7 prohibited patterns (no mint text on mint fill except dark inverse `#0A1628` button text, no mint borders on mint fills, no neon glows/gradients/glass cards, max one hero mint accent).

### D2 — Six-Item Canonical Navigation & Access Matrix (`Part 4`)
- Replace `DASHBOARD_NAV_ITEMS` + `ADMIN_NAV_ITEM` with exactly six primary workspaces:
  1. `OVERVIEW` -> `/dashboard`
  2. `ALPHA_FEED` -> `/dashboard?tab=ALPHA_FEED&feed=ALPHA` (contains inner `ALPHA` and `MAX_ALPHA` tabs; `/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA`)
  3. `SUBMIT_ALPHA` -> `/dashboard?tab=SUBMIT_ALPHA` (Verified PRO / authorized entitlement only)
  4. `RAIDS` -> `/dashboard?tab=RAIDS`
  5. `STAKE` -> `/dashboard?tab=STAKE`
  6. `REVIEW_QUEUE` -> `/dashboard?tab=REVIEW_QUEUE` (Authorized Admin only; badge counts `SUBMITTED` submissions only)
- Implement single shared `normalizeLegacyWorkspace(tab, feed)` mapping:
  - `ALPHA` -> `{ workspace: 'ALPHA_FEED', feed: 'ALPHA' }`
  - `MAX_ALPHA` -> `{ workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' }`
  - `SOCIAL` -> `{ workspace: 'RAIDS' }`
  - `ADMIN` -> `{ workspace: 'REVIEW_QUEUE' }`
  - Unknown/legacy (`WATCHLIST`, invalid values) -> `{ workspace: 'OVERVIEW' }`
- **Hide unauthorized sidebar entries completely** (remove lock badges/disabled items); direct URL attempts remain checked UI+server-side without fetching protected records.

### D3 — Canonical `AuthSession`, `verification-gate.ts`, & Session Rules (`Parts 2.1–2.3, 4.6–4.8`)
- Extend `src/lib/types.ts` and `src/context/AuthContext.tsx` / `GenesisContext.tsx` with canonical `AuthSession` fields (`walletAddress`, `walletConnected`, `cryptoVerified`, `tier: 'guest' | 'member' | 'pro' | 'admin'`, `tierExpiresAt`, `telegramConnected`, `onboardingComplete`) while preserving existing context fields to avoid breaking callers.
- Add shared `src/lib/verification-gate.ts` wrapping normalized `sessionStorage` `returnTo:${walletAddress.toLowerCase()}` + workspace allowlist, Overview `router.replace`, single-use restoration on server-verified state, and zero auto-execution on return.
- Preserve wallet-scoped in-memory banner dismissal (`VerificationDismissalContext`), bootstrap cleanup of `trenches_verified*` / `trenches_verify_dismissed*`, and strict state reset on disconnect / wallet switch.

### D4 — Submission Pipeline & Publication Provenance (`Parts 5.3, 5.6, 9`)
- Add `SUPPORTED_CHAINS = ['SOLANA', 'ETHEREUM', 'BASE', 'BSC']` (`src/lib/chains.ts`) and map safely to existing internal chain helpers (`validateContractAddress` from `src/lib/ledger/format.ts` / `alphas-data.ts`).
- Persist `alpha_submissions` inside `src/server/db.ts` using existing KV/file locking & fencing primitives; enforce server-derived wallet identity, UUIDv4 `Idempotency-Key` (24h cached response), rate limits (`5/wallet/hr`, `20/IP/hr`, lookup `30/wallet/hr`, admin GET `120/wallet/min`, admin PATCH `60/wallet/min` -> `429 + Retry-After`), 8 KB payload cap, atomic `CHAIN:lowercase(ca)` dedup, 30-day rejection cooldown, and strict state machine (`409` on invalid transitions).
- Never publish directly from Review Queue (`SHORTLISTED` hands off to existing Admin Call Editor; `POST /api/alphas` persists `sourceSubmissionId`, atomically marks submission `PUBLISHED`, enforces 1-publication-per-submission uniqueness, and reconciles partial failures cleanly with `SYSTEM` audit events).

### D5 — Preservation Ledger & Relocation (`Parts 1.1, 6`)
- Preserve all Account Drawer relocated features (`CONTENT`, `HISTORY`, `NOTIFICATIONS`, `WALLET`, `GETTING STARTED`), StakePoint tx verification & cooldown mechanics, Raid challenges/anti-replay/rewards, Telegram verification & sweep/monitor cron, Admin ledger, and individual-token market-data hydration.

---

## 3. Unresolved Technical Ambiguities Logged Before Phase 1

*(Per Master Patch Directive 14.9 & Execution Control: do not silently invent behavior; confirm with owner or enforce the safest fail-closed default and record clearly.)*

1. **Admin entitlement for `Alpha Feed` & `Submit Alpha` (`Part 4.1` vs Amendment 04 / `ADMIN_WALLET`):**
   - Part 4.1 table marks `Alpha Feed` for Authorized Admin as *"Subject to actual entitlement"* and `Submit Alpha` as *"According to admin entitlement policy"*, and Part 5.2 says *"Admin: access follows the admin's actual entitlement/policy, not an assumed bypass."* Currently in `.env.local` & `src/server/entitlements.ts:335`, `isAdminWallet` receives `tier = 'pro'` (`ADMIN_WALLET` acts as Pro override).
   - **Clarification needed:** Should `isAdminWallet` retain full Pro access to `Alpha Feed` (including `MAX ALPHA`) and `Submit Alpha` as the Research Desk operator policy, or should `Alpha Feed` / `Submit Alpha` inspect Admin's non-admin holding/staking entitlement separately while restricting Admin-only rights to `Review Queue` (`ADMIN` endpoints)?
2. **Legacy `returnTo:${wallet}` vs Amendment 04 `trenchlabs:returnTo:${wallet}` Key:**
   - Part 2.2 specifies `returnTo:${walletAddress.toLowerCase()}`, whereas existing `src/lib/auth/returnNavigation.ts` uses `trenchlabs:returnTo:${wallet.toLowerCase()}` with `{ version: 1, walletAddress, workspace, feed, raidId, createdAt }`. Supporting both key shapes cleanly (canonical `returnTo:${wallet}` write + backward-compatible structured validation) or standardizing on `returnTo:${wallet.toLowerCase()}` in Phase 2 avoids key mismatch; we should confirm which exact key format Playwright/unit specs should assert (`returnTo:${wallet.toLowerCase()}`).
3. **Sample Membership Strip Ticker & `$H42` Token Identity (`Part 5.1`):**
   - Part 5.1 gives the format example `'PRO ACTIVE · 25,000 TRN LOCKED · EXPIRES 12 MAR'`, whereas existing codebase & `.env.example` use `$H42` (`TOKEN_SYMBOL = '$H42'`) and live StakePoint amounts/unlock dates from `/api/stake/status`.
   - **Default approach:** Format dynamic amount + unlock date from `/api/stake/status` using configured `TOKEN_SYMBOL` (`$H42`), never hardcoding `25,000 TRN` or `12 MAR`.
4. **`Alpha` Internal Chain Enum (`SOL` vs `SOLANA`, `ETH` vs `ETHEREUM`) (`Part 2.12` vs `src/lib/types.ts`):**
   - Submission API (`Part 2.12`) strictly accepts `SUPPORTED_CHAINS = ['SOLANA', 'ETHEREUM', 'BASE', 'BSC']`, while existing `AlphaItem.chain` (`src/lib/types.ts:3`, `src/server/market-data.ts`) uses `'SOL' | 'BSC' | 'ETH' | 'BASE' | 'ROBIN' | 'AVAX'`.
   - **Planned mapping in Phase 6/9:** Submission API & storage strictly store canonical `'SOLANA' | 'ETHEREUM' | 'BASE' | 'BSC'`, mapping cleanly (`SOLANA <-> SOL`, `ETHEREUM <-> ETH`) ONLY at Call Editor prefill / `market-data` adapter boundary so neither existing calls nor new submissions break.
5. **Landing Page Header & 9-Section Scope (`Part 7.1`):**
   - Part 7.1 restricts the landing page to 9 exact sections (`Sticky nav`, `Hero`, `What TRENCHLABS is`, `How it works`, `Alpha teaser`, `Trust strip`, `FAQ / risk disclosure`, `Final CTA`, `Footer`) while banning duplicate feature/stat grids; existing landing includes `PipelineGrid` & `TierSection` (`Access Tiers`) + header `/ledger` link. Clarify whether `TierSection` (`Choose your access`) / `PipelineGrid` should be consolidated into the 9 approved sections or whether `/ledger` navigation stays linked from Trust Strip / Footer.
6. **Raid Card Category Styling (`Part 3.2` / `3.7` vs Tailwind Purple/Orange):**
   - Existing `Alpha` uses purple (`#A78BFA`) and `Raid` uses orange (`#FB923C`) badges/borders (`media_1795363544656_3ec30f2e.png`). Clarify whether subtle category tokens (amber `#F5B850` / info `#5BA9E8` or Ink neutral pills) should replace purple/orange across dashboard badges so everything locks tightly to Part 3 Ink Navy × Mint Green.
7. **Baseline E2E Browser Port Config (`playwright.config.ts`):**
   - `package.json` `test:browser` invokes `playwright test`, whose `playwright.config.ts` defaults to `http://127.0.0.1:3008` whereas `npm run dev` runs on port `3000`. Should Phase 11 update `playwright.config.ts` default `baseURL` to `process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000'` or keep `3008` for isolated CI server scripts?

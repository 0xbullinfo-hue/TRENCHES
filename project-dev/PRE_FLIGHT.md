# TRENCHLABS — Phase Zero Preflight Findings

**Date:** 2026-11-22  
**Scope:** Pre-implementation audit for TRENCHLABS Dashboard V2.0 Master Implementation Specification, Amendment 03, and Amendment 04 (`Implementation Closure Addendum`).  
**Status:** Preflight complete; blocked on missing upstream specification documents (`Master Implementation Specification` and `Amendment 03`) before Phase 1–4 code changes begin.

---

## 1. Repository Branch & Working Tree

- **Repository root:** `c:\Users\1\repos\Trench_Lab`
- **Application root:** `c:\Users\1\repos\Trench_Lab\project-dev`
- **Active branch:** `fix/hobby-deployment-cron-stakepoint` at commit `0713417` (`fix(audit): harden auth replay/bindings, unlock ledger reads, and polish terminal UI/UX`)
- **Branch relation:** Ahead of `main` (`a8088a7`) and `origin/main` (`30b76df`); `0713417` is the latest commit across local and remote branches.
- **Working tree:** Clean prior to creating `PRE_FLIGHT.md` and `DECISIONS.md`.
- **Baseline checks (verified before any edits):**
  - `npm run typecheck` (`tsc --noEmit`): **0 errors**
  - `npm run lint` (`eslint src`): **0 errors / 0 warnings**
  - `npm test`: **378 / 378 passing**

---

## 2. Current Authentication & Wallet Verification Flow

### Client Contexts
- `src/context/WalletContext.tsx`:
  - Wraps `@solana/wallet-adapter-react` (`PhantomWalletAdapter`, `SolflareWalletAdapter`, `TrustWalletAdapter`, Wallet Standard auto-detect) and local development demo presets (`disconnected | '0' | '1m' | 'admin' | 'live'`).
  - Persists `trenchlabs_demo_preset_v1` and `trenchlabs_bound_evm_v2` in `localStorage`, and clears `trenchlabs_access_v1` in `sessionStorage` on connect/disconnect.
  - Computes a client-side fallback `tier` via `tierFor(balance)` alongside `serverTier` and `isAdmin`.
- `src/context/AuthContext.tsx`:
  - Maintains `verificationState` (`DISCONNECTED | CONNECTED_UNVERIFIED | VERIFYING | VERIFIED | VERIFICATION_FAILED | INSUFFICIENT_MEMBERSHIP`), `needsSignature`, `alphas`, `adminAlphas`, `favorites`, `requestUnlockSignature`, and `signRequestHeaders`.
  - **Cross-device / session hydration gap:** `getAccessHeaders(false)` relies on `sessionStorage.getItem('trenchlabs_access_v1')` (4-minute cache). If `sessionStorage` lacks that entry (e.g., new browser session or another device/tab where the `trench_session` cookie is still valid, or on page reload after 4 minutes), `AuthContext` does **not** first query `GET /api/auth/session`; instead it treats the wallet as `CONNECTED_UNVERIFIED` (`needsSignature = true`).
  - **Verification failure handling gap:** In `requestUnlockSignature()`, wallet signature rejection sets `verificationState = 'CONNECTED_UNVERIFIED'` without setting the required inline rejection message (`"Verification cancelled. Sign the message to verify your wallet."`). Also, after `POST /api/auth/session` succeeds, `requestUnlockSignature()` calls `fetchAlphasFromBackend(true)`, which maps HTTP `403 ACCESS_DENIED_ZERO_BALANCE` to `verificationState = 'INSUFFICIENT_MEMBERSHIP'` rather than keeping a distinct server-confirmed `cryptoVerified: true` flag separate from `tier` entitlement.
- `src/context/GenesisContext.tsx`:
  - Combines `WalletContextValue` and `AuthContextValue` into `GenesisContext` (`useGenesisBalance()`).
- `src/hooks/useWalletGuard.ts`:
  - Calls `DELETE /api/auth/session` on a live `connected -> disconnected` wallet transition.
- `src/lib/auth/sessionGate.ts`:
  - `canFetchSessionEndpoints()` gates session-authenticated fetches on `connected && publicKeyBase58 && !needsSignature && (verificationState === 'VERIFIED' || verificationState === 'INSUFFICIENT_MEMBERSHIP') && (!demoEnabled || demoPreset === 'live')`.
- `src/lib/campaigns/useCampaignSubmission.ts` & `src/components/campaigns/CampaignCard.tsx`:
  - Independently query `GET /api/auth/session` per card and render inline `Authenticate` / `Retry Auth` buttons inside Raid cards instead of relying on centralized canonical auth + Overview verification.

### Server Auth
- `src/server/auth.ts`:
  - Signs and verifies HMAC-SHA256 HTTP-only cookie `trench_session` (`SESSION_COOKIE_NAME`, `SESSION_MAX_AGE_SEC = 86400`, payload `${wallet}|${exp}`).
  - `verifySessionToken(token)` currently returns `{ wallet: string } | null` and drops `exp` (no `expiresAt` exposed).
  - `getAuthSession(req)` validates cookie first, then falls back to `verifyWalletAuth(req)` signed request headers (`x-wallet`, `x-timestamp`, `x-signature`), returning `{ wallet, tier }` (`'free' | 'member' | 'pro' | 'unknown'`). It does not return `cryptoVerified` or `expiresAt`, nor distinguish `'admin'` in `AuthSession.tier`.

---

## 3. Existing Authenticated Status Endpoints

- **`GET /api/auth/session`** (`src/app/api/auth/session/route.ts`):
  - Validates session via `getAuthSession(req)`.
  - Returns `401 { authenticated: false }` if missing/invalid.
  - Returns `200 { authenticated: true, wallet: session.wallet, tier: entitlement.tier, entitlement }` via `resolveWalletEntitlement(session.wallet)`.
  - **`POST /api/auth/session`**: Validates ed25519 signature over `TrenchLabs Access|POST|/api/auth/session|${ts}` with 5-minute drift and single-use replay protection (`kvLock` in production / `seenSessionSigs` map in dev), sets `trench_session` cookie, returns `{ ok: true, wallet, tier, entitlement }`.
  - **`DELETE /api/auth/session`**: Clears `trench_session` cookie.
  - **Gaps against Amendment 04 §4:** Neither `GET` nor `POST /api/auth/session` returns explicit `cryptoVerified`, `expiresAt`, or a canonical client tier (`"guest" | "member" | "pro" | "admin"` — currently `resolveWalletEntitlement` returns `tier: 'pro'` with `isAdmin: true` for the admin wallet, and `tier: 'free'`/`'unknown'` for non-holding/oracle-outage cases).
- **`GET /api/verification/status`** (`src/app/api/verification/status/route.ts`):
  - Session-authenticated Telegram & entitlement status endpoint returning `{ ok, entitlement, telegram, actions, wallet, tier, can_connect, target_tier }`.

---

## 4. Dashboard Contexts & Navigation Guards

- **Providers:** `src/app/providers.tsx` mounts `ConnectionProvider` -> `WalletProvider` -> `WalletModalProvider` -> `WalletGuardBootstrap` -> `GenesisProvider`.
- **Navigation Context:** `src/components/dashboard/DashboardNavigationContext.tsx` (mounted in `src/app/(terminal)/dashboard/layout.tsx`) manages `activeWorkspace`:
  - Currently supports `'OVERVIEW' | 'ALPHA' | 'MAX_ALPHA' | 'SOCIAL' | 'STAKE' | 'ADMIN'` (legacy `?tab=WATCHLIST` maps to `OVERVIEW`).
  - Syncs `?tab=` query param and `/dashboard/stake` pathname.
  - Does **not** yet reflect Amendment 04 destination keys (`ALPHA_FEED`, `RAIDS`, `SUBMIT_ALPHA`, `STAKE`).
- **Sidebar & Header:**
  - `src/components/dashboard/DashboardSidebar.tsx`: renders `Overview`, `Alpha Calls`, `Max Alpha`, `Raid`, `Stake`, and `Admin` (admin only).
  - `src/components/TerminalHeader.tsx`: has search trigger (`Cmd/Ctrl+K`), `Dashboard` link, `Community`, and wallet connect/switch/disconnect buttons. No top header avatar or Account Drawer exists yet.
- **Current Guards & Decentralized Verification Prompts:**
  - `src/components/dashboard/IncubatorHub.tsx`:
    - When `!connected`, immediately short-circuits and renders `<LockedTerminal />` across the entire dashboard (preventing guest access to Overview, Raids, and disconnected Stake).
    - Renders a verification banner outside Overview (`currentTab !== 'OVERVIEW'`) when `needsSignature` or `CONNECTED_UNVERIFIED` / `VERIFICATION_FAILED`.
    - Inside `STAKE`, renders a `Verify Wallet to Load & Confirm Stakes` banner (`VERIFY WALLET` button) instead of intercepting and redirecting unverified users to Overview before Stake mounts.
  - `src/components/dashboard/MembershipRestrictionScreen.tsx`: renders a `VERIFY WALLET OWNERSHIP` button inside `ALPHA` / `MAX_ALPHA` when `needsVerification` is true.
  - `src/components/campaigns/CampaignCard.tsx`: renders inline `Authenticate` / `Retry Auth` buttons when `!isServerSessionAuthenticated`.
  - `src/app/(terminal)/dashboard/stake/page.tsx`: SSR page reads `trench_session` cookie and redirects to `/dashboard?tab=STAKE` if absent/invalid, otherwise mounts `<StakeClientView>` directly (note: does not verify client wallet match if switched or unverified in client context).

---

## 5. StakePoint & Telegram State Sources

### StakePoint
- **Config:** `src/lib/stakepoint/config.ts` (`resolveStakePointConfig`) checks `NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID` (or `STAKEPOINT_PROGRAM_ID`) and `NEXT_PUBLIC_STAKEPOINT_POOL_ID`. In current `.env.local`, both are unset (`status: 'BLOCKED'`).
- **Server Verification & Entitlements:**
  - `src/server/stakepoint.ts` (`verifyAndRecordStakePointPosition`) verifies Solana transaction signatures against RPC, program ID, pool ID, vault linkage, `$H42` mint, USD value (`$250`), 90-day lock, and replay protection.
  - `src/server/entitlements.ts` (`resolveWalletEntitlement`, `resolveUserEntitlement`) evaluates on-chain `$H42` balance (`$20` -> `member`), active StakePoint stakes (`$250` & 90d -> `pro`), `ADMIN_WALLET`, and fails closed to `'unknown'` on oracle/RPC outage.
  - `src/app/api/stake/status/route.ts` (`GET`) and `src/app/api/stake/confirm/route.ts` (`POST`) enforce `getAuthSession(req)`.
- **Current Stake UI:**
  - `src/components/stake/StakeClientView.tsx` + `src/components/stake/StakeForm.tsx` + `src/components/stake/DashboardStakingCard.tsx`:
  - `StakeForm.tsx` uses a USD input (`#usd-amount`), external link to `stakepoint.app`, and a manual `tx_signature` verification form (`Verify Stake` -> `POST /api/stake/confirm`). There is no single `[LOCK TOKENS]` transaction action yet.

### Telegram
- **Server Persistence:** `src/server/db.ts` (`telegram_members`, `verification_sessions`, `telegram_link_codes`), `src/server/telegram.ts`.
- **API Endpoints:** `/api/verification/status` (`GET`), `/api/verification/session` (`POST`), `/api/verification/notifications` (`POST`), `/api/telegram/link` (`GET`/`POST`/`DELETE`), `/api/telegram/webhook` (`POST`).
- **Client UI:** `src/components/telegram/TelegramVerificationCard.tsx`, `src/components/telegram/TelegramStatusBanner.tsx`, `src/components/telegram/TelegramConnectButton.tsx`, `src/components/dashboard/TelegramAlerts.tsx`.
- **Note:** Currently `TelegramVerificationCard` lives inside `DashboardOverview` (`overview-connected-services`), whereas Amendment 04 §7.4 relocates Telegram settings into the `Notifications` tab of the Account Drawer.

---

## 6. Legacy & Current Browser Storage Keys

- **Legacy Verification Keys (Amendment 04 §11):**
  - `trenches_verified*` and `trenches_verify_dismissed*` have **0 references** in `src/`. Bootstrap cleanup must still remove any `localStorage` keys starting with `trenches_verified` or `trenches_verify_dismissed` without touching unrelated keys.
- **Active Storage Keys in `src/`:**
  - `sessionStorage`:
    - `trenchlabs_access_v1` (`src/context/AuthContext.tsx`, `src/context/WalletContext.tsx`)
    - `trench_tg_banner_dismissed[:wallet]` (`src/components/telegram/TelegramStatusBanner.tsx`)
  - `localStorage`:
    - `trenchlabs_wallet` (`src/app/providers.tsx`)
    - `trenchlabs_demo_preset_v1`, `trenchlabs_bound_evm_v2` (`src/context/WalletContext.tsx`)
    - `trenchlabs_favorites_v1[:addr]`, `trenchlabs_watchlist_v4[:addr]`, `trenchlabs_favorites_server_migrated_v1[:addr]` (`src/context/AuthContext.tsx`)
    - `trenchlabs_onboarding_dismissed_v1[:wallet]` (`src/components/dashboard/OnboardingChecklist.tsx`)
    - `trenchlabs_social_initiation_v1` (`src/components/campaigns/SocialInitiationCard.tsx`, `src/components/campaigns/CampaignSection.tsx`)
    - `trenchlabs_tg_linked_v1[:wallet]` (`src/components/dashboard/TelegramAlerts.tsx`)
    - `trench_dashboard_sidebar_collapsed` (`src/components/dashboard/DashboardSidebar.tsx`)

---

## 7. Existing Tests Covering Affected Features

- **Auth, Session & Entitlements:**
  - `tests/auth.test.mjs`, `tests/tiers_and_verification.test.mjs`, `tests/wallet.test.mjs`
  - `tests/unit/auth.test.mjs`, `tests/unit/entitlements.test.mjs`, `tests/unit/stake_form_and_auth_fixes.test.mjs`
  - `tests/integration/security_api_integration.test.mjs`
- **Dashboard Navigation, Overview & Relocated Panels:**
  - `tests/unit/dashboard_redesign.test.mjs` (explicitly asserts `DashboardOverview` welcome/tiles/shortcuts/secondary tools and `DashboardSidebar` 5 workspaces + Admin)
  - `tests/unit/dashboard_workflows_e2e.test.mjs`
  - `tests/unit/unified_favorites_and_overview.test.mjs` (explicitly asserts `DashboardOverview` alerts, `MyPinnedPosts`, `UserCallHistoryPanel`, secondary tools)
  - `tests/unit/onboarding_checklist.test.mjs`, `tests/unit/pro_progress_bar.test.mjs`, `tests/unit/weekly_digest.test.mjs`
  - `tests/unit/navigation_and_interactions.test.mjs`, `tests/unit/admin_and_filter_isolation.test.mjs`, `tests/unit/dashboard_tabs_and_classification.test.mjs`
  - `tests/unit/launch_lock.test.mjs`, `tests/unit/soft-launch-cta.test.mjs`, `tests/unit/v16_launch_readiness.test.mjs` (check `LockedTerminal.tsx`, `DashboardOverview.tsx`, `StakeForm.tsx`, `StakeClientView.tsx`)
- **StakePoint & Telegram:**
  - `tests/stakepoint.test.mjs`, `tests/unit/stakepoint_adapter.test.mjs`, `tests/unit/stake_status_timeline.test.mjs`
  - `tests/telegram.test.mjs`, `tests/unit/telegram_verification_card.test.mjs`, `tests/unit/uiux_playbook_modules.test.mjs`, `tests/integration/telegram_end_to_end_flow.test.mjs`
- **Raids & Browser E2E:**
  - `tests/unit/social_raid_submission_ux.test.mjs`, `tests/unit/campaigns_and_rewards.test.mjs`, `tests/unit/campaign_card_component.test.mjs`
  - `tests/browser/dashboard-responsive.spec.ts`, `tests/browser/social-posts-e2e.spec.ts`

---

## 8. Blocking Preflight Findings (Missing Upstream Specifications)

Amendment 04 states that it supplements **TRENCHLABS Dashboard V2.0 Master Implementation Specification** and **Amendment 03**, and requires preserving *"the agreed architecture, navigation, membership rules, centralised verification design, Overview simplification, Account Drawer relocation or Stake simplification."* Neither the Master Implementation Specification nor Amendment 03 is present in the repository or user workspace. Under `AGENTS.md` (zero assumptions / zero invented contracts), the following Amendment 03 / Master Spec details must be supplied before Phases 1–4 begin:

1. **Navigation architecture & `SUBMIT_ALPHA` workspace:** Exact sidebar items, labels, `?tab=` backward compatibility (`ALPHA_FEED` vs `ALPHA`/`MAX_ALPHA`, `RAIDS` vs `SOCIAL`, `SUBMIT_ALPHA`), and the full specification (form fields, backend endpoint/storage schema, Admin review workflow, and notification trigger) for PRO `SUBMIT_ALPHA`.
2. **Overview simplification details (Amendment 03):** Guest experience (replacing `<LockedTerminal />` wall), Block 0 verification banner copy/button label, Block 2 (`Latest Alpha teaser`) layout/masking/CTA, Block 3 (`Raids Available teaser`) layout/CTA, and Block 4 (`optional contextual notice`) trigger conditions and wording.
3. **Account Drawer details (Amendment 03):** Top header avatar component (guest vs connected states), drawer trigger/layout, `Getting Started` onboarding checklist steps and completion persistence, and exact source(s) of `"actionable submission-status notification"` that default-open `HISTORY`.
4. **Stake `[LOCK TOKENS]` transaction flow:** Whether `[LOCK TOKENS]` executes an on-chain StakePoint instruction (and if so, the StakePoint program/pool/instruction IDL contract) or triggers the existing StakePoint confirmation flow (noting `.env.local` currently has `NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID` and `NEXT_PUBLIC_STAKEPOINT_POOL_ID` empty, keeping StakePoint `BLOCKED` per `AGENTS.md`).

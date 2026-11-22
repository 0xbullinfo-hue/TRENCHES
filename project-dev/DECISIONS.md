# TRENCHLABS — Implementation Decisions Log

**Applies to:** TRENCHLABS Dashboard V2.0 Master Implementation Specification, Amendment 03, and Amendment 04  
**Phase:** Phase Zero (Mandatory Preflight)

---

## 1. Authoritative Implementation Decisions (Locked by Amendment 04)

### D1 — Canonical Authentication State (`AuthSessionState`)
- Introduce a single canonical client-facing view model shared across Overview verification banner, Account Drawer, Stake access guard, and workspace navigation:
  - `DashboardTier = "guest" | "member" | "pro" | "admin"`
  - `AuthSessionState { walletAddress: string | null; walletConnected: boolean; cryptoVerified: boolean; tier: DashboardTier; expiresAt: string | null }`
- Extend `src/server/auth.ts` (`verifySessionToken`, `getAuthSession`) and `/api/auth/session` (`GET` & `POST`) rather than creating a second auth system:
  - `verifySessionToken` must expose the token's `exp` (`expiresAt` ISO string).
  - `/api/auth/session` must return canonical `cryptoVerified`, `tier` (`"guest" | "member" | "pro" | "admin"`), `expiresAt`, and `wallet` alongside existing fields (`authenticated`, `entitlement`) so existing callers/tests remain compatible.
- Client must verify `session.wallet === connectedWallet` (exact match). On mismatch or expired session, treat `cryptoVerified = false` and clear stale client auth state; never derive `cryptoVerified` from `walletConnected && walletHasSigned` or `localStorage` flags.
- On wallet connect / page bootstrap, query server `GET /api/auth/session` so already-verified wallets on another device/tab are recognized without forcing a fresh signature.

### D2 — Gated Action Redirection (`sessionStorage` Return Target)
- Key helper: `trenchlabs:returnTo:${wallet.toLowerCase()}` in `sessionStorage`.
- Structured payload `VerificationReturnTo` (`version: 1`, `walletAddress`, `workspace: "STAKE" | "RAIDS" | "ALPHA_FEED" | "SUBMIT_ALPHA"`, optional `feed: "ALPHA" | "MAX_ALPHA"`, optional `raidId`, `createdAt`), 30-minute TTL, single-use (consumed and deleted before navigation).
- Approved destinations only (Stake, Raids `SUBMIT PROOF` with `raidId`, Alpha Calls with Member+ entitlement, Max Alpha with Pro/Admin entitlement, Submit Alpha with Pro/Admin entitlement). External `GO TO POST` links and unentitled workspace attempts must not create return targets.
- If verification is needed: save return record, clear any in-memory banner dismissal for that wallet, redirect to `/dashboard?tab=OVERVIEW`.
- Only after server confirms verification: consume return record and navigate to destination. Never auto-execute the original action after returning; user must click again.

### D3 — In-Memory Verification Banner Dismissal
- Store dismissed lowercase wallet addresses in a dedicated React context (`dismissedWallets: Set<string>`).
- Never persist banner dismissal in `localStorage`, `sessionStorage`, cookies, or database.
- Survives client-side navigation and wallet switching (scoped per wallet); resets on hard refresh or new browser context; banner disappears permanently once `cryptoVerified === true`.
- Re-displays automatically if a dismissed unverified wallet triggers a new gated action.

### D4 — Centralised Verification & Failure Handling
- Verification banner/button/modal must exist **only** on Overview (Block 0). Remove verification triggers from `IncubatorHub` non-Overview header, `STAKE`, `MembershipRestrictionScreen`, and `CampaignCard`.
- Inline failure copy on Overview banner (no toast/modal/duplicate button):
  - Wallet rejection/cancellation: `"Verification cancelled. Sign the message to verify your wallet."`
  - Server error/timeout: `"Verification unavailable. Try again."` (retry action).
  - Session expiry during verification: clear client snapshot, re-establish via auth flow, remain unverified until confirmed.
  - Wallet switch mid-verification: ignore stale response and refresh for the newly connected wallet.

### D5 — Header Control vs Page-Level Actions & Stake Guard
- Global header wallet control remains visible everywhere as a navigation control (secondary muted-outline styling on Stake).
- Disconnected Stake shows one page-level primary CTA (`CONNECT TO STAKE`).
- Connected-but-unverified Stake access (URL `/dashboard?tab=STAKE`, `/dashboard/stake`, sidebar, or header) is intercepted **before Stake mounts**, saving `{ workspace: "STAKE" }` and redirecting to `/dashboard?tab=OVERVIEW`.
- Verified Stake shows `UNLOCK PRO ACCESS`, status, requirement, `[Enter amount]`, single `[LOCK TOKENS]` CTA (disabled with inline spinner during pending tx, double-submit guarded, inline error on rejection), `PRO BENEFITS`, and cooldown footer.

### D6 — Account Drawer & Getting Started Visibility
- Account Drawer lives off the top header avatar (not a sidebar item) with five tabs: `CONTENT`, `HISTORY`, `NOTIFICATIONS`, `WALLET`, `GETTING STARTED`.
- `GETTING STARTED` is hidden **only** when all 4 conditions hold: (1) wallet connected, (2) server `cryptoVerified === true`, (3) Telegram connected, (4) onboarding checklist completed or explicitly dismissed. If any condition becomes false, `GETTING STARTED` reappears.
- Default tab on open is `CONTENT` (`HISTORY` only when an actionable submission-status notification is pending; never `GETTING STARTED`). Optional dismissible first-open helper per wallet/browser session.

### D7 — Raids Guest Flow, Contextual Notice Protection & Legacy Storage Cleanup
- Raids remains guest-accessible. Clicking `SUBMIT PROOF` while disconnected opens the wallet connector while preserving `raidId`; if connected-unverified, saves return target with `raidId` and redirects to Overview; `GO TO POST` uses `target="_blank" rel="noopener noreferrer nofollow"` without triggering verification.
- Overview Block 4 (contextual notice) renders below Block 3 and must never leak Max Alpha existence/tickers/status to Free or Member users.
- Overview Block 1 uses the exact 6 canonical status strings from Amendment 04 §9; Admin access displays `ADMIN ACCESS · FULL RESEARCH DESK ACCESS` regardless of staking position.
- Bootstrap cleanup removes only `localStorage` keys starting with `trenches_verified` or `trenches_verify_dismissed`.

---

## 2. Open Decisions Pending Master Spec & Amendment 03 Inputs

Before starting Phase 1 implementation, confirm/provide from **TRENCHLABS Dashboard V2.0 Master Implementation Specification** and **Amendment 03**:

1. **Navigation & Tab Identifiers:** Exact sidebar structure, `?tab=` mappings (`ALPHA_FEED` vs `ALPHA`/`MAX_ALPHA`, `RAIDS` vs `SOCIAL`, `SUBMIT_ALPHA`), and backward compatibility with existing links/tests.
2. **`SUBMIT_ALPHA` Feature Contract:** Form fields, validation rules, backend API/persistence model, Admin moderation/approval flow, and how actionable submission-status notifications are generated and marked read.
3. **Overview Blocks 0, 2, 3, 4 Specifications:** Exact copy/UI for Block 0 verification CTA, Block 2 `Latest Alpha teaser` (for guest/free/member/pro), Block 3 `Raids Available teaser`, and Block 4 `optional contextual notice` rules.
4. **Account Drawer Header Trigger & Onboarding Checklist:** Header avatar button design across disconnected/unverified/verified states, drawer layout, and exact Getting Started checklist items and completion/dismissal persistence.
5. **Stake `[LOCK TOKENS]` Mechanism:** Exact StakePoint transaction builder vs external StakePoint + signature confirmation flow given `.env.local` currently lacks `NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID` and `NEXT_PUBLIC_STAKEPOINT_POOL_ID` (`BLOCKED` state per `AGENTS.md`).

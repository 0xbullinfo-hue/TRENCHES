# TRENCHLABS — ANTIGRAVITY IMPLEMENTATION DIRECTIVE

## Graphite × Mint Color System — Strict Execution Order

Agent: Antigravity  
Branch: `feat/alpha-research-ux`  
Authority: This directive is the sole color-system instruction. It supersedes all prior color guidance. Do not interpret, do not improvise, do not "improve."

## §0 — SCOPE

You will apply the Graphite × Mint color system to every page, every border, every card, every interactive element in `project-dev/`. This is a complete, deterministic migration. No exceptions, no partial application.

## §1 — NON-NEGOTIABLE CONSTRAINTS

| # | Constraint |
|---|---|
| 1 | Do not delete old color tokens until §8 Phase 6 completes. Add new tokens alongside. |
| 2 | Do not change any component structure, JSX, layout, or behavior. This is a color-only change. |
| 3 | Do not introduce any color value that is not in §2. |
| 4 | Do not use inline hex values in components. All colors must come from tokens. |
| 5 | Do not mix old tokens with new tokens on the same surface after its phase is complete. |
| 6 | If you encounter a color usage that does not fit any rule in §4–§7, stop and report. Do not guess. |
| 7 | If any page has more than one mint-400 filled button visible at once, stop and report. This is a design violation. |
| 8 | Commit after each phase in §8. Do not batch phases into one commit. |

## §2 — TOKEN INSTALLATION (do this first, in one commit)

### §2.1 — `src/app/globals.css`

Add the following block at the end of `:root`, immediately after any existing color tokens. Do not remove existing tokens.

```css
/* ══════════════════════════════════════════════════════
   TRENCHLABS — GRAPHITE × MINT COLOR SYSTEM v1.0
   Do not modify without a written decision.
   ══════════════════════════════════════════════════════ */

/* ── GRAPHITE (backgrounds, borders, surfaces) ───────── */
--graphite-950: #09090C;   /* inputs, insets — deeper than canvas */
--graphite-900: #0E0E10;   /* CANVAS — every page background */
--graphite-850: #121216;   /* subtle lift (chips, inline badges) */
--graphite-800: #16161A;   /* CARD SURFACE — default */
--graphite-750: #1C1C22;   /* elevated — hover, active rows */
--graphite-700: #22222A;   /* BORDER DEFAULT — every border */
--graphite-600: #2E2E38;   /* border strong — selected, mascot body */
--graphite-500: #4A4A56;   /* disabled border, placeholder text */

/* ── MINT (accent) ───────────────────────────────────── */
--mint-50:  #E8FFF7;
--mint-100: #C4FFE9;
--mint-200: #9BFAD5;
--mint-300: #6FF0BE;
--mint-400: #4BE5A8;   /* PRIMARY ACCENT — buttons, links, active */
--mint-500: #2BD696;   /* hover fill */
--mint-600: #1DB47C;   /* active fill */
--mint-700: #169165;   /* accent border */
--mint-800: #0F6E4D;   /* disabled primary fill */
--mint-900: #094B34;   /* subtle accent background */

/* ── TEXT ────────────────────────────────────────────── */
--text-primary:   #E0F5EC;
--text-accent:    #4BE5A8;
--text-secondary: #8DB8A8;
--text-tertiary:  #6A9686;
--text-disabled:  #3F5A50;
--text-inverse:   #0E0E10;   /* text on mint fills */

/* ── STATUS ──────────────────────────────────────────── */
--status-success: #4BE5A8;
--status-warning: #F5B850;
--status-error:   #F87171;
--status-info:    #5BA9E8;

/* ── TRADING ─────────────────────────────────────────── */
--price-up:   #4BE5A8;
--price-down: #F87171;
--price-flat: #8DB8A8;
--chart-line: #4BE5A8;
--chart-grid: #22222A;

/* ── FOCUS ───────────────────────────────────────────── */
--focus-ring: rgba(75, 229, 168, 0.4);

/* ── SEMANTIC ASSIGNMENTS (use these in components) ──── */
--bg-canvas:      var(--graphite-900);
--bg-surface:     var(--graphite-800);
--bg-elevated:    var(--graphite-750);
--bg-input:       var(--graphite-950);
--border-default: var(--graphite-700);
--border-strong:  var(--graphite-600);
--border-accent:  var(--mint-700);
```

### §2.2 — `tailwind.config.ts`

Extend `theme.extend` with the following. Merge into existing config; do not replace unrelated keys.

```typescript
colors: {
  graphite: {
    950: '#09090C', 900: '#0E0E10', 850: '#121216', 800: '#16161A',
    750: '#1C1C22', 700: '#22222A', 600: '#2E2E38', 500: '#4A4A56',
  },
  mint: {
    50:'#E8FFF7', 100:'#C4FFE9', 200:'#9BFAD5', 300:'#6FF0BE',
    400:'#4BE5A8', 500:'#2BD696', 600:'#1DB47C', 700:'#169165',
    800:'#0F6E4D', 900:'#094B34',
  },
  text: {
    primary:'#E0F5EC', accent:'#4BE5A8', secondary:'#8DB8A8',
    tertiary:'#6A9686', disabled:'#3F5A50', inverse:'#0E0E10',
  },
  status: { success:'#4BE5A8', warning:'#F5B850', error:'#F87171', info:'#5BA9E8' },
  price:  { up:'#4BE5A8', down:'#F87171', flat:'#8DB8A8' },
},
backgroundColor: {
  canvas:   '#0E0E10',
  surface:  '#16161A',
  elevated: '#1C1C22',
  input:    '#09090C',
},
borderColor: {
  default: '#22222A',
  strong:  '#2E2E38',
  accent:  '#169165',
},
ringColor: { focus: 'rgba(75, 229, 168, 0.4)' },
borderRadius: { card: '12px', input: '8px', badge: '4px' },
```

### §2.3 — Verification gate before proceeding

Run:

```bash
npm run build
```

If the build succeeds and no component has changed visual output (tokens are additive only), proceed to §3. Do not proceed if the build fails.

## §3 — GLOBAL PAGE RULES (apply to every page)

For every page in `src/app/`:

| Element | Class / token | Rule |
|---|---|---|
| Page background | `bg-canvas` | Every `<body>`, every full-page wrapper. No page uses any other background. |
| Text default | `text-text-primary` | Set on the page wrapper so child components inherit. |
| Font | Unchanged | Do not touch typography in this migration. |
| Focus rings | `ring-focus` | Every `<button>`, `<a>`, `<input>`, `[tabindex]`. Never `outline: none` without a replacement ring. |

Explicitly check these pages and confirm each uses `bg-canvas`:

- Landing: `/` and any marketing routes
- `/dashboard` (all workspaces via query param)
- `/dashboard?tab=ALPHA_FEED`
- `/dashboard?tab=SUBMIT_ALPHA`
- `/dashboard?tab=RAIDS`
- `/dashboard?tab=STAKE`
- `/dashboard?tab=REVIEW_QUEUE`
- Any 404, loading, error page
- Any standalone auth/verify route

If any page uses `bg-black`, `bg-[#000]`, `bg-neutral-900`, `bg-zinc-900`, or any non-token background, replace it with `bg-canvas`.

## §4 — BORDER & OUTLINE RULES (every border in the app)

### §4.1 — Border color assignment

| Border purpose | Class | Token | Value |
|---|---|---|---|
| Default structural border (cards, panels, dividers) | `border-default` | `--border-default` | `#22222A` |
| Strong border (selected, hovered, focused-adjacent) | `border-strong` | `--border-strong` | `#2E2E38` |
| Accent border (active nav item, verification banner left edge, active tab underline) | `border-accent` | `--border-accent` | `#169165` |
| Focus ring | `ring-focus` | `--focus-ring` | `rgba(75,229,168,0.4)` |
| Status-error border (destructive) | `border-status-error/30` | — | `rgba(248,113,113,0.3)` |

### §4.2 — Border width rules

| Element | Width | Class |
|---|---|---|
| Card outline | 1px | `border` |
| Input outline | 1px | `border` |
| Divider | 1px | `border-t` / `border-b` / `border-l` / `border-r` |
| Active nav item accent bar | 2px | `border-l-2 border-accent` |
| Verification banner left edge | 3px | `border-l-[3px] border-accent` |
| Focus ring | 2px | `ring-2 ring-focus ring-offset-2` |

### §4.3 — Hard rules

- Every border must use a token. No `border-black`, `border-white`, `border-gray-*`, `border-neutral-*`, `border-slate-*`, `border-zinc-*`.
- A card has exactly one 1px border. No nested borders, no inner dividers except explicit footers (`border-t border-default`).
- No border + box-shadow on the same element. Pick one. Cards use border only.
- Mint borders on mint fills are prohibited. If an element is filled with `mint-400`, it has no border. If an element has an accent border, it has a transparent or graphite background.
- Focus rings are mandatory on every interactive element. If existing code has `outline-none` or `focus:outline-none`, replace with `focus:ring-2 focus:ring-focus focus:ring-offset-2`.

## §5 — CARD RULES (every card in the app)

### §5.1 — Card anatomy (canonical)

```tsx
<div className="bg-surface border border-default rounded-card p-5">
  {children}
</div>
```

That is the only approved card recipe. Every card in the app must use this exact combination of tokens.

### §5.2 — Card variants

| Variant | Background | Border | Usage |
|---|---|---|---|
| Default | `bg-surface` (#16161A) | `border-default` (#22222A) | Alpha call cards, raid cards, admin list rows |
| Elevated (hover) | `bg-elevated` (#1C1C22) | `border-strong` (#2E2E38) | Hover state only — transition from default |
| Muted | `bg-elevated` (#1C1C22) | `border-default` | Completed raids, archived calls |
| Accent-bordered | `bg-surface` | `border-accent` (#169165) | Verification banner only |

### §5.3 — Cards hard rules

- Cards never use `bg-canvas`. Cards sit on the canvas; they must be visually distinguishable. Use `bg-surface`.
- Cards never use mint backgrounds. No `bg-mint-*` on any card. Ever.
- Cards never have shadows. No `shadow-*`. The 1px border is the only separation.
- Cards never have glows. No `shadow-mint-*`, no decorative `filter: drop-shadow()`.
- Cards have exactly one border radius value. `rounded-card` (12px) is the only card radius.
- Cards have consistent padding. `p-5` (20px) default. `p-6` only for hero-level cards (landing teaser, verification banner). Never `p-3` or below.
- Card hover uses `bg-elevated` + `border-strong` + 150ms transition. No scale, no translate, no shadow.
- Card footers use `border-t border-default`. Not `border-strong`, not a separate color.

### §5.4 — Cards that must be verified page by page

| Page | Cards to check |
|---|---|
| Overview | Latest Alpha card, Raids Available card, Verification banner (accent-bordered) |
| Alpha Feed | Every call card |
| Submit Alpha | Resolved-metadata chips (`bg-graphite-850`, not a full card), submission tracker rows |
| Raids | Every raid card, completed raid cards |
| Stake | None (Stake is a single-column form, no cards) |
| Review Queue | Every submission row in the list |
| Landing | How-it-works step cards, alpha teaser card |

Every one of these must use the canonical recipe from §5.1.

## §6 — BUTTON RULES (every button in the app)

| Variant | Background | Text | Border | Hover | Active | Disabled |
|---|---|---|---|---|---|---|
| Primary | `bg-mint-400` | `text-text-inverse` | none | `bg-mint-500` | `bg-mint-600` | `bg-mint-800 text-graphite-500` |
| Secondary | `bg-transparent` | `text-mint-400` | `border border-accent` | `bg-mint-900/40 border-mint-500` | `bg-mint-900/60` | `text-graphite-500 border-graphite-600` |
| Ghost | `bg-transparent` | `text-text-secondary` | none | `bg-elevated text-text-primary` | `bg-elevated` | `text-text-disabled` |
| Destructive | `bg-transparent` | `text-status-error` | `border border-status-error/30` | `bg-status-error/10` | `bg-status-error/20` | `text-graphite-500 border-graphite-600` |

Hard rules:

- One primary button per screen. If a page has two `bg-mint-400` buttons visible simultaneously, one must be downgraded to secondary or ghost. Stop and report the page name if this occurs.
- No mint backgrounds for anything except primary buttons. No mint cards, no mint chips, no mint badges (badges use `mint-900/40` with `mint-300` text, per §7).
- Button heights are fixed. `h-10` (40px) for dashboard, `h-12` (48px) for landing CTAs. Do not deviate.
- Focus ring is mandatory. Every button gets `focus:ring-2 focus:ring-focus focus:ring-offset-2`.

## §7 — BADGE / STATUS / TAG RULES

All badges (call status, submission status, chain tag) use this shape:

```tsx
<span className="border border-{tone}-700 bg-{tone}-900/40 text-{tone}-300 px-2 py-0.5 rounded-badge text-[10px] font-semibold uppercase tracking-[0.05em]">
  {label}
</span>
```

Where `{tone}` is one of:

| Status | Tone | Border | Background | Text |
|---|---|---|---|---|
| ACTIVE, approved, success | mint | `border-mint-700` | `bg-mint-900/40` | `text-mint-300` |
| Warning, MORE_INFO_REQUIRED | status-warning | `border-status-warning/40` | `bg-status-warning/10` | `text-status-warning` |
| Error, CLOSED_LOSS, REJECTED | status-error | `border-status-error/40` | `bg-status-error/10` | `text-status-error` |
| Info, UNDER_REVIEW | status-info | `border-status-info/40` | `bg-status-info/10` | `text-status-info` |
| Neutral, CLOSED, INVALIDATED | graphite | `border-graphite-600` | `bg-graphite-750` | `text-text-tertiary` |

Hard rule: badges never use `bg-mint-400` or `bg-mint-500` as a fill. The mint badge is a tinted fill, not a solid one.

## §8 — MIGRATION SEQUENCE (execute in this exact order)

### Phase A — Token installation (one commit)

§2.1 and §2.2 applied.

Build passes.

Commit: `feat(theme): add graphite-mint tokens alongside legacy tokens`

### Phase B — Global shell (one commit)

Every page wrapper in `src/app/` uses `bg-canvas`.

`<body>` uses `bg-canvas text-text-primary`.

Commit: `feat(theme): apply canvas + text tokens to page shell`

### Phase C — Sidebar + top header (one commit)

`DashboardSidebar.tsx`: `bg-canvas`, `border-r border-default`, active item `border-l-2 border-accent text-mint-400 bg-elevated`, inactive `text-text-secondary`.

Top header: `bg-canvas border-b border-default`, account control `border-mint-700`.

Commit: `feat(theme): migrate navigation to graphite-mint`

### Phase D — Cards (one commit)

Every card per §5.4 uses canonical recipe.

Commit: `feat(theme): migrate all cards to graphite surfaces`

### Phase E — Buttons, inputs, badges (one commit)

Every button per §6, input per §3, badge per §7.

Verify single-primary-button rule per §6.1.

Commit: `feat(theme): migrate interactive elements to mint accent`

### Phase F — Landing page (one commit)

Landing sections use `bg-canvas`; hero band uses `bg-graphite-950`.

Per Master Patch Part 7.

Commit: `feat(theme): migrate landing page to graphite-mint`

### Phase G — Verification (one commit)

Run §9 checklist.

Commit: `chore(theme): verify graphite-mint migration`

### Phase H — Legacy token deletion (only after §9 passes)

Grep confirms zero consumers of old color tokens.

Delete old tokens from `globals.css` and `tailwind.config.ts`.

Commit: `chore(theme): remove legacy color tokens`

Do not combine phases. Do not reorder phases. Do not skip Phase G.

## §9 — VERIFICATION GATE (must pass before Phase H)

### §9.1 — Grep audit

```bash
# Must return ZERO results in src/components and src/app
grep -rn "bg-black\b" src/
grep -rn "bg-\[#0" src/
grep -rn "bg-neutral-" src/
grep -rn "bg-zinc-" src/
grep -rn "bg-slate-" src/
grep -rn "bg-gray-" src/
grep -rn "border-black\b" src/
grep -rn "border-gray-" src/
grep -rn "border-neutral-" src/
grep -rn "border-zinc-" src/
grep -rn "shadow-mint" src/
grep -rn "bg-mint-400" src/ | grep -v "button"   # mint fill only on buttons
```

If any of these returns results in `src/components/` or `src/app/`, fix the source before proceeding. Do not suppress with `# noqa` or similar.

### §9.2 — Visual check (mandatory)

Capture screenshots at 1440×900 and 375×812 for each of:

- Landing page (`/`)
- Overview (`/dashboard`)
- Alpha Feed — Alpha tab
- Alpha Feed — Max Alpha tab
- Submit Alpha
- Raids
- Stake
- Review Queue

For each screenshot, confirm:

- Background is graphite `#0E0E10` (not black, not navy, not gray).
- Cards are `#16161A` with `#22222A` border — visibly distinct from canvas.
- Exactly one mint-400 filled button per screen (or zero).
- No mint backgrounds on cards or badges.
- No glows, gradients, or shadows on cards.
- All borders use the graphite scale (no blue-tinted borders).
- Focus ring is visible when tabbing through interactive elements.

### §9.3 — Automated accessibility scan

```bash
npm run test:a11y    # or run @axe-core against each page
```

Confirm zero critical or serious violations on all eight screens.

### §9.4 — Manual tab-through

On each page, press Tab from the top of the page through every interactive element. Confirm:

- Every focused element has a visible mint focus ring.
- No focus ring is clipped by an overflow parent.
- No element is keyboard-unreachable.

## §10 — FORBIDDEN PATTERNS (hard stops)

If you encounter or are tempted to do any of the following, stop and report to the human reviewer:

1. A page with more than one mint-400 filled button visible.
2. A card with a mint background.
3. A badge with a solid mint fill (`bg-mint-400`, `bg-mint-500`).
4. A card with both a border and a box-shadow.
5. A card with a gradient background.
6. Any glow effect (`drop-shadow`, box-shadow in mint, decorative blur).
7. Mint text on a mint background.
8. A mint border on a mint-filled element.
9. Any inline hex color in a component (`style={{ color: '#...' }}` or `className="bg-[#...]"`).
10. A component that uses an old color token after its phase is complete.
11. A page whose background is not `bg-canvas`.
12. `outline-none` or `focus:outline-none` without a replacement focus ring.

These twelve patterns are the specific failure modes this color system exists to prevent. Any one of them means the migration is incomplete.

## §11 — REPORTING

After Phase G, produce a report at the top of the pull request description:

```markdown
## Theme Migration Report

**Phases completed:** A / B / C / D / E / F / G

**Grep audit:** [list each grep command, results = 0 for each]

**Screenshots captured:** [list all 8 pages × 2 viewports = 16 screenshots]

**Single-primary-button verified per page:**
- Landing: [button name]
- Overview: [button name]
- Alpha Feed: [button name]
- Submit Alpha: [button name]
- Raids: [button name]
- Stake: [button name]
- Review Queue: [button name]

**A11y scan:** [pass / fail per page]

**Forbidden pattern audit:** [all 12 patterns checked — confirm none present]

**Legacy token consumers:** [grep results — zero, or list files]

**Phase H approved:** [yes / no]
```

Do not proceed to Phase H (legacy token deletion) without this report complete and approved.

## §12 — ONE-LINE SUMMARY FOR THE AGENT

Install the graphite and mint tokens additively. Then migrate shell → sidebar → cards → buttons → landing, one commit per phase. Every page uses `bg-canvas`. Every card uses `bg-surface border border-default`. Every border uses `border-default` or `border-accent`. Every primary button uses `bg-mint-400 text-text-inverse`. Never use mint as a background except on primary buttons. Never more than one primary button per screen. Verify with §9 before deleting old tokens.

Execute. Do not improvise.

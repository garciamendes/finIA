# Plan

Refined architecture for the household finance PWA, plus deviations from the original brief. Decisions with trade-offs are recorded in [DECISIONS.md](./DECISIONS.md).

## Starting point (2026-11-30)

- Repository: empty (`README.md` only) on `main`.
- Tooling available: Node 22, pnpm 10, git, `gh`. Supabase CLI 3.4 is installed as a dev dependency (`pnpm supabase ...`).
- Versions chosen: Next.js 16.4 (App Router, Turbopack, `proxy.ts`), React 19.3, Tailwind CSS 4.3, next-intl 4.16, Drizzle ORM 0.45 / drizzle-kit 0.31, `@supabase/supabase-js` **2.120.0 (pinned)**, `@supabase/ssr` 0.12.7 (pinned), Serwist 9.6 (`@serwist/turbopack`), Zod 4, Vitest 5, Playwright 1.65.

## Architecture

```
Browser (PWA)                         Vercel (Next.js)                         Supabase
─────────────                         ────────────────                         ────────
React client components ──Server──▶   Server Actions (Zod-validated,      ──▶  Auth (OTP, passkeys, TOTP)
  WebAuthn ceremony only   Actions     typed ActionResult)                      Postgres + RLS
Service worker (Serwist)              Server Components (RSC)              ──▶  Storage (Phase 3)
  app shell + offline page            proxy.ts: i18n + session refresh
                                      Drizzle `withRls()` (role authenticated
                                        + JWT claims, RLS enforced)
                                      Vercel Cron (Phase 4)
```

Key properties:

1. **The browser never talks to Supabase directly.** Auth cookies are `httpOnly`; OTP, passkey verification, sign-out and every data read/write go through Server Actions or Server Components. `connect-src 'self'` in the CSP enforces this.
2. **RLS is the real security boundary.** User data is queried with Drizzle inside `withRls(claims, fn)`, which runs `SET LOCAL ROLE authenticated` and sets `request.jwt.claims` in a transaction. A bug in app code cannot read another household's rows. The privileged connection (`db()`) is only used for server-internal tables (rate limits, later cron).
3. **One source of truth per concern.** Tables/columns: `src/db/schema.ts` (drizzle-kit generates SQL). RLS policies, grants, triggers: hand-written SQL migrations created with `drizzle-kit generate --custom`, so they live in the same ordered migration history (`supabase/migrations`).
4. **Typed results.** Server Actions return `{ ok: true, data } | { ok: false, error }` where `error` is a stable code translated via `errors.<code>` in the message catalogs.

## Directory layout

```
src/
  app/[locale]/(public)/   login, install, offline, dev/styleguide
  app/[locale]/(app)/      authenticated shell: home, transactions, goals, more, settings, welcome/passkey
  app/serwist/[path]/      service worker route (Serwist + Turbopack)
  app/manifest.ts          web app manifest
  app/sw.ts                service worker source
  features/<domain>/       components, actions, queries, schemas per domain
  lib/                     auth (passkey adapter, session), supabase clients, rate-limit, env, utils
  db/                      Drizzle schema + client (withRls)
  i18n/                    next-intl routing/request/navigation
  styles/theme.css         design tokens (single place to rebrand)
messages/                  en.json, pt-BR.json
supabase/                  config.jsonc, migrations/, tests/rls/, templates/
e2e/                       Playwright specs
docs/                      PLAN, DECISIONS, OPERATIONS, SETUP
```

## Phases

| #   | Scope                                                                                                                                                               | Status      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 1   | Foundation: scaffold, tooling, CI, Supabase + Drizzle, i18n, theme/tokens, PWA shell, OTP login, passkeys (Face ID), profile                                        | Done (#1)   |
| 2   | Households, roles, `can(role, action)` map mirrored in RLS, invite links (hashed tokens), members screen, audit log. Seed script with demo household.               | Done (#2)   |
| 3   | Accounts, categories (per-locale defaults), quick-entry sheet (≤ 3 taps), transactions list/filters, soft delete + undo, attachments (Storage + RLS), offline queue | Done (#3)   |
| 4   | Recurring rules + Vercel Cron, credit cards/invoices/installments, budgets + alerts, splits + settle up, private transactions                                       | Done (#4)   |
| 5   | Dashboard, health score (`docs/SCORING.md`), forecast, action plan, goals                                                                                           | Done (#5)   |
| 6   | CSV/OFX import, exports, web push (VAPID)                                                                                                                           | Done (#6)   |
| 7   | AI features (Anthropic, server-side, typed read-only tools, usage caps)                                                                                             | **This PR** |
| 8   | Hardening: TOTP UI + recovery codes, a11y audit, Lighthouse ≥ 90, security review, full e2e, docs                                                                   | Next        |

## Deviations from the brief

- **Next.js 16 conventions**: `middleware.ts` is now `proxy.ts`. Cache Components (default on in new apps) is **disabled** for now (ADR-002).
- **Auth calls are server-side only** (two-step passkey API instead of the one-shot `signInWithPasskey()` helper) so session cookies can be `httpOnly` (ADR-003, ADR-004).
- **shadcn/ui components are vendored by hand** in `src/components/ui` (the shadcn registry was unreachable from the build sandbox). They follow the shadcn source layout and `components.json` is present, so `pnpm dlx shadcn add <component>` works on a normal machine.
- **RLS tests are plain SQL** (assert helpers, run in a rolled-back transaction) instead of pgTAP, so they run on any Postgres: CI uses a `postgres:17` service plus a tiny shim of the Supabase-managed objects (`supabase/tests/supabase-shim.sql`). Locally you can also run them against `supabase start` with `RLS_SUPABASE=1`.
- **TOTP 2FA** stays in Phase 8 as planned (enabled in `config.jsonc` already); passkeys are the Phase 1 priority.
- **Spending by category uses ranked bars, not a donut.** Bars compare amounts more accurately than angles, stay readable at 360px and need no color per category (top 5 plus "Other").
- **Charts are hand-written SVG** (no chart library) to keep the bundle small; each has a hover/tap readout and a table view (ADR-027).
- **Backups are export-only.** The JSON backup has a versioned format (`byemoney-backup`, v1) but there is no restore screen yet; restoring is a manual database job. It contains what the owner can see, so other members' private entries are not in it.
- **Push recipients are read with the server connection** (devices and preferences of other members), never exposed to clients; every message is limited to household members (ADR-030).
- **AI never computes numbers.** Every amount, date and percentage comes from code; generated text with a number that is not in the facts is rejected instead of shown (ADR-031). The chat has six fixed read-only tools instead of open data access (ADR-033).
- **Receipts are read from a photo the device downsizes to JPEG** (longest side 1568 px, at most 5 MB), so iPhone HEIC photos work without server conversion.

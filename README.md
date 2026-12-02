# ByeMoney

Household finance management for couples and families: a mobile-first PWA (installable on iOS and Android) built with Next.js, Supabase and Drizzle. UI in English and Brazilian Portuguese.

> Status: **Phase 7 (AI)**. Passwordless login and passkeys, shared households with roles, accounts, quick entry, cards and installments, recurring bills, budgets, splits, savings goals, a health score, a balance forecast and an action plan, CSV/OFX statement import, CSV and JSON exports, web push notifications, and optional AI help: natural-language and receipt-photo entry, category suggestions, a monthly summary, an assistant that answers from your data, and explained anomalies and what-if scenarios. The AI never computes numbers (ADR-031). See [docs/PLAN.md](docs/PLAN.md) for the roadmap.

## Stack

Next.js 16 (App Router, TypeScript strict) · Supabase (Postgres, Auth, RLS) · Drizzle ORM · Tailwind CSS 4 + shadcn/ui · next-intl (`en`, `pt-BR`) · Serwist (service worker) · Zod · react-hook-form · Vitest · Playwright · pnpm.

## Getting started

Requirements: Node 22+, pnpm 10, Docker (for the local Supabase stack).

```bash
pnpm install
pnpm db:start                      # local Supabase: API :54321, DB :54322, Mailpit :54324
cp .env.example .env.local         # fill with values from `pnpm supabase status -o env`
pnpm dev                           # open http://localhost:3000
```

Sign in with any email; the 6-digit code shows up in Mailpit (http://localhost:54324). Use `localhost` (not `127.0.0.1`) so passkeys work.

`pnpm db:reset` loads `supabase/seed.sql`: a demo household "Casa Demo" with `ana@demo.finia.local` (owner), `bruno@…` (member) and `carla@…` (viewer), plus an invite link for `diego@demo.finia.local` at http://localhost:3000/invite/demoInviteTokenForLocalDevelopmentOnly00001. It also adds the default pt-BR categories, four accounts (checking, savings, a credit card and Bruno's personal wallet), a `casa` tag and about 30 transactions dated relative to today, so the lists and balances are never empty. The seed is idempotent.

## Environment variables

See [`.env.example`](.env.example) (all variables, including later phases) and [docs/SETUP.md](docs/SETUP.md) (where to get each one).

| Variable                                                                     | Phase        | Notes                                   |
| ---------------------------------------------------------------------------- | ------------ | --------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                                                   | 1            |                                         |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                       | 1            | `sb_publishable_...`                    |
| `SUPABASE_SECRET_KEY`                                                        | 1 (reserved) | server-only, never exposed              |
| `DATABASE_URL`                                                               | 1            | transaction pooler (6543) in production |
| `NEXT_PUBLIC_SITE_URL`                                                       | 1            | public origin (custom domain)           |
| `CRON_SECRET`                                                                | 4            | Vercel Cron auth                        |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`         | 6            | web push                                |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD` | 7            | AI features (optional; server-only)     |

## Scripts

| Script                                     | What it does                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `build` / `start`             | Next.js                                                                                                        |
| `pnpm lint` / `typecheck` / `format`       | ESLint, `tsc --noEmit`, Prettier                                                                               |
| `pnpm test`                                | Unit tests (Vitest)                                                                                            |
| `pnpm test:rls`                            | Applies migrations to a throwaway Postgres DB and runs the RLS tests (`RLS_DB_URL`, default `127.0.0.1:54322`) |
| `pnpm test:e2e`                            | Playwright (needs the app + Supabase running; codes read from Mailpit)                                         |
| `pnpm i18n:check`                          | Fails if `en.json` and `pt-BR.json` keys differ                                                                |
| `pnpm db:generate` / `db:migration:custom` | drizzle-kit migrations into `supabase/migrations`                                                              |
| `pnpm db:start` / `db:reset` / `db:push`   | Supabase CLI                                                                                                   |
| `pnpm icons`                               | Regenerates PWA icons from `public/icons/icon.svg`                                                             |

Pre-commit (Husky): lint-staged, typecheck, unit tests. Commit messages follow Conventional Commits.

## Deploy to Vercel

1. Create the Supabase project and push migrations (`pnpm supabase link`, `pnpm db:push`).
2. Configure Resend as Supabase custom SMTP for login codes.
3. Import the repo in Vercel, add a **custom domain** (it is the passkey RP ID), set the env vars.
4. In Supabase Auth, enable passkeys with RP ID = that domain.

Step-by-step: [docs/SETUP.md](docs/SETUP.md). Operations, free-tier limits and the iPhone test script: [docs/OPERATIONS.md](docs/OPERATIONS.md).

Recurring entries are posted by Vercel Cron (`vercel.json`, daily at 09:00 UTC) calling `/api/cron/recurring`. Set `CRON_SECRET` (at least 32 random characters, e.g. `openssl rand -hex 32`) in Vercel; Vercel sends it as a bearer token. To run it by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/recurring`. The same job sends the "bills due tomorrow" push notifications.

AI is optional: set `ANTHROPIC_API_KEY` (server only) to turn it on, and set a spend limit in the Anthropic console. Each household has a monthly token cap (`AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD`), and each user can turn AI off in Settings → AI. The e2e tests use a local stub of the API (`e2e/support/anthropic-stub.mjs`), so CI needs no key.

Web push needs VAPID keys. Generate them once with `pnpm dlx web-push generate-vapid-keys` and set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (server only, never commit it) and `VAPID_SUBJECT` (`mailto:you@example.com`) in Vercel. Without them the app works and the Notifications screen says push is not set up. Keep the same keys forever: changing them invalidates every device that subscribed. On iPhone, push works only in the installed PWA (iOS 16.4+).

## Docs

- [docs/PLAN.md](docs/PLAN.md): architecture and phases
- [docs/DECISIONS.md](docs/DECISIONS.md): decision records
- [docs/SCORING.md](docs/SCORING.md): health score, forecast and action plan rules
- [docs/SETUP.md](docs/SETUP.md): external services checklist
- [docs/OPERATIONS.md](docs/OPERATIONS.md): operations, passkey notes, manual tests

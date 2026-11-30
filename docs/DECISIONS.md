# Decision records

Short ADRs. Newest last. Each one: context, decision, consequences.

## ADR-001 Stack as specified, latest stable versions (2026-11-30)

Next.js 16.4 + React 19.3 + TypeScript strict, Supabase (Postgres/Auth/RLS), Drizzle, Tailwind 4 + shadcn/ui, next-intl, Serwist, Zod 4, react-hook-form, Vitest, Playwright, pnpm. `@supabase/supabase-js` and `@supabase/ssr` are pinned to exact versions because the passkey API is new (ADR-003).

## ADR-002 Cache Components disabled for now

**Context.** Next 16 apps start with `cacheComponents: true`, which requires every request-time read (`cookies()`, headers) to sit behind `<Suspense>` or `'use cache: private'`. Almost every screen of this app is per-user and authenticated, and next-intl + Supabase cookies are read in layouts.
**Decision.** `cacheComponents: false`; authenticated route group is `force-dynamic`. Public pages (offline, install) are still statically generated.
**Consequences.** Simpler mental model in Phases 1–7. Revisit in Phase 8 (performance pass) for the static shell / instant navigation.

## ADR-003 Passkeys: Supabase native API (beta), verified with a working spike

**Context.** Face ID must be the owner's primary login. Supabase Auth ships native passkeys (`auth.passkey.*`, `signInWithPasskey`, `registerPasskey`), marked experimental/beta; in `@supabase/supabase-js` 2.120 the `experimental.passkey` client flag is deprecated and passkeys are on by default. Server-side config: `auth.passkey.enabled = true` and `auth.webauthn` (`rp_id`, `rp_display_name`, `rp_origins`) in `supabase/config.jsonc`.
**Spike.** Built the current Supabase Auth server from source, ran it against Postgres, and drove the real flow in Chromium with a CDP virtual authenticator (platform authenticator with user verification, like Face ID): email code login → register passkey → sign out → sign in with passkey → list/rename passkeys. All green (`e2e/auth.spec.ts`). Sessions land in `httpOnly` cookies through `@supabase/ssr`.
**Decision.** Use the native API through the **two-step** methods (`passkey.startAuthentication/verifyAuthentication`, `startRegistration/verifyRegistration`, `list/update/delete`) called from Server Actions. The browser runs only the WebAuthn ceremony (`@simplewebauthn/browser`). Everything goes through one adapter, `src/lib/auth/passkeys.ts`.
**Consequences.** API churn is contained to one file. Fallback plan if the beta regresses (e.g. inside the installed iOS PWA): implement the same adapter interface with SimpleWebAuthn server + our own `webauthn_credentials` table and mint a Supabase session server-side; RLS is unaffected. Remaining risk: real-device verification on iOS Safari and the installed PWA is manual (see OPERATIONS.md).

## ADR-004 httpOnly auth cookies, all auth in Server Actions

**Context.** The brief asks for secure httpOnly cookies. `@supabase/ssr` defaults to JS-readable cookies so the browser client can use the session.
**Decision.** `cookieOptions.httpOnly = true`; no browser Supabase client. OTP send/verify, passkey ceremonies (server halves), sign-out and data access run on the server. CSP `connect-src 'self'`.
**Consequences.** XSS cannot steal the session. Realtime subscriptions (if ever needed) would need a short-lived token endpoint.

## ADR-005 Migrations: drizzle-kit for tables, hand-written SQL for RLS, applied by Supabase CLI

**Decision.** `drizzle-kit generate` writes timestamped SQL (`migrations.prefix = "supabase"`) into `supabase/migrations`. Policies, grants and triggers go in `drizzle-kit generate --custom` files, written by hand. Supabase CLI applies them (`supabase start`, `supabase db push`). Every new table enables RLS in the migration that creates it, revokes the default Supabase grants and grants back only what is needed.
**Consequences.** Reviewable SQL for security-critical policies; one ordered history. drizzle-kit's `meta/` snapshots live next to the SQL files (ignored by the Supabase CLI).

## ADR-006 User data through Drizzle `withRls()`

**Decision.** Queries for user data run in a transaction with `SET LOCAL ROLE authenticated` and `request.jwt.claims` set from the verified JWT (`auth.getClaims()`). The privileged connection is reserved for server-internal tables.
**Consequences.** Typed queries and RLS enforcement together. Requires `DATABASE_URL` (pooler, `prepare: false`).

## ADR-007 Rate limiting in Postgres

**Context.** Free tier, no Redis.
**Decision.** Fixed-window counters in `public.rate_limits` (no grants to anon/authenticated), checked in Server Actions per email and per IP for OTP request/verify and passkey login. Supabase Auth's own limits remain as a second layer. Fails open if the DB is unreachable (logged).
**Consequences.** One extra upsert per login attempt; cleanup is opportunistic.

## ADR-008 CSP with 'unsafe-inline' scripts (no nonces)

**Context.** Nonce-based CSP forces dynamic rendering of every page and conflicts with static offline/install pages.
**Decision.** `script-src 'self' 'unsafe-inline'`, everything else locked down (`connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`). Revisit in Phase 8 (hash-based CSP is an option).

## ADR-009 Locale routing

**Decision.** `localePrefix: "always"` (`/en/...`, `/pt-BR/...`). First visit uses `Accept-Language`; the `NEXT_LOCALE` cookie and `profiles.locale` persist the user's choice. Household currency defaults: BRL for pt-BR, USD for en (Phase 2).

## ADR-010 Passkey UX on iOS

**Decision.** WebAuthn options are prefetched before the tap and refreshed every 4 minutes (server challenges expire after 5), so `navigator.credentials.*` is called directly in the tap handler, as iOS Safari requires a user gesture. Conditional UI (passkey autofill on the email field, `autocomplete="username webauthn"`) runs where supported. A localStorage hint remembers that this device has a passkey, which makes "Sign in with Face ID / Touch ID" the primary button. Email code is always available and counts as a login method, so deleting a passkey can never remove the last method (`canRemovePasskey`).

## ADR-011 App name placeholder

`APP_NAME = "FinIA"` in `src/lib/config.ts` (also `messages/*.json` → `app.name`, manifest, `supabase/config.jsonc` `rp_display_name`). Renaming is a one-line change in each.

## ADR-012 Supabase CLI 3.x with `config.jsonc`

**Context.** The first CI run showed that Supabase CLI 2.92 (bundled Auth v2.188) does not pass the passkey settings to the local Auth container, so passkey registration failed in the e2e job. CLI 3.4 ships Auth v2.198 and wires `auth.passkey` / `auth.webauthn`.
**Decision.** Pin `supabase@3.4.0` (dev dependency) and use its `supabase/config.jsonc` format (converted from the old `config.toml` with `supabase config convert`; `inbucket` became `local_smtp`, still Mailpit on :54324).
**Consequences.** Everyone needs CLI ≥ 3.1 (the pinned dev dependency covers `pnpm supabase ...`). `pnpm supabase config validate` checks the file.

## ADR-013 Households: one capability map, writes through RPCs

**Context.** Roles (owner, member, viewer) must be enforced identically in the UI, in Server Actions and in the database, and a forgotten check in app code must not leak or corrupt another household's data.
**Decision.**

- `src/lib/permissions/capabilities.ts` is the single map of `action -> roles`. `can(role, action)` drives the UI and actions. `capabilitiesToSql()` generates `private.role_can(role, action)`; a unit test fails unless the latest migration contains that exact block, so the two cannot drift.
- RLS policies and `SECURITY DEFINER` helpers in the `private` schema (`is_member`, `household_role`, `can`) call `role_can`. Reads use RLS directly (`withRls`).
- Multi-step or sensitive writes (create household, invites, accept, role change, remove, leave, transfer, delete) are `public.*` RPC functions that check the capability, keep invariants (a household always has an owner, enforced by a trigger as well) and write the audit row in the same transaction. They are granted to `authenticated` only. Errors are stable codes mapped by `src/db/errors.ts` to translated messages.
- Invite links carry 32 random bytes (base64url); only the SHA-256 hex is stored. Links are single use, expire (1, 3, 7, 14 or 30 days; default 7), can be revoked, and grant `member` or `viewer` only; ownership is transferred, never invited. Accepting is rate limited per user and per IP.
- The audit log is append-only for users (no insert/update/delete grants); only the RPCs write it. Rows outlive a deleted household (`household_id` set null) so deletions stay traceable.
  **Consequences.** New features add capabilities to the map, then a migration with the regenerated block (`pnpm tsx scripts/print-capabilities-sql.ts`). Audit action labels live under `activity.actions` in `messages/*.json` with `_` instead of `.` (next-intl treats dots as nesting).

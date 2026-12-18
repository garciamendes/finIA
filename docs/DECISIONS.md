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

`APP_NAME = "ByeMoney"` in `src/lib/config.ts` (also `messages/*.json` → `app.name`, manifest, `supabase/config.jsonc` `rp_display_name`). Renaming is a one-line change in each.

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

## ADR-014 Core finance data model

**Context.** Phase 3 adds accounts, categories, transactions, tags, attachments and edit history, all scoped to a household.
**Decision.**

- Money is `bigint` minor units (`amount_minor > 0`, below 10^14); the sign comes from `type`. The keypad works cash-register style (digits shift in from the right).
- A transfer is **one** `transactions` row with `type = 'transfer'` and `to_account_id`, not two linked rows or a `transfers` table. A check constraint keeps the shape (transfers have a destination and no category; other types have no destination). Balances count it as an outflow of `account_id` and an inflow of `to_account_id`.
- Child rows reference parents through composite foreign keys on `(id, household_id)`, so a transaction can never point at another household's account, category or tag, even if app code is wrong.
- Credit card details (closing day, due day, limit) live in `credit_card_details`, one row per card account. Invoices come in Phase 4.
- Categories have one optional parent level (subcategories). New households get per-locale defaults (`private.seed_household_defaults`) and a "Main account"; existing households were backfilled.
- Deleting a transaction is a soft delete (`deleted_at`); there is no `DELETE` grant. Every insert/update writes a `transaction_events` row (created, updated with the changed fields, deleted, restored) from a trigger.
  **Consequences.** Reports must always filter `deleted_at is null` and treat transfers as neutral for the household total.

## ADR-015 Inserts through RLS with server-owned columns

**Context.** Drizzle lists every column (with `DEFAULT`) in `INSERT`, so column-level `INSERT` grants break inserts.
**Decision.** `INSERT` is granted at table level; `BEFORE INSERT` triggers overwrite server-owned columns (`created_by`, `created_at`, `updated_at`, `deleted_*`, `archived_at`). `UPDATE` grants stay column-limited. Personal accounts are visible to the whole household but only their owner can edit them or post to them (`private.can_manage_account`).
**Consequences.** A client cannot spoof authorship or timestamps; the RLS tests assert it.

## ADR-016 Attachments through server routes

**Context.** The browser has no Supabase client (ADR-003), and receipts are private.
**Decision.** Files go to the private Storage bucket `attachments` at `<household>/<transaction>/<uuid>.<ext>`, uploaded and downloaded through route handlers that use the user's session, so `storage.objects` RLS applies. The type is detected from the file's magic bytes (JPEG, PNG, WebP, HEIC, PDF); the declared MIME type is ignored. Limits: 10 MB per file, 5 per transaction, 60 uploads per user per hour. Downloads are served with `nosniff` and a sandbox CSP. Receipts are added from the transaction page, not from the quick-entry sheet, to keep quick entry at three taps.

## ADR-017 Offline quick entry

**Context.** Entries are often made with poor signal (markets, transit).
**Decision.** When the save fails with a network error, the entry is stored in IndexedDB (`byemoney` / `pending-transactions`) and shown as "Waiting to sync". The client generates the transaction id, and the insert is `ON CONFLICT DO NOTHING`, so retries are idempotent. The queue syncs on load and on the `online` event; Serwist's `reloadOnOnline` is turned off so coming back online does not reload the page.
**Consequences.** Server-side validation still runs at sync time; entries that fail (for example, the account was archived meanwhile) are dropped from the queue and reported in a toast with their count.

## ADR-018 Undo toasts live in the app layout

**Context.** A toast can outlive the page that showed it (delete on the detail page, then navigate to the list). A Server Action can only be called from a route whose module graph includes it, so an undo callback defined in the detail page silently did nothing after navigating.
**Decision.** Undo actions that survive navigation (`notifyDeleted`) are provided by the quick-entry provider in the `(app)` layout, which every app route includes.

## ADR-019 Card invoices are derived, not stored

**Context.** A card bill needs its total, payments, status and due date, and purchases can be edited or deleted after the fact.
**Decision.** There is no invoices table. Each card entry gets `invoice_month` (the month the bill closes, `YYYY-MM-01`) from a trigger: a purchase on or after the closing day goes to the next bill, and short months clamp the day. Paying a bill is a transfer into the card with the `invoice_month` the app chose. Totals come from `public.invoice_totals`; status (open, closed, paid, overdue) and due date are computed in `src/features/cards/invoice.ts`. An open bill stays "open" even when fully paid in advance, because it can still receive purchases.
**Consequences.** Changing a card's closing day only affects new or edited entries; old entries keep their bill.

## ADR-020 Installments are dated transactions

**Decision.** An installment purchase creates an `installment_plans` row and N expense entries dated one month apart (the remainder of the division goes to the first). Future-dated entries are hidden from the list and from "balance today", but count in the committed balance and in the card's limit usage. Entries keep their plan id and number (immutable), so the UI shows "2/6".
**Consequences.** Editing one installment does not change the others; deleting the plan means deleting its entries.

## ADR-021 Private entries: RLS hides details, definer functions give totals

**Context.** Members want to keep some purchases to themselves while household totals stay right.
**Decision.** `is_private` entries are visible only to their author through RLS (`private.can_see_transaction`); child rows (tags, splits, attachments, history, files) inherit that through `EXISTS` on the transaction. Balances, category totals and bill totals come from `SECURITY DEFINER` functions (`account_balances`, `category_totals`, `invoice_totals`) that count every entry but return only sums, plus a count of hidden entries on card bills. Only the author can change the flag. Transfers and split entries cannot be private.

## ADR-022 Recurring generation

**Decision.** A recurring rule stores its start date, frequency, interval and how many entries it has posted. The n-th date is always computed from the start (`private.recurrence_date`), so the 31st stays the 31st (clamped in short months). `private.generate_recurring` posts what is due with `ON CONFLICT (recurring_rule_id, occurred_on) DO NOTHING`, so runs are idempotent. It runs from Vercel Cron once a day (`/api/cron/recurring`, `Authorization: Bearer CRON_SECRET`), and also right after a rule is created or resumed, so the first entry shows up immediately. A rule that fails (for example, its account was archived) is paused with `last_error` instead of failing the whole run. Deleting a rule is a soft delete; entries it posted stay.

## ADR-023 Budgets carry forward

**Decision.** One row per household, top-level expense category and month. The budget for a month is the latest row on or before it, so setting it once applies to the following months; 0 removes it. Spending includes subcategories and other members' private entries (as amounts). Alerts are shown when an entry makes a category cross 80% or 100% of its budget, as a toast after saving and as a banner on the home page. Only the owner manages budgets (`budgets.manage`).

## ADR-024 Splits and settlements

**Decision.** A split expense keeps its payer (`paid_by`) and one share per member in `transaction_splits`; a deferred constraint trigger checks that there are at least two shares and that they add up to the amount. The server recomputes shares from the mode (equal, percentage, fixed) so rounding is consistent. Settling up is a `settlements` row (who paid whom, how much), not a transfer between accounts, because members often pay each other outside the app's accounts. Balances and the simplified "who owes whom" list are computed in `src/features/splits/settle.ts`.
**Consequences.** Splits are not offered together with installments, repeating entries or private entries in the quick-entry sheet.

## ADR-025 Goals are tracked contributions, not accounts

**Context.** Households want savings pots ("caixinhas") without moving money between banks inside the app.
**Decision.** A goal (`goals`) has a target, an optional deadline and an optional linked savings account for reference. Progress is the sum of `goal_contributions` (positive to add, negative to withdraw); the money itself stays in the household's accounts, so goals never change balances. Triggers set the author and dates, block withdrawals beyond what the goal holds, block contributions to archived goals, and recompute `completed_at` whenever the saved amount changes. Owners manage goals (`goals.manage`); owners and members contribute (`goals.contribute`), and members can only remove their own contributions.
**Consequences.** Totals per member come for free from the contributions. A goal linked to an account does not check that the account really holds the money.

## ADR-026 Insights are computed per request from daily flows

**Decision.** `public.daily_flows` (SECURITY DEFINER, members only, at most 800 days) returns per-day income and expense, split into scheduled (recurring or installment) and variable, counting private entries as amounts only. `loadInsights` combines it with balances, rules, budgets, card limits and goals, and the pure functions in `src/features/insights` compute the score, forecast and action plan (`docs/SCORING.md`). The result is cached per request with React `cache`, so the dashboard and its children share one load. Nothing is stored.
**Consequences.** Numbers are always current and easy to test; the cost is a few queries per dashboard view, fine at household scale. Wording lives in the message files; the engine returns only numbers and kinds.

## ADR-027 Charts are plain SVG with checked colors

**Decision.** The forecast line (with an 80% band) and the income-vs-expense columns are small client components that draw SVG by hand: one y-axis, recessive grid, 2px lines, columns at most 24px with rounded tops, a tap/hover readout and a table view in `<details>`. Income and expense use green and violet (`--chart-income`, `--chart-expense`), chosen per theme and checked for color-vision deficiency and contrast with a palette validator; red/green failed that check. Category spending uses ranked bars in the brand color.
**Consequences.** No chart dependency in the bundle; new chart types need hand-written code.

## ADR-028 Statement import: parse on the device, commit in one transaction

**Context.** Brazilian banks export CSV (often Windows-1252, `;`, decimal comma, day-first dates) and OFX 1.x SGML or 2.x XML. Open Finance is out of scope.
**Decision.** The browser reads the file (≤ 2 MB, ≤ 2,000 lines) with the pure parsers in `src/features/import` (encoding fallback, delimiter and date-format detection, amount formats like `1.234,56`, `(12.30)` and `12,30 D`), so the raw file never leaves the device. A column-mapping step is shown for CSV. `prepareImport` then checks the lines against the account and suggests categories; `commitImport` writes everything in one transaction with an `import_batches` row. Each entry stores `external_id` (OFX `FITID`, or a hash of the CSV line plus its occurrence number), so re-importing the same file skips what is already there, enforced under a per-account advisory lock. Lines with the same signed amount within ±3 days of an existing entry are "possible duplicates" and start unchecked; matching is one-to-one. Categories come from, in order: the household's learned `merchant_category_map` (updated from what users choose on import), the most used category for the same merchant in past entries, and built-in keywords that point at the default category names. Undo soft-deletes the batch's entries.
**Consequences.** Other members' private entries are invisible to the duplicate check, so a private entry can be imported again as a duplicate. Transfers between the household's accounts are imported as income/expense; the user unchecks them or edits afterwards.

## ADR-029 Exports respect RLS and are audited

**Decision.** `/api/export/transactions` streams a CSV of what the member can see (RLS: other members' private entries are left out entirely), with a UTF-8 BOM, `;` and decimal comma for pt-BR and `,`/`.` for English, and a leading apostrophe on text that a spreadsheet would run as a formula. `/api/export/backup` returns a versioned JSON of every household table for owners (`data.export`). Both call `public.log_export`, which checks permissions and writes `data.exported` to the audit log in the same transaction.
**Consequences.** There is no restore yet; the format has a version so one can be added.

## ADR-030 Web push with VAPID, per-user preferences and a send log

**Decision.** The service worker (`src/app/sw.ts`) shows `{ title, body, url, tag }` payloads and opens the URL on tap. Devices are saved through `public.save_push_subscription` (an endpoint moves to whoever subscribed last on that browser). Users choose kinds (bills, budgets, goals, invites) in `notification_preferences` (no row means all on). Sending uses the `web-push` library with VAPID keys from the environment; without keys push is off and the UI says so. Events: budget alerts (80%/100%, to the other members, after the entry is saved), invite accepted (to owners), goal milestones (50%/100%, to the other members) and bills due tomorrow (daily cron, read with each user's own RLS so private rules stay private). Every send first inserts `(user, key)` into the server-only `notification_log`, so retries and repeated events never notify twice; rows older than 90 days are pruned. Event sends run in `after()` so they never slow down or fail the user's action. Expired endpoints (404/410) are deleted.
**Consequences.** iOS needs the installed PWA (16.4+). Rotating the VAPID keys requires every device to subscribe again.

## ADR-031 AI runs on the server, with numbers from code only

**Context.** The brief asks for AI help (natural-language entry, receipts, categories, a monthly summary, a chat, anomaly and what-if explanations) without letting a model invent money figures or see more than it needs.
**Decision.** Every model call goes through `src/lib/ai/server.ts` (server-only): it checks, in order, that AI is configured, the user is signed in, the household and the role allow the feature, the user's switch (`profiles.ai_enabled`) is on, the per-user rate limits pass and the household is under its monthly token cap. Outputs use structured outputs (`messages.parse` with a Zod schema) and are validated again with Zod; refusals, truncation and schema failures become `ai_failed`, outages and API rate limits `ai_unavailable`. Amounts, dates, totals and percentages are always computed in code: entry and receipt proposals keep only amounts that appear in the user's text, dates are resolved and range-checked in code, anomalies and the what-if simulator are deterministic, and the model only writes words around preformatted facts. Any generated text is checked by `unverifiedNumbers`: if it contains a number that is not in the facts, it is rejected (the chat gets one repair attempt). Free text sent to the model is redacted (`redact.ts`: e-mails, links, ids, CPF/CNPJ, card and phone numbers, long digit runs) and only aggregates and short descriptions are sent. Nothing a user proposes is saved without a tap on Confirm.
**Consequences.** Answers are sometimes refused ("I couldn't answer that reliably") instead of shown with a wrong number. The app works fully with AI off or unconfigured; every AI screen explains why it is unavailable.

**Amendment (receipts, 2026-12).** A receipt can also be a PDF (NF-e/DANFE, e-mailed invoices, Pix proofs), sent to the model as a `document` block; the file is sniffed by its magic bytes (`%PDF-`) like the images, keeps the 5 MB limit and is attached to the entry as it is. The picker no longer forces the camera, so screenshots and photos from the library work too. The model may report the printed payment kind (`credit`, `debit`, `pix`, `cash`, `other`) and an account ref only when the receipt prints that bank or card name; the account is then resolved in code (`resolveReceiptAccount`): the named account unless it contradicts the payment kind, else the only usable account of the implied type (credit → the single credit card, cash → the single cash account), never a pick among several. Before the proposal is shown, the server looks (under RLS) for an expense with the same total within three days of the receipt date and returns it as `possibleDuplicate`, shown as a warning; nothing is blocked.

## ADR-032 Token usage is logged per household with a monthly cap

**Decision.** `ai_usage` keeps requests and input/output tokens per household, month (UTC) and feature. Members can read their household's rows; only the server writes them. Usage is recorded for every answered call, including unusable answers. `AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD` (default 500,000; `0` turns AI off) is checked before each call; the assistant page and AI settings show a usage meter. Per-user limits (10 per minute, 120 per hour) sit on top.
**Consequences.** A single call can go slightly over the cap (the check is before the call). Costs stay bounded per household regardless of how many members it has.

## ADR-033 The chat uses fixed, typed, read-only tools under RLS

**Decision.** The assistant can call only six tools (`spending_by_category`, `monthly_totals`, `search_transactions`, `budget_status`, `goals_status`, `account_balances`), declared with strict JSON schemas and validated again with Zod before running. Each tool runs the app's own queries with the user's RLS claims, so private entries of other members stay invisible, and returns preformatted amounts. There is no free-form SQL and no write tool. The loop is capped at 5 tool rounds; the conversation lives only in the page (nothing stored) and is limited to the last 12 turns.
**Consequences.** Questions outside these tools get "I can't see that" answers; adding a capability means adding a typed tool.

## ADR-034 Categories: learned map first, AI last

**Decision.** Choosing a category on a new entry (or changing it later) updates the household's `merchant_category_map`, like imports do; private entries and transfers are skipped. Category suggestions use, in order: the learned map, past entries for the same merchant, built-in keywords and, only then, the model (quick entry and the import review's "Suggest with AI" button, at most 50 lines per call). The proposal shows where the category came from.
**Consequences.** The model is called less over time; a wrong correction is learned too, until the user changes it again.

## ADR-035 Future-dated entries show as "Scheduled"

**Context.** Bills typed in ahead of time (rent dated the 15th) were hidden from the history, which only lists entries up to today, so they looked lost.
**Decision.** The transactions page shows a "Scheduled" section above the history with entries dated in the next 45 days, soonest first. Of an installment plan only the next installment shows. The home page has one "Coming up in the next 30 days" list that merges recurring occurrences, card bills and scheduled entries (card purchases only through their bill, so nothing counts twice). The history itself still stops at today; a date filter can reach further.
**Consequences.** The history and the balance stay about what already happened, and nothing typed in is invisible.

## ADR-036 Monthly rules that start on a month's last day stay on the last day

**Decision.** `occurrenceDate` and `private.recurrence_date` treat a monthly rule whose start date is the last day of its month as a month-end rule: every occurrence falls on the last day of its month (Nov 30, Dec 31, Feb 28). Other start days keep the same day of the month, clamped in short months. The rule form offers "Every month", "Every week", "Every year" and "Custom". Monthly rules ask for a due day: 1 to 28, or "End of month" (days after the 28th fall on a month's last day in some months, so they are not offered on their own). The due day sets the first due date, and editing that date updates the due day. A fixed day never starts on a month's last day (Feb 28 with "day 28" starts in March instead), so it cannot turn into a month-end rule by accident. No new column: the start date carries the meaning.
**Consequences.** A rule meant for "every 30th" that happens to start on Nov 30 or Apr 30 becomes a month-end rule; the form explains the month-end preset, and "Custom" or a non-month-end start keeps the old behavior.

## ADR-037 Live updates poll a small API route

**Context.** The couple wants to see an expense or income the other adds without reloading. Sessions are in httpOnly cookies and the browser never talks to Supabase (CSP `connect-src 'self'`), so Supabase Realtime would need the access token in JavaScript.
**Decision.** While the app is visible, `LiveUpdates` calls `GET /api/live?since=<cursor>` every 5 seconds (and right away when the app comes back to the foreground). The route reads, under RLS, expenses and income other members created after the cursor (with a 3-second overlap, deduplicated on the client, so slow commits are not missed), and returns a new cursor. New entries show a toast ("Ana added an expense") and refresh the page data. Hidden tabs do not poll.
**Consequences.** Updates arrive within about 5 seconds, not instantly. Each open app makes about 12 small requests a minute; tokens stay out of reach of scripts. Switching to Supabase Realtime later would need a short-lived, narrowly scoped token for the browser.

## ADR-038 Default categories use the language of the screen

**Decision.** `create_household` takes the UI locale (`p_locale`) and seeds categories and the first account in that language; without it, the profile's locale is used as before. A one-off migration renamed the English defaults (still unchanged) of households created by Portuguese-speaking users. Pull-to-refresh is only enabled in the installed app, where browsers have no gesture of their own.

## ADR-039 Debts can be registered directly

**Context.** The only way to say "Ana owes me 50" was to create an expense, open it, pick who paid and set a split, and a loan is not an expense at all.
**Decision.** `settlements` gets a `kind` column: `payment` (the default, settle up as before) or `debt` (`from_user_id` owes `to_user_id`). A debt row moves the balance the opposite way from a payment, so `memberBalances` and "Settle up" work unchanged on top of it. The Debts page (formerly "Splits") has a one-screen "Register a debt" form: who owes whom (relative to the person registering), amount, optional note, date defaults to today. The same RLS policies apply: a member registers debts they are part of, owners any.
**Consequences.** Debts registered this way never touch accounts, budgets or reports, which is right for loans and IOUs. A debt that is really a shared purchase should still be an expense with a split.

## ADR-040 Household wallet and who keeps up with the bills

**Context.** The owner wants their wallet added up with the other members' wallets, and to see whether each member pays their part of the bills or falls behind.
**Decision.** A `/wallet` page groups active account balances (from `account_balances`, so private entries count as amounts only) by owner: each member's personal accounts, plus the shared accounts. A monthly "bills" view counts household bills: non-private expenses paid from a shared account or split between members. Each bill is charged to `paid_by`; a split bill uses its shares, an unsplit one is shared equally by the owners and members (viewers only appear when a split names them). Settle-up payments in the month count as payments; debts registered directly (ADR-039) do not. The pure functions are in `src/features/wallet/wallet.ts`; the page also lists pending settle-ups from the split ledger (ADR-024). Nothing new is stored and no SQL changed: everything is read under the existing RLS.
**Consequences.** "Owes" in the monthly view is a comparison with an equal part, not a debt in the ledger: only split expenses create debts that can be settled. Private entries are left out so every member sees the same numbers.

## ADR-041 Launch splash and small celebrations

**Context.** The owner wants a splash screen and an app that feels more fun, without getting in the way of a finance tool.
**Decision.** A launch splash (`SplashScreen`, styles in `src/styles/delight.css`) plays once per browser session: the wallet logo draws itself, a coin drops in, the name and tagline rise, then it fades out on its own after about 1.5 seconds. It is pure CSS, so it never waits on JavaScript or data; a tap skips it. An inline script (`SPLASH_GATE`) hides it before the first paint when it already played in the session, and in automated browsers (`navigator.webdriver`) so e2e runs are unaffected. Smaller touches: the home greeting follows the time of day in the household time zone, a "month mood" chip on the month card is derived from the same numbers the card shows (`monthMood`), quick-entry toasts carry a short random cheer, income and settling up throw confetti (`celebrate()`), the balance ticks to its new value, buttons and the active tab give a small press/pop. Cheers and moods never contain numbers.
**Consequences.** Everything decorative turns off or becomes a plain fade under `prefers-reduced-motion`, is hidden from assistive technology, and ignores pointer events (the splash is the only overlay, and it hides itself even if JavaScript never loads).

## ADR-043 Debts are marked as paid with optional proof of payment

**Decision.** "Mark as paid" on a registered debt records a `payment` settlement with `settles_id` pointing at the debt (same household, same two people and direction, checked by `validate_settlement`). A debt shows "Paid on <date>" once its linked payments cover the amount. Any payment (mark as paid, settle up, or later from the history) can carry one proof of payment in `settlement_receipts`, stored in the private `attachments` bucket under `<household>/settlements/<settlement>/<file>`, with the same type sniffing and 10 MB limit as transaction receipts. Members see proofs; the two people, the author and owners can add or remove them (`private.can_manage_settlement`). Deleting a payment deletes its proof file.
**Consequences.** One proof per payment keeps the UI simple; a wrong file is fixed by deleting the payment and recording it again.

## ADR-042 Splash styles are inlined; iOS launch images; cold production builds

**Context.** After ADR-041 shipped, the installed iPhone app showed the splash markup unstyled (a giant logo above the home page). The production deployment served the previous build's CSS bundle: Vercel restores `.next/cache` between builds and the persistent Turbopack build cache (on by default since Next 16.3) reused stale CSS output. iOS also showed a blank screen while the installed app started, because no launch image was declared.
**Decision.** The splash styles live in `src/components/layout/splash-styles.ts` and are inlined in a `<style>` tag by the locale layout, so the splash is styled from the first paint and never depends on the CSS bundle; the SVG also carries its own size. `experimental.turbopackFileSystemCacheForBuild` is off, so production builds start cold. iOS launch images (`apple-touch-startup-image`) are generated by `pnpm splash` into `public/splash/`, light and dark, for each iPhone screen size in `src/lib/pwa/startup-screens.json`; they show the same logo and name as the in-app splash, in flat colors to keep each file small.
**Consequences.** Builds take a little longer. The launch images only apply to an app added to the home screen after this change (iOS reads them at install time), so existing installs need to be removed and added again. A new iPhone size needs a new line in the JSON and `pnpm splash`.

## ADR-044 Entries are marked as paid, in or outside the wallet

**Context.** Bills are typed in as expenses (often ahead of time) and the owner wants to say when one was actually paid, and to choose whether the payment comes out of the wallet balance, so the balance shows whether cash still covers the remaining bills.
**Decision.** `transactions.paid_on` (null = not marked) and `transactions.affects_balance` (default true). The entry page of an expense that is not on a credit card (card purchases are paid through the card bill) shows its payment status and "Mark as paid", which asks for the payment day and "Take it out of the wallet?". Yes: the entry counts in the chosen account's balance; a bill dated after the payment day moves to that day, so the balance drops now. No: `affects_balance = false`, so `account_balances` leaves it out, while spending reports, budgets and categories still count it. The sheet previews each account's balance before and after. A check keeps `affects_balance = false` only on paid entries; "Undo" clears both. Paid entries leave the "Scheduled" list. Both columns are tracked in the entry history.
**Consequences.** Existing entries are unmarked and count as before, so nothing changes until someone marks one. "Paid outside the wallet" is per entry, not per account.

## ADR-045 Bills of the month and cash before the next income

**Context.** The owner wants to know, before it happens, whether the cash in the accounts covers the bills until money comes in again, and to tick bills off as they get paid. The daily cron was also the only thing posting recurring entries, so a missed run left balances behind.
**Decision.** The home page posts due recurring occurrences when it loads (`run_due_recurring`, for roles that can create entries), as a catch-up for the cron. It shows the lowest cash point before the next expected income (`cashRunway`): starting from cash in non-card accounts, each bill is taken out on its due date (overdue ones today) up to the day before the next income, or the month's end when no income is coming; a red warning appears when it goes below zero. "To pay this month" gets a "Pay" button on scheduled and posted expenses that opens the ADR-044 sheet, and lists this month's posted bills as unpaid or paid (card purchases count as paid through the card bill).
**Consequences.** Only items in the home page's 31-day window are considered, so an income further out falls back to the month's end. Opening the home page can write (posting due entries), which is idempotent.

## ADR-046 Two-step verification (TOTP) with our own recovery codes

**Context.** Phase 8 asks for TOTP and recovery codes. Supabase Auth ships TOTP factors on every plan; its own recovery codes are experimental (`auth.mfa.recoveryCodes`, behind a client flag and a server setting) and not available on every hosted project yet. Face ID / Touch ID (passkeys) already proves possession of the device plus a biometric.
**Decision.** Settings → Security sets up an authenticator app with Supabase's `mfa.enroll`/`challengeAndVerify` (QR code plus setup key). Turning it on returns 10 one-time recovery codes (`xxxxx-xxxxx`, about 49 bits each), shown once and stored as SHA-256 hashes in `mfa_recovery_codes` (server-only table, like `rate_limits`). A session needs the second step when the user has a verified TOTP factor, the session is AAL1, and it was not opened with a passkey (`amr` method `passkey`). The rule lives in `src/lib/auth/mfa.ts` and is enforced by `getSessionState()`/`getCurrentUser()`, which every page, Server Action and route handler goes through: such a session counts as signed out for data and is sent to `/login/verify`. The same rule is a restrictive `require_mfa` RLS policy on every RLS table and `storage.objects` (`private.mfa_satisfied()`), so an AAL1 access token cannot read rows through the Data or Storage API either; an RLS test fails if a table misses it. A recovery code, at the second step, deletes the TOTP factors and the remaining codes (privileged connection) and lets the user in, who is then asked to set it up again. Turning it off or creating new codes needs a current app code. All code checks share a per-user and per-IP rate limit.
**Consequences.** Supabase-issued AAL1 tokens of users with TOTP stay valid for SECURITY DEFINER RPCs called directly through the Data API; the app never uses the Data API (ADR-004), so production should turn it off (docs/OPERATIONS.md). Losing both the phone and the recovery codes means a manual reset (delete the user's rows in `auth.mfa_factors`).

## ADR-047 Service worker built after `next build`, served as a static file

**Context.** Production logged `ERR_MODULE_NOT_FOUND: next/dist/server/config.js` on `/serwist/sw.js`. The Serwist route handler was prerendered, but whenever Vercel ran its function, Serwist's option validation loaded Next's config loader at import time, and that file is not traced into the serverless bundle.
**Decision.** `pnpm build` runs `next build && node scripts/build-sw.mjs`. The script calls the same `createSerwistRoute` with the same options in plain Node (where all of `node_modules` is available) and writes `public/serwist/sw.js` (+ source map, git-ignored). The URL stays `/serwist/sw.js`, so installed apps keep their registration; `next.config.ts` sends `Service-Worker-Allowed: /` and no-cache headers for it. `withSerwist` and the route are gone.
**Consequences.** No serverless function for the worker. `next build` alone (without the script) leaves the worker missing, so always build with `pnpm build`; the dev server never registers it.

## ADR-048 Net worth and investments tracked by hand

**Context.** The owner wants to follow investments and the household's total net worth over time, without paid market-data APIs or bank connections.
**Decision.** `investments` (name, kind, color, ownership like accounts) and `investment_entries` (a dated `value_minor`, plus `contributed_minor`: money put in, positive, or taken out, negative, since the previous update). An investment's value is its latest entry; invested = sum of contributions; gain = value − invested. Write access reuses `private.can_manage_account`: owners manage shared investments, each member only their own personal ones; every member sees all of them (as with balances on the household wallet). The `/wealth` page shows net worth = active accounts above zero + active investments − active accounts below zero (card bills, overdrafts), with the change since the end of last month and a 12-month chart sampled at each month's end (`account_balances` for each day, the latest investment entry on or before it). Months before the household's first entry, transaction or account are left out of the chart. Archived accounts and investments leave the net worth everywhere, including the history. Updating a value can carry a deposit or withdrawal; typing one suggests the new value (last ± amount). Investments are included in the JSON backup.
**Consequences.** Values are only as fresh as the last update; nothing is fetched automatically. Loans and other debts outside the accounts (financing, mortgages) are not tracked yet; debts between members (ADR-039) cancel out inside the household and are not counted.

## ADR-049 Streaks, monthly challenges, achievements and the weekly summary

**Context.** The owner wants the app to be more engaging, with free features only: a weekly summary push, logging streaks, monthly challenges ("30 days without delivery") and household achievements, in the tone of ADR-041.
**Decision.** Everything except the challenge choice is derived from existing data on read (`src/features/engagement/`).

- **Streak**: consecutive local days (household time zone, by `created_at`) on which the viewer logged an entry by hand (recurring posts do not count). A streak that reached yesterday stays alive until today ends. Shown as a chip in the home header and a card with the last seven days.
- **Challenges**: table `challenges` (household, month, kind, optional category or target), one of each kind per month. Kinds: `no_category` (no spending in a category and its subcategories from the day it was picked to the month's end), `spend_less` (spend less than last month), `no_spend_days` (N days without any expense; won as soon as reached) and `daily_log` (someone logs every day). Status and progress come from `evaluateChallenge`; nothing is stored when one is won or lost. Owners and members start and drop them (`transactions.create`, so no capability migration); viewers watch.
- **Achievements**: twelve badges computed from counts (entries, members, budgets, completed goals, settlements, challenges won, months closed with more income than spending, the viewer's best streak). The page shows locked ones with progress.
- **Celebrations**: newly unlocked badges and newly won challenges throw confetti and a toast. What a device has seen is kept per household in `localStorage`; the first visit only records, so existing households are not flooded.
- **Weekly summary**: the daily cron, on Mondays in each household's time zone, pushes last week's spending against the week before, the top category, the reader's streak and running challenges; once per user, household and week (`notification_log`). New preference `notification_preferences.weekly` (default on). Quiet households (no entries, streak or challenge) get nothing.
  **Consequences.** Everything is read under RLS, so another member's private entries do not count for the viewer (a private delivery does not break the challenge for others). Badges can relock if their data is deleted. Seeing a celebration on one device does not mark it seen on another.

## ADR-050 App lock: Face ID / Touch ID before the app opens on a device

**Context.** The installed app keeps its session, so whoever holds an unlocked phone sees the household's finances by tapping the icon. The owner wants Face ID before the app opens. Passkey sign-in (ADR-003) does not help here: it only replaces the email code when signing in, and using Supabase's passkey API to unlock would mint a fresh AAL1 session and break two-step verification (ADR-046).
**Decision.** An opt-in app lock per device (Configurações → Segurança → Bloqueio do app), verified on the server with `@simplewebauthn/server` and kept entirely in signed httpOnly cookies (HMAC-SHA256, key from `APP_LOCK_SECRET`, else derived with HKDF from `SUPABASE_SECRET_KEY` or `DATABASE_URL`), so there is no table and no migration:

- Turning it on registers a WebAuthn credential on the platform authenticator with user verification required; `bm_lock` stores its id, public key, the user id and the timeout (right away, 1, 5 or 15 minutes away; default 1).
- `bm_unlock` marks the session unlocked: bound to the user, the Supabase `session_id` and the credential, and valid for the timeout plus 60 s. While the app is visible the shell refreshes it every 30 s (`POST /api/app-lock/heartbeat`), so once the app has been closed or in the background longer than the timeout it runs out on its own.
- `getSessionState()` returns `locked` when `bm_lock` is for the signed-in user and there is no valid unlock. Like the two-step state, a locked session counts as signed out for every page, Server Action and route handler (`getCurrentUser()` is null); pages redirect to `/unlock`, which tries Face ID at once and offers a button.
- Back from the background after the timeout (10 s minimum), the shell covers the page with the same unlock panel instead of navigating, so a half-filled form survives; in the background it covers the screen so the app switcher snapshot shows no numbers. Unlocking goes through route handlers (`/api/app-lock/options`, `/api/app-lock/unlock`), not Server Actions, because an action that sets cookies re-renders the page underneath.
- The way out without Face ID is **Entrar de outro jeito**: it signs out, and every sign-out also removes the lock from the device. Signing back in takes the email code (and the app code when set up); the lock can then be turned on again.
  **Consequences.** The lock is per device and per browser (an installed iOS app has its own cookie jar). A lock cookie for another user is ignored; one that fails its signature (secret rotated) counts as locked with no usable credential, so that device must sign in again. After a server-side lock the app opens on the home page, not the page that was open. iOS saves the credential as a passkey for the site, so it may also show up in the login autofill list next to the sign-in passkey; picking it there fails and the user picks the other one.

## ADR-051 Month forecast on the home page

**Context.** The home hero showed two numbers for the month's end that did not match: "Previsão para o fim do mês" came from the Insights forecast (all accounts including card balances, plus the 90-day average variable net), while "Sobra" was cash minus what is left to pay plus what is left to receive. Neither explained itself, and the first counted card purchases twice (card balance, then card bill).
**Decision.** The hero line is now one forecast built from cash, shown as a line that opens (native `<details>`) into a small chart of cash day by day and the sum behind it (`monthForecast` in `src/features/home/month-forecast.ts`):

- Start: cash today (accounts that are not credit cards).
- Minus recurring bills and scheduled expenses, and card bills, due until the month's last day (overdue ones count today); plus income expected this month. These are the same items as "A pagar" and the income note, so forecast = Sobra − everyday spending.
- Minus everyday spending: the average per day of one-off expenses paid from non-card accounts that moved the balance (no recurring rule, no installment plan, `affects_balance`), over the last 90 days or since the first entry, times the days left after today. New SECURITY DEFINER function `public.variable_cash_spending(household, from, to)` (members only, range ≤ 800 days), so members' private entries count as amounts without exposing rows, like `daily_flows`. Card purchases are left out: they reach cash through next month's bill.
- The chart marks the lowest day and a dashed zero line when cash dips below zero; the panel links to Insights for the coming months.
  **Consequences.** Insights keeps its own six-month forecast with a band, so its end-of-month point can differ from the home number (it starts from all accounts and uses variable net, income included). Irregular income that is not a recurring rule or a scheduled entry is not counted, so the forecast leans low. The cash runway line (ADR-045) now also spends the everyday average day by day, so its lowest point matches the chart.

## ADR-052 Year in review ("Retrospectiva")

**Context.** In December the owner wanted a "Wrapped"-style look back at the year: where the money went, how much was kept, the best and worst months and the year's achievements.
**Decision.** A page `/recap?year=YYYY` built on read from existing data (`src/features/recap/`), no table and no migration.

- **Range**: Jan 1 to Dec 31 in the household's time zone, cut at today while the year runs (so future-dated entries are left out). Without `?year` it shows the running year, except in January, when it shows the year that just ended. Year links go back to the year of the first entry (at most four).
- **Numbers**: totals, months, the day with the most spending and days without spending come from `daily_flows`, and categories (rolled up to their top-level parent, archived ones included) from `category_totals`, so other members' private entries count in totals as on the insights page. The biggest single expense, the entry count, completed goals and the viewer's own best logging streak inside the year are read under RLS. Challenges won and achievements come from `loadEngagement` (ADR-049). The comparison is against the same period of the year before. The running month is never the "best month".
- **Cards**: up to seven story cards (intro, money in and out, top categories, month by month, moments, habits and achievements, a one-line verdict). Cards without data are skipped. They move by tapping the right or left part, swiping, the arrow keys, the step bar or the buttons below; nothing advances on its own, so each card can be read at its own pace. Card gradients are tokens in `theme.css` (`--recap-*`) dark enough for white text in both themes. Reduced motion turns the entrance animation and the confetti off; automated browsers get no confetti.
- **Entry points**: a link under More, and a home banner in December (running year) and January (last year) when the last months have entries.
  **Consequences.** Nothing is stored, so the recap changes if past entries are edited. The verdict ("persona") is a simple rule: under 60 days of history is a start, 20% or more of income kept is a saver, anything kept is steady, otherwise a year of adjustments.

## ADR-053 Installment purchases page computed from the existing installments

**Context.** The owner wants to see, for each installment purchase (compra parcelada), how much is still owed and when it ends. Installments already exist: `installment_plans` plus one `transactions` row per installment (`installment_plan_id`, `installment_number`), and card bills are derived from `transactions.invoice_month` (ADR-019).
**Decision.** A read-only page `/installments` ("Compras parceladas", under Mais) computes everything on read from the installments the caller can see under RLS (`src/features/installments`), so there is no new table or migration. An installment counts as paid when it was marked as paid (`paid_on`); on a credit card, once the due date of its bill has passed; on any other account, on its own day (it already left the balance). The page shows what is left in total, what falls in this and next month, the load month by month until the last installment (with the purchases that end in each month), each active purchase with its progress and end month, and purchases paid off in the last six months. The installment badge on an entry links to the page.
**Consequences.** A card bill paid before its due date still shows its installments as pending until the due date passes. Other members' private purchases stay out, like everywhere else. Installments deleted one by one leave the plan's count as it was but drop out of the sums.

## ADR-054 Discreet mode hides amounts in the page, not in the formatter

**Context.** The owner wants one tap to hide every amount when the app is open near other people. Amounts are formatted with `formatMoney` in about 90 places, many in Server Components and many inside translated sentences ("Guarde R$ 500 por mês…"), so threading a flag through every call site (or reading a cookie in the formatter) would be invasive and easy to miss in new screens.
**Decision.** An eye button (home header and _Mais_ on phones, sidebar on desktop) toggles the mode; the choice is kept per device in `localStorage` (`byemoney-discreet`). A small self-contained script (`src/features/discreet/runtime.ts`), inlined at the top of `<body>`, builds a regex from the symbols `Intl` gives the household currencies in the page language, and a `MutationObserver` rescans text as the page changes, so amounts are hidden before the first paint and in content added later (toasts, live updates, count-up animations):

- With the CSS Custom Highlight API each amount becomes a range in the `discreet` highlight, painted as a solid bar by `::highlight(discreet)`. The DOM is untouched, so React hydration is not affected and only the amount is hidden, not the sentence around it.
- Without it, and for SVG chart labels (where highlights and CSS blur are unreliable), the parent element gets `data-money` and CSS blurs it (SVG labels are hidden).
- `data-discreet-ignore` opts an element out; the quick-entry amount being typed uses it.
  **Consequences.** Text inputs (edit forms) still show their values. Push notifications and emails are not affected. The bars keep the width of the amount, so the number of digits can be guessed. Any new currency added to `CURRENCIES` is picked up automatically.

## ADR-055 Subscriptions detected from entries, with price rise alerts

**Context.** The owner wants the app to find expenses that repeat every month (streaming, apps), show what they cost per month and per year, and warn when one gets more expensive. There is no bank connection, so the only source is the entries people log or import.
**Decision.** Subscriptions are derived on read (`src/features/subscriptions/detect.ts`), nothing is stored about them:

- Expense entries of the last 13 months, read as the viewer (RLS, so other members' private entries never show up), minus installment purchases, are grouped by the merchant key of their description (`merchantKey`, the same normalisation the statement import uses), or by recurring rule when there is no description.
- A group is a subscription when its latest charges came 20 to 70 days apart (a month, or two when one month was not logged) at least three times, or twice when a monthly recurring rule posted them, and the price stayed within 5% in at least half of the steps. That keeps a price rise from hiding a subscription, while a supermarket visited monthly at varying amounts does not count. The 5% tolerance also absorbs foreign currency card charges.
- Active means charged in the last 45 days; older ones are listed as stopped (probably cancelled) for 180 days. The total per month is the sum of the latest price of active ones; per year is twelve times that.
- A price rise is the latest step up of more than 5%. `/subscriptions` shows it as a badge for 60 days, with the charge history. The daily cron pushes it once per user, subscription and rise (`notification_log`), when the higher charge is at most 14 days old; preference `notification_preferences.subscriptions` (default on).
- "Not a subscription" hides one for the user who taps it only (`subscription_dismissals`, own rows only, with the `require_mfa` policy): it leaves their list, totals and alerts and can be shown again.
  **Consequences.** Detection depends on consistent descriptions: "Netflix" and "Netflix mensal" are two groups. Entries without a description and not posted by a rule are never detected. Yearly subscriptions are not detected. Rent or other fixed monthly bills can show up; they can be hidden.

## ADR-056 Bank sync through Open Finance with each member's own Meu Pluggy

**Context.** Entries should arrive from the bank on their own. Brazilian aggregators charge companies from about R$ 1,500–2,500 a month, but Pluggy's Meu Pluggy is free for personal use: up to 5 banks per person, only accounts under the holder's own CPF, refreshed once a day, with the holder's own Client ID/Secret and one item id per bank.
**Decision.** Bank sync is per member, never per household: `bank_connections` keeps each member's Client ID, the Client Secret encrypted with AES-256-GCM (`BANK_SYNC_KEY`, base64 of 32 bytes; the feature is hidden without it) and item ids; RLS shows a connection and its `bank_account_links` only to their owner, and a link may feed only a shared account or the member's own personal account (viewers cannot link). Saving checks the keys and every item id with Pluggy first. Bank lines go through the same path as statement files (`src/features/import/core.ts`): "Fetch from the bank" on the import screen reads the linked account since its last sync (60 days the first time, 7 days of overlap) and shows the usual review; the daily cron imports, for members who turned it on, only the lines marked "new" with their suggested categories, running as that member under RLS. Lines are signed by Pluggy's DEBIT/CREDIT type, pending and future-dated lines are skipped, installments get "(n/total)", and `external_id` is the bank's Open Finance `providerId` when there is one (Pluggy ids change when card bills close), else the Pluggy id; the ±3-day duplicate check catches re-created lines. Batches use `source = 'bank'`, so undo works as for files.
**Consequences.** Each member sets up their own Pluggy account; the authorization lasts a year and is renewed in Pluggy, not in the app. Rotating `BANK_SYNC_KEY` makes members re-enter their secret. Serving people outside the household would need Pluggy's paid plan.

## ADR-057 Running tabs: purchases noted on one expense

**Context.** The owner buys bread on credit at the bakery and pays the whole amount at the end of the month. Until now they kept one expense and retyped its amount after every purchase, without seeing what made up the total.
**Decision.** A running tab ("conta acumulada") is an ordinary expense with purchases in `transaction_items` (amount, day, optional note, author). Triggers keep the entry's `amount_minor` equal to the sum of its items, refuse to type the amount in, split it, turn it into another kind of entry, or remove its last purchase; items go only on live, unsplit expenses that are not installments, and follow the entry's RLS (visible with it, changed by whoever may edit it, plus `require_mfa`). Because the total lives on the entry, reports, budgets, the month's bills, the forecast and "mark as paid" (ADR-044) need no change. The entry's date is the pay day (month end by default), so the total sits in the bills of the month until it is paid. A page `/tabs` (under Mais) lists open tabs with "Note a purchase" and "Pay", and tabs paid in the last 45 days with "Start next month's", which opens a new tab with the same name, account and category. Open tabs also appear on the home page with a "+" that notes a purchase in a sheet. The entry page shows the purchases, or offers to turn an unpaid expense into a tab (its amount so far becomes the first purchase). A paid tab takes no new purchases.
**Consequences.** Each purchase changes the entry's amount, so its history logs one change per purchase. The tab counts in budgets and reports on its pay day, not on each purchase's day. A tab is one entry per month: "Start next month's" is manual, not a recurring rule.

## ADR-058 Voice commands: in-app dictation and a Siri Shortcut with a personal key

**Context.** The owner wants to say "ei Júnior, padaria 30" (assistant name customizable, ByeMoney by default) and also fix a running amount ("editar padaria para 30") without opening forms. A web app cannot listen for a wake word in the background, and on iOS a Shortcut that opens a URL lands in Safari, whose cookies are not the installed app's, so a deep link alone would often hit the login page.
**Decision.** Two paths, one parser. (1) In the quick entry sheet a microphone button uses the browser's speech recognition (`SpeechRecognition`/`webkitSpeechRecognition`, pt-BR or en-US; the audio goes to Apple/Google, never to us) and sends the phrase through the existing natural-language entry (ADR-031). `Permissions-Policy` now allows `microphone=(self)`. Deep links `?text=…` and `?voice=1` open the sheet with that text or listening. (2) For Siri, each member can create one personal key per household (`voice_tokens`, only the SHA-256 hash is stored; RLS shows and deletes only one's own) and a Shortcut posts the dictated text to `POST /api/voice` with `Authorization: Bearer <key>`. The route finds the key without RLS, then runs everything as that member under RLS with claims `aal: aal2` (the key can only be created from a fully signed-in session, like a passkey counts as two-step) and the usual AI checks (switch, rate limits, monthly cap). It answers one sentence as plain text with status 200 so Shortcuts can speak it (`?format=json` returns real codes); it saves right away because Siri has no confirm step, and the spoken answer says what was saved. The entry model gained `action`: `add`, `set` ("editar padaria para 30") or `increase` ("soma 5 na padaria"); edits pick the latest entry of the same type whose description matches (last 120 days, not split, not an installment, and only one's own unless the role may edit any), and apply only if the amount is still the one shown. Without a match an edit becomes a new entry. The assistant name lives in `profiles.assistant_name` and is stripped from the start of a phrase ("ei Júnior,"), also when speech splits it ("bye money").
**Consequences.** Anyone holding a key can add and edit entries as that member until it is replaced or turned off in Settings → Voice commands; the app lock (ADR-050) does not apply to it, the phone's own lock does. Voice needs AI on. On a running tab (ADR-057) "set" or "increase" notes the difference as a new purchase; a tab cannot go down by voice.

**Amendment (running tabs).** A plain "padaria 30" (action `add`, expense) first looks for an open running tab (ADR-057) whose name matches and that the member may edit, soonest due first; if there is one, the amount is noted on it as a purchase on the spoken day (never after today) instead of creating an entry. The app shows "Note on the tab?" with "Add as new" as the way out; Siri notes it and says the new total. Without a matching open tab nothing changes.

**Amendment (without AI).** Production ran without `ANTHROPIC_API_KEY`, so every voice command answered "AI unavailable". Short notes are now read by a plain parser (`src/features/ai/local-entry.ts`: amount, add/set/increase verbs, income words, today/yesterday, the rest as the description) whenever AI is not configured, turned off, over its cap, down or does not understand; the result goes through the same `resolveEntry` checks and local category hints. The quick entry box and microphone show without AI; only receipt reading needs it. The Shortcut steps now suggest a common-word name in Siri's own language ("Log expense" / "Anotar gasto"), since Siri does not match proper names like the assistant's, plus Back Tap and the Action button.

## ADR-059 Expected income waits for "Did you receive it?"

**Context.** A recurring income (salary) or an income typed in with a future date counted in the balance as soon as its day came, even when the money had not arrived. The owner wanted to be asked on the day, by notification and in the app, whether it arrived, to attach the proof, and to keep it out of the balance until then.
**Decision.** `transactions.awaiting_receipt` (income only, by a check). It is set by a trigger when an income is saved with a future date, and by `generate_recurring` for occurrences of income rules with `recurring_rules.confirm_receipt` (default on, a switch "Ask if I received it" in the rule form), except occurrences dated on or before the day the rule was created (catching up on the past, already received). Existing future-dated income was marked on migration. `account_balances` leaves waiting income out of today's balance but keeps it in the committed balance; the home page counts it in "to receive" (from today when its day has passed) through the "Scheduled" query, which now also returns waiting income whose day has come. On its day the home page shows "Did you receive it?" with "Received" and "Not yet" ("Not yet" hides it on that device until tomorrow), the entry page shows the question with "Yes, I received it" and "Won't receive it" (soft delete), and the list marks it "To confirm". "Yes" opens a sheet with the day it arrived (the expected day by default, never after today), the amount that came in, the account and an optional proof, stored as an ordinary entry attachment; confirming moves the entry to that day, account and amount and clears the flag (a toast offers Undo, which only sets the flag again). The daily cron pushes "Did you receive …?" to the entry's author (new preference `incomes`) once from its day and once more three days later, opening the entry with the sheet (`?receive=1`). The flag is tracked in the entry history.
**Consequences.** Spending and income reports (`daily_flows`, insights, export) still count a waiting income on its date, as expected income; only balances wait. A bank import of the same salary does not confirm it yet (possible follow-up). Turning the switch off on a rule only affects occurrences posted later.

**Amendment (2026-12-07).** An income typed in for today, or posted when its rule was created that same day, counted at once, so one that had not arrived stayed in the balance with no way back. The entry page of an income that counts now offers "Not received yet", which puts it back to waiting. A rule created on the day of an occurrence asks for that occurrence too (only earlier days count as received). Waiting income dated up to today is also left out of `daily_flows` (month income, charts, recap, assistant) and `category_totals`; waiting income after today still feeds the forecast.

## ADR-060 Household notices: a note to one member or to everyone

**Context.** The owner wants to remind the people they live with of things ("pay the power bill today") from inside the app, either to one person or to the whole household, and have it reach their phone. Production runs without AI, so nothing here may depend on it.
**Decision.** Table `household_notices`, one row per recipient; rows sent together share `batch_id` and `to_all`. Writes go through RLS, not a SECURITY DEFINER function: the insert policy requires the caller to be a member and the recipient to be another member of the same household, and a trigger stamps `sender_id`, `created_at`, a null `read_at` and the trimmed text (1–500 characters). Only the sender and the recipient see a row; only the recipient may update it, and only `read_at` (column grant); either may delete it (the recipient clears it from their list, the sender "unsends" the whole batch). `require_mfa` applies. Any role may send, viewers included, since a notice changes no money. The server action fans out to the chosen member or to everyone else, is idempotent by the client-generated batch id, is rate limited (30 sends an hour per user) and pushes through `notify` with a new preference `notification_preferences.notices` (on by default). The `/notices` page (under Mais, the sidebar and a megaphone with the unread count on the home header) has the composer (member chips plus "Everyone", three plain text suggestions), received notices (opening the page marks them read) and sent ones with who has seen them. The home page shows unread notices with "Got it" and "Reply"; the household member list links to a notice for each member. `/api/live` also returns notices sent to the reader, so an open app shows a toast within seconds.
**Consequences.** A member without notifications on still sees the notice on the home page; the sender is told so. Notices of a member who leaves stay in the database but are hidden from them (RLS needs membership). There are no threads or attachments; "Reply" just opens the composer on the sender.
**Amendment (remind if not seen).** The composer has a "Remind if not seen" switch. When on, each row gets `remind_at` (the caller only asks; the insert trigger sets it to four hours after sending, and neither it nor `reminded_at` is in the UPDATE grant). A sweep (`sendNoticeReminders`) claims due rows that are still unread (`reminded_at = now()`, `FOR UPDATE SKIP LOCKED`, so overlapping runs never remind twice), skips recipients who left the household, and pushes "Reminder: notice from …" once per batch to the rest (`notify` key `notice-reminder:<batch>`, same `notices` preference). Vercel Hobby crons run once a day, so `/api/cron/notices` (CRON_SECRET, GET or POST) is called every 15 minutes by Supabase pg_cron + pg_net with the secret in Vault (docs/OPERATIONS.md); as fallbacks the daily cron sweeps everything and `/api/live` sweeps the caller's household on about one poll a minute (after the response). Unsending deletes the rows, so no reminder follows. The sent list shows "Reminder at 15:30 if not seen", then "Reminder sent".

**Amendment (2026-12-07).** An income typed in for today, or posted when its rule was created that same day, counted at once, so one that had not arrived stayed in the balance with no way back. The entry page of an income that counts now offers "Not received yet", which puts it back to waiting. A rule created on the day of an occurrence asks for that occurrence too (only earlier days count as received). Waiting income dated up to today is also left out of `daily_flows` (month income, charts, recap, assistant) and `category_totals`; waiting income after today still feeds the forecast.

**Amendment (reminder time).** The sender picks when the reminder goes out: in 30 minutes, 1, 2 or 4 hours (default), tomorrow at 08:00 or a chosen date and time. Times of day are read on the household clock (Postgres converts `timestamp at time zone`), a chosen time sooner than 15 minutes or later than 7 days is refused (`invalid_reminder_time`), and the insert trigger now keeps the caller's `remind_at` but clamps it to that range. The sweep still runs every 15 minutes, so a reminder can arrive up to 15 minutes late. The sent list says "Reminder at 15:30", "Reminder tomorrow at 08:00" or the weekday.

## ADR-061 Scheduled bills wait for "Did you pay it?"

**Context.** After ADR-059 the owner asked for the same flow on bills and "for everything": a bill typed in ahead of time or posted by a recurring rule left the balance on its due day even when it had not been paid, so balances, summaries and reports were wrong until it was.
**Decision.** `transactions.awaiting_receipt` now means "scheduled, not confirmed yet" for income and expenses (check `transactions_awaiting_confirmation`: never on transfers or paid entries). The trigger `private.set_awaiting_receipt` sets it when an entry is saved with a future date and clears it on transfers, paid entries, card purchases and installments (they are settled through the card bill, ADR-019). `generate_recurring` posts waiting occurrences for income rules and for expense rules that do not use a credit card, under the same `confirm_receipt` switch ("Ask if I paid it" in the rule form). Future unpaid expenses not on a card were marked on migration; past ones were left as they are. A waiting bill is out of the balance (`account_balances`), of spending (`daily_flows` up to today, `category_totals`), of the month's posted bills and of the "Black months" achievement, but stays in the committed balance and the forecast. On its day the home card "Confirm what came due" lists income and bills together; a bill opens the "Mark as paid" sheet, which now also takes the amount paid (not for running tabs, whose amount is the sum of purchases) and an optional proof stored as an entry attachment. The entry page asks "Did you pay it?"; an unpaid bill that already counts offers "I haven't paid yet", which puts it back to waiting, and undoing a payment puts a scheduled or recurring bill back to waiting while one typed in that day counts again. The daily cron pushes "Did you pay …?" on the day and three days later (new preference `payments`), opening the sheet (`?pay=1`).
**Consequences.** Entries typed on the spot still count at once. Bank imports do not confirm a waiting bill yet (possible follow-up). Card bills are not asked about; their purchases are.

## ADR-062 Quick entry asks how an expense is paid

**Context.** The owner wanted the entry form to say clearly whether an expense is paid once, in installments (and how many), as a subscription or as a repeating bill, and on which day. Installments were hidden under "More details" and only offered on credit cards; repeating was a "Repeat" select in the same place; subscriptions were only ever guessed from past entries (ADR-055).
**Decision.** Quick entry shows a segmented control under the amount: One-off / Installments / Subscription / Recurring for expenses, Once / Recurring for income and transfers. Each option reveals only its fields: number of installments and the first installment's date; the billing day; or the repeat frequency and the first due date. The date pill is shown only for one-off entries; a one-off dated later says it waits for confirmation (ADR-061). A subscription is a monthly rule with the new `recurring_rules.is_subscription` flag (also a switch in the rule form), and Subscriptions lists its entries from the first charge instead of waiting for two or three. Installments can now be typed in on any account (a carnê or boleto parcelado); off a card, `set_awaiting_receipt` no longer exempts installments, so each future one waits for "Did you pay it?" and the Installment purchases page counts it as paid only once confirmed. Card installments still never wait. No AI is involved.
**Consequences.** A subscription whose first charge is in the future shows on Subscriptions once that charge is posted. Annual subscriptions are typed in as Recurring, every year (they are not detected as subscriptions).

## ADR-063 Linked accounts follow the bank balance, synced hourly and on open

**Context.** With bank sync on, members want the app to match the bank without doing anything: the account balance should be the bank's, card spending should show up, and new purchases should arrive soon, not once a day. Balances are computed from entries (initial balance + entries), and Vercel Hobby runs crons once a day.
**Decision.** Each sync also reads the linked Pluggy account (`GET /accounts/{id}`) and calls `public.apply_bank_balance(link, balance, limit)`, which moves the ByeMoney account's `initial_balance_minor` by the difference so that, for checking/savings/cash, today's balance equals the bank balance, and for cards the committed balance (future installments included) equals minus the used limit (credit limit − available limit, else Pluggy's balance, which Open Finance reports as the used limit); the card limit follows the bank. The RPC is SECURITY DEFINER because a member may feed a shared account they cannot edit: it requires the caller to own the link and to be allowed to link that account (ADR-013), and stores the last value in `bank_account_links.bank_balance_minor/_at`. Entries stay the history; the initial balance absorbs whatever the app is missing, so insights and budgets are untouched. Sync runs (all connections; lines only when "Import automatically" is on): daily cron, hourly `/api/cron/bank` from Supabase pg_cron, and on opening the app (`/api/live`, first poll and about once a minute, after answering, claiming the slot when the last sync is over 30 minutes old). "Fetch from the bank" applies the balance and saving the reviewed lines re-applies it so they are not counted twice; Settings → Bank has "Sync now" and shows the bank balance. Automatically imported entries are batches named "Open Finance (auto) · …" and the live updates toast them to their owner as "New expense from your bank".
**Consequences.** The data is only as fresh as Pluggy's: Meu Pluggy refreshes the bank about once a day, so a purchase shows up within hours, not instantly; asking Pluggy to refresh an item more often needs a paid plan and counts against Open Finance monthly limits. A wrong or missing entry no longer shows as a balance gap; the initial balance of a linked account changes on every sync, so editing it by hand only lasts until the next one.

## ADR-064 Security review: RPC functions check the second step, push endpoints are allow-listed

**Context.** A security review (2026-12-17) found that the `require_mfa` policy (ADR-046) does not cover SECURITY DEFINER functions, which bypass RLS. With the Supabase Data API on, a token that still owes the authenticator code (someone with the email code but not the phone) could call `/rest/v1/rpc/create_invite` for the victim's household, accept the invite from another account and read the household as a member, or read balances and totals through `account_balances`, `category_totals`, `daily_flows` and the like. Separately, `save_push_subscription` accepted any `https://` URL, and the server POSTs to saved endpoints, so a user could make the server send requests to hosts of their choosing (SSRF). The server jobs that read a member's data for notifications used claims without `aal`, so members with two-step verification got empty bill, weekly and subscription notifications.
**Decision.** `private.require_user()` also requires `private.mfa_satisfied()`, and every public RPC that did not call it does now (the read functions above and `run_due_recurring`); `apply_bank_balance` already checked. Push endpoints must be on the browsers' push services (FCM, Apple, Mozilla, Windows), checked in the Zod schema and in `private.is_push_endpoint` inside the RPC. Notification jobs use `aal2` claims, like the bank sync and voice keys. `safeNextPath` also refuses backslashes and control characters. Turning off the Data API (docs/OPERATIONS.md) stays recommended: the app never uses it.
**Consequences.** Any new public RPC must call `private.require_user()` (or `require_capability`) so the second-step rule holds; `supabase/tests/rls/mfa.test.sql` covers the invite and read paths. A browser whose push service is not in the list cannot turn notifications on until it is added in both places.

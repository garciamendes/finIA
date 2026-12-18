# Operations

## Free-tier constraints

| Service                    | Limit that affects us                                                               | Mitigation                                                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Supabase Free              | Projects **pause after ~7 days without activity**; 500 MB DB; 1 GB storage; 50k MAU | The daily recurring cron touches the DB (keeps it awake). Receipt images will be compressed client-side (Phase 3). If paused: Dashboard → Restore.                             |
| Supabase Auth default SMTP | A few emails/hour, team members only                                                | Use Resend custom SMTP (docs/SETUP.md §2).                                                                                                                                     |
| Resend Free                | 3,000 emails/month, 100/day                                                         | Only login codes are emailed (invites are links).                                                                                                                              |
| Anthropic API              | Paid per token; no free tier                                                        | Haiku by default, per-household monthly token cap, per-user rate limits, a spend limit in the Anthropic console.                                                               |
| Vercel Hobby               | Cron jobs run at most once per day; 10 s default function duration                  | Recurring generation is idempotent and daily; it also runs when a rule is created or resumed. Notice reminders run every 15 minutes from Supabase pg_cron instead (see below). |

## Passkeys (Face ID / Touch ID)

- The WebAuthn **RP ID is the domain**. Passkeys registered on `byemoney.example.com` do not work on any other host (including `*.vercel.app` previews or `localhost`). **Changing the production domain invalidates every passkey**; users then sign in with an email code and register a new one. Email-code login can never be disabled (it is the recovery path).
- Supabase passkeys are beta. The integration is isolated in `src/lib/auth/passkeys.ts` (ADR-003). After upgrading `@supabase/supabase-js`, run `pnpm test:e2e` (it exercises registration and login with a virtual authenticator).
- Server challenges expire after 5 minutes. The UI prefetches and refreshes them, so a tap always has a fresh one.

### Turning passkeys on in a Supabase project

Dashboard → **Authentication → Passkeys** (`/dashboard/project/<ref>/auth/passkeys`): turn on **Enable Passkey authentication**, then set **Relying Party Display Name** `ByeMoney`, **Relying Party ID** to the bare host (`byemoney-app.vercel.app`, or the custom domain once there is one) and **Relying Party Origins** to the full URL (`https://byemoney-app.vercel.app`). Pick the RP ID before anyone registers: changing it later makes every passkey unusable. Then register Face ID from Configurações → Segurança. Without the dashboard, the same fields are `passkey_enabled` and `webauthn_rp_*` on the Management API (`PATCH /v1/projects/<ref>/config/auth`), or `auth.passkey` / `auth.webauthn` in `supabase/config.jsonc` with `pnpm supabase config push`.

### Manual test on iPhone (Safari and installed PWA)

Prereq: production (or a staging project) on the final custom domain over HTTPS.

1. **Safari**: open `https://<domain>/pt-BR/login`, enter your email, type the 6-digit code from the email.
2. The "Usar Face ID da próxima vez?" screen appears. Tap **Usar Face ID / Touch ID**, confirm with Face ID. Expect the toast "Pronto!" and the home screen.
3. Mais → Sair. On the login screen, **Entrar com Face ID / Touch ID** is now the primary button. Tap it: the iOS passkey sheet appears, Face ID, you land on Início.
4. Also tap the email field: iOS should offer the passkey in the QuickType bar (conditional UI). Choosing it signs you in.
5. **Installed PWA**: Share → Adicionar à Tela de Início. Open the app from the home screen (it runs standalone, without Safari UI). Repeat steps 3–4. Passkeys are shared with Safari via iCloud Keychain.
6. Configurações → Segurança: the passkey is listed (name "iPhone", created date, last used). Rename it, then delete it; the email code row stays.
7. Airplane mode → open the installed app → navigate: you should see "Você está offline".

Known iOS quirks to watch:

- WebAuthn must start in the tap handler. If the sheet does not appear on the first tap after the screen sat idle for > 5 minutes, tap again (a fresh challenge is fetched in the background).
- iOS standalone PWAs keep their own cookie jar separate from Safari: you sign in once inside the installed app.
- `prefers-color-scheme` follows the system; the theme saved in the profile overrides it after login.

### Manual test: import, export and push (Phase 6)

1. **Import**: Mais → Importar extrato. Pick an account and a CSV or OFX from your bank (samples: `e2e/fixtures/statement.csv` and `statement.ofx`). Check the column guess, then the review: categories are suggested, lines already in the account are greyed out, and "Possível duplicado" lines start unchecked. Import, then undo it from "Importações recentes".
2. **Export**: Configurações → Exportar dados → Baixar CSV. Open it in Excel/Numbers (pt-BR uses `;` and decimal comma). Owners also get "Baixar backup" (JSON). Both show up in the activity log.
3. **Push on iPhone**: needs the production domain with VAPID keys set. Install the PWA (Share → Adicionar à Tela de Início), open it from the Home Screen, Configurações → Notificações → Ativar notificações, allow, then "Enviar um teste". The notification should arrive with the app closed; tapping it opens the app. In Safari (not installed) the screen explains that installing is required.
4. Turn "Alertas de orçamento" off, add an expense that crosses 80% of a budget from another member's account: no notification. Turn it on again and cross 100%: one notification.

### Manual test: AI (Phase 7)

Needs `ANTHROPIC_API_KEY` in the environment. Configurações → IA shows the switch and this month's usage.

1. **Natural-language entry**: tap Adicionar, type "gastei 45 na padaria ontem" in "Descreva ou fotografe um recibo" and tap "Preencher com IA". Check amount, date (yesterday), category and account on the proposal, then tap Salvar. Repeat with "padaria 12": the category should say "Pelas suas escolhas anteriores".
2. **Receipt on iPhone**: in the installed PWA, tap the camera icon and photograph a receipt (HEIC works: the photo is converted to JPEG on the device). Check total, date and items, and the warning when the items do not add up to the total. Save and open the entry: the receipt is attached. Then tap the camera icon again and pick "Fototeca" (a screenshot works) or "Escolher arquivo" with an NF-e PDF: the account follows "Crédito no recibo" when there is a single card, and reading the same receipt again shows "Talvez já esteja lançado".
3. **Import**: import a statement with unknown merchants; on the review step tap "Sugerir categorias com IA" and check the "Sugerida pela IA" label.
4. **Assistant** (Mais → Assistente): use the suggestions and ask about spending, budgets and goals. Numbers must match the rest of the app. Other members' private entries never show up.
5. **Summary, anomalies, what-if**: tap "Escrever resumo com IA", tap "Explicar com IA" on an anomaly and change "Guardar a mais por mês": the what-if numbers change without AI.
6. **Off switch**: Configurações → IA → turn "Usar recursos de IA" off. The assistant shows a notice and the AI box disappears from Adicionar. With a low `AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD`, the limit notice appears.

## App lock (ADR-050)

- Opt-in per device in Configurações → Segurança → **Bloqueio do app**. Nothing to configure in Supabase or Vercel: the cookies are signed with `APP_LOCK_SECRET` when set, otherwise with a key derived from `SUPABASE_SECRET_KEY` / `DATABASE_URL`. Changing that secret (or the DB password, when it is the source) locks every device that had the lock on; their users tap **Entrar de outro jeito** and sign in again.
- Uses the app's own host as the WebAuthn RP ID, so a lock set up on one domain does not carry over to another; turning it off and on again fixes it.
- Manual test on iPhone (installed app): Segurança → Ativar bloqueio → Face ID. Close the app from the switcher, wait past the chosen time, open it: the lock screen asks for Face ID before anything shows. Send the app to the background with the "Sempre que voltar ao app" option and come back after 10 s: the page is covered until Face ID passes. In the app switcher the app shows a blank screen.

## Bank sync (ADR-056)

1. Vercel env (Production, server-only): `BANK_SYNC_KEY` from `openssl rand -base64 32`, then redeploy. Without it the "Bank (Open Finance)" settings page says it is not set up and nothing calls Pluggy.
2. Apply migrations `20261206000724_bank_sync` and `20261206000731_bank_sync_rls` (`pnpm db:push`).
3. Each member: Settings → Bank (Open Finance) and follow the steps (Meu Pluggy, Pluggy dashboard application, MeuPluggy connector in Demo, item ids). Syncs import new lines for members who turned on "Import automatically" and always make linked accounts follow the bank balance (ADR-063).
4. Hourly sync (ADR-063): apply migrations `20261216233928_bank_balance` and `20261216233929_bank_balance_rls`, then, with the vault secret from "Notice reminders" below already created, schedule `/api/cron/bank` in the Supabase SQL editor:

```sql
select cron.schedule('bank-sync', '7 * * * *', $$
  select net.http_post(
    url := 'https://byemoney-app.vercel.app/api/cron/bank',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'byemoney_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);
```

Without it, banks still sync daily (`/api/cron/recurring`) and whenever a member opens the app. 4. Keep `BANK_SYNC_KEY` stable: a new key makes every member re-enter their Client Secret.

## Voice commands (ADR-058)

1. Apply migrations `20261207010001_voice_commands` and `20261207010004_voice_commands_rls` (`pnpm db:push`). No new env vars; `NEXT_PUBLIC_SITE_URL` is the URL shown for the Siri Shortcut.
2. Each member: Settings → Voice commands, pick the assistant's name, create a key and build the Shortcut (steps on that page). "Turn shortcut off" deletes the key at once.

## Notice reminders every 15 minutes (ADR-060)

"Remind if not seen" sends one more push four hours after a notice to whoever has not opened it. Vercel Hobby runs crons only once a day, so the sweep at `/api/cron/notices` is called by Supabase's own scheduler. One-time setup in the Supabase SQL editor of the production project (replace `<CRON_SECRET>` with the value set in Vercel):

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('<CRON_SECRET>', 'byemoney_cron_secret');
select cron.schedule('notice-reminders', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://byemoney-app.vercel.app/api/cron/notices',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'byemoney_cron_secret')
    ),
    body := '{}'::jsonb
  );
$$);
```

Check it with `select * from cron.job_run_details order by start_time desc limit 5;` and `select * from net._http_response order by created desc limit 5;` (status 200, `{"reminded":n}`). If `CRON_SECRET` changes, update the vault secret (`vault.update_secret`). Without this schedule reminders still go out, later: an open app sweeps its household about once a minute, and the daily cron sweeps everything.

## Two-step verification (TOTP)

- TOTP is on by default in Supabase Auth (Authentication → Multi-Factor → Authenticator app: enabled). Nothing to pay or switch on.
- Recovery codes are ours (`mfa_recovery_codes`, ADR-046). Someone who lost the phone **and** the codes: delete their factors in the SQL editor, `delete from auth.mfa_factors where user_id = '<id>';` then `delete from public.mfa_recovery_codes where user_id = '<id>';`.
- **Turn off the Data API** (Project Settings → Data API → disable, or remove `public` from the exposed schemas). The app never calls it (ADR-004), and without it a stolen or half-finished (AAL1) session token cannot call the RPC functions directly. Storage stays on; its rows carry the `require_mfa` policy.

## Security checklist (Phase 8 review)

- Every Server Action and route handler resolves the user through `getCurrentUser()` / `asUser()` (verified JWT plus the second-step rule) and then runs queries as `authenticated` with RLS (`withRls`). The cron route compares `CRON_SECRET` in constant time.
- Sessions live in httpOnly cookies; the browser never talks to Supabase (CSP `connect-src 'self'`, `frame-ancestors 'none'`, HSTS, `nosniff`, strict referrer policy).
- `?next=` only accepts same-origin relative paths (`safeNextPath`). Invite tokens and recovery codes are stored as SHA-256 hashes.
- Rate limits cover OTP request/verify, passkey login, invites, uploads, AI and every second-step code check. The limiter fails open if Postgres is unreachable (logged as `[rate-limit] store unavailable`); Supabase Auth keeps its own limits on top.
- `pnpm audit --prod` is clean (2026-12-04). Supabase security advisor: `public.rls_auto_enable()` is no longer executable by `anon`/`authenticated`; the remaining "SECURITY DEFINER executable by authenticated" warnings are the intended RPCs (ADR-013), which check membership and roles themselves.
- Vercel previews without the Supabase variables answer a 503 page that says so, instead of a 500 on every route.

## Security review 2 and audit trail (ADR-065, ADR-066)

- Supabase Auth → Providers → Email: set **Email OTP expiration** to 600 seconds (10 minutes) or less. Login codes have 6 digits and Supabase Auth can be called directly (it does not go through the app's rate limiter), so a short expiry limits guessing.
- Supabase Auth → Rate Limits: keep "Token verifications" at the default (30 per 5 minutes per IP) or lower.
- The audit trail lives in `public.event_log`. Useful queries in the SQL editor: failed and blocked events `select * from event_log where outcome <> 'success' order by occurred_at desc limit 100;`, one person `... where actor_id = '<user id>'`. Sign-in attempts before login are there too (`action like 'auth.%'`, `details->>'accountRef'` is the first 12 hex characters of sha256 of the lower-cased e-mail). Values of sensitive fields are never stored; `sensitive_fields` names them.
- Every app event is also printed in the Vercel runtime logs as `[event] {...}`.

## Accessibility checks

- `e2e/a11y.spec.ts` runs axe-core (WCAG 2.1 A/AA) on the login screen and 17 app screens, in light and dark mode, with data on screen. It fails on any violation.
- Manual pass before a release: VoiceOver on iPhone through login → quick entry → transactions (every control is announced with a name, the quick-entry sheet traps focus), keyboard only on desktop (visible focus ring, skip link, Escape closes sheets), 200% zoom without horizontal scrolling at 360 px.

## Performance budget

Lighthouse mobile (Moto G Power emulation, 4x CPU slowdown, devtools throttling) on a production build, 2026-12-04: login 92, home 92, transactions 91, wallet 90, security 91, insights 87 (chart hydration); accessibility 100 on all. The default "simulated" throttling reports a lower score on localhost because the whole JS bundle downloads before the first paint there. Biggest remaining cost is hydration (total blocking time 300 to 500 ms at 4x slowdown).

## Local development stack

```bash
pnpm install
cp .env.example .env.local     # fill from `pnpm supabase status -o env`
pnpm db:start                  # Postgres, Auth (passkeys on, rp_id=localhost), Mailpit at :54324
pnpm dev                       # http://localhost:3000 (use localhost, not 127.0.0.1, for passkeys)
```

Login codes arrive in Mailpit (http://localhost:54324). On desktop Chrome you can test passkeys with DevTools → More tools → WebAuthn → "Enable virtual authenticator environment".

## Migrations

```bash
# 1. change src/db/schema.ts, then
pnpm db:generate --name <change>
# 2. write RLS/grants for new tables
pnpm db:migration:custom --name <change>_rls
# 3. apply locally and test
pnpm db:reset && pnpm test:rls
# 4. production
pnpm db:push
```

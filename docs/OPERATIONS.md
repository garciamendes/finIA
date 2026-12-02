# Operations

## Free-tier constraints

| Service                    | Limit that affects us                                                               | Mitigation                                                                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase Free              | Projects **pause after ~7 days without activity**; 500 MB DB; 1 GB storage; 50k MAU | The daily recurring cron touches the DB (keeps it awake). Receipt images will be compressed client-side (Phase 3). If paused: Dashboard → Restore. |
| Supabase Auth default SMTP | A few emails/hour, team members only                                                | Use Resend custom SMTP (docs/SETUP.md §2).                                                                                                         |
| Resend Free                | 3,000 emails/month, 100/day                                                         | Only login codes are emailed (invites are links).                                                                                                  |
| Vercel Hobby               | Cron jobs run at most once per day; 10 s default function duration                  | Recurring generation is idempotent and daily; it also runs when a rule is created or resumed.                                                      |

## Passkeys (Face ID / Touch ID)

- The WebAuthn **RP ID is the domain**. Passkeys registered on `finia.example.com` do not work on any other host (including `*.vercel.app` previews or `localhost`). **Changing the production domain invalidates every passkey**; users then sign in with an email code and register a new one. Email-code login can never be disabled (it is the recovery path).
- Supabase passkeys are beta. The integration is isolated in `src/lib/auth/passkeys.ts` (ADR-003). After upgrading `@supabase/supabase-js`, run `pnpm test:e2e` (it exercises registration and login with a virtual authenticator).
- Server challenges expire after 5 minutes. The UI prefetches and refreshes them, so a tap always has a fresh one.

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

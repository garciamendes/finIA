# External setup checklist

Everything the owner must create or provide. Local development works **without any of this** (`pnpm db:start` runs Supabase locally with Mailpit for login codes). Items are grouped by when they are needed.

## Needed to deploy Phase 1

### 1. Supabase project (free tier)

1. Create a project at supabase.com (region close to users, e.g. `sa-east-1` São Paulo). Save the database password.
2. **Auth → Providers → Email**: enabled; "Confirm email" on; OTP length **6**; OTP expiry **600** s.
3. **Auth → Email templates** → "Magic link" and "Confirm signup": paste `supabase/templates/login-code.html` (it shows `{{ .Token }}`, no link). Subject: "Your sign-in code".
4. **Auth → URL configuration**: Site URL = your production URL (custom domain, see §3). Add `http://localhost:3000` to redirect URLs if you want to test against the cloud project locally.
5. **Auth → Passkeys** (beta): enable passkeys. **WebAuthn**: RP ID = your custom domain without scheme (e.g. `byemoney.example.com`), RP display name = `ByeMoney`, origins = `https://byemoney.example.com`. ⚠️ Set this only after the domain is final: changing the RP ID invalidates every passkey.
6. **Auth → Rate limits**: keep defaults (the app also rate-limits).
7. Link and push migrations from your machine:
   ```bash
   pnpm supabase login
   pnpm supabase link --project-ref <project-ref>
   pnpm db:push
   ```

| Env var                                | Where to find it                                                        |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Project Settings → API → Project URL                                    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → API Keys → Publishable key (`sb_publishable_...`)    |
| `SUPABASE_SECRET_KEY`                  | Project Settings → API Keys → Secret key (`sb_secret_...`), server-only |
| `DATABASE_URL`                         | Connect → Transaction pooler (port **6543**) URI                        |

### 2. Resend (login-code emails via Supabase custom SMTP)

Supabase's built-in email sender is limited to a few emails per hour and only to team addresses, so production needs custom SMTP.

1. Create a Resend account, add and verify a sending domain (DNS: SPF, DKIM; DMARC recommended), e.g. `mail.byemoney.example.com`.
2. Create an API key with "Sending access".
3. Supabase → **Auth → SMTP settings**: enable custom SMTP. Host `smtp.resend.com`, port `465`, user `resend`, password = the Resend API key, sender `no-reply@mail.byemoney.example.com`, name `ByeMoney`.
4. Supabase → Auth → Rate limits → raise "emails sent per hour" (e.g. 30).

No app env var: the key lives only in Supabase.

### 3. Vercel project + custom domain

1. Import `garciamendes/finIA` in Vercel (framework: Next.js; install `pnpm install`; build `pnpm build`).
2. Add a **custom domain** before anyone registers a passkey (it is the WebAuthn RP ID).
3. Env vars (Production + Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `NEXT_PUBLIC_SITE_URL` (= `https://<custom domain>`), `CRON_SECRET` (Production only; `openssl rand -hex 32`). The cron schedule is in `vercel.json`.
4. Preview deployments use `*.vercel.app` hosts, so passkeys will not work there (different RP ID); email codes do.

### 4. GitHub repository settings

- Branch protection on `main`: require PR, require the `CI` checks (`check`, `rls`; `e2e` once it is green for you), no force pushes.
- Actions enabled (the workflow needs no secrets in Phase 1).
- Optional: Dependabot for npm + GitHub Actions.

## Needed in later phases

| Phase | What                                                                                             | Env vars                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| 4     | Vercel Cron for recurring rules (route protected by a shared secret)                             | `CRON_SECRET`                                                                                             |
| 6     | Web push VAPID keys: `pnpm dlx web-push generate-vapid-keys`                                     | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:`)                          |
| 7     | Anthropic API key (console.anthropic.com), billing limit set (see below)                         | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` (default `claude-haiku-5-5`), `AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD` |
| 8     | TOTP is already enabled in `config.jsonc`; enable "TOTP" under Auth → MFA in the cloud project   | none                                                                                                      |
| later | Bank sync (Open Finance): a key that encrypts members' Pluggy secrets, `openssl rand -base64 32` | `BANK_SYNC_KEY` (bank sync is hidden when empty)                                                          |

### Anthropic (Phase 7)

1. Create an API key at console.anthropic.com → API keys. Set a **monthly spend limit** under Billing → Limits (the app's per-household cap is a second guard, not a replacement).
2. Vercel env (Production + Preview, server-only): `ANTHROPIC_API_KEY`. Optional: `ANTHROPIC_MODEL` (default `claude-haiku-5-5`) and `AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD` (default `500000`; `0` turns AI off for everyone).
3. Without a key, AI features are hidden or explain that AI is not set up; everything else works.
4. `ANTHROPIC_BASE_URL` is only for tests (the e2e stub on port 4010); leave it unset in production.

All variables are listed in `.env.example`.

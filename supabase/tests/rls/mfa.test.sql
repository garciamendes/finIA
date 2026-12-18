-- Two-step verification at the database level (ADR-046): a session that still
-- owes the authenticator code sees no rows; AAL2 and passkey sessions do.

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000f1', 'mfa@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'plain@example.com');
INSERT INTO auth.mfa_factors (user_id, factor_type, status) VALUES
  ('00000000-0000-0000-0000-0000000000f1', 'totp', 'verified');

CREATE OR REPLACE FUNCTION pg_temp.login_with(user_id uuid, extra jsonb) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config(
    'request.jwt.claims',
    (jsonb_build_object('sub', user_id, 'role', 'authenticated') || extra)::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$$;

-- Email code only (AAL1) with an authenticator app set up: nothing visible, nothing writable.
SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f1', '{"aal": "aal1", "amr": [{"method": "otp"}]}');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 0, 'AAL1 session with TOTP sees no profile');
SELECT pg_temp.assert_fails(
  $q$INSERT INTO public.households (name, currency, timezone) VALUES ('Blocked', 'BRL', 'America/Sao_Paulo')$q$,
  'AAL1 session with TOTP cannot insert rows'
);
SELECT pg_temp.logout();

-- After the code (AAL2): normal access.
SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f1', '{"aal": "aal2", "amr": [{"method": "totp"}, {"method": "otp"}]}');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 1, 'AAL2 session sees its profile');
SELECT pg_temp.logout();

-- Passkey sessions skip the app code.
SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f1', '{"aal": "aal1", "amr": [{"method": "passkey"}]}');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 1, 'passkey session sees its profile');
SELECT pg_temp.logout();

-- Users without an authenticator app are unaffected.
SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f2', '{"aal": "aal1", "amr": [{"method": "otp"}]}');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 1, 'AAL1 session without TOTP sees its profile');
SELECT pg_temp.logout();

-- Every table with RLS (and storage.objects) carries the policy, including future ones.
SELECT pg_temp.assert(
  NOT EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r'
      AND c.relrowsecurity
      AND (n.nspname = 'public' OR (n.nspname = 'storage' AND c.relname = 'objects'))
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = n.nspname AND p.tablename = c.relname
          AND p.policyname = 'require_mfa' AND p.permissive = 'RESTRICTIVE'
      )
  ),
  'every RLS table has the restrictive require_mfa policy'
);

-- RPC functions bypass RLS, so they check the second step themselves
-- (security review 2026-12-17): an AAL1 token could otherwise create an invite
-- to the household and join it from another account, or read the balances.
SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f1', '{"aal": "aal2"}');
CREATE TEMP TABLE mfa_household ON COMMIT DROP AS
  SELECT public.create_household('MFA home', 'BRL', 'America/Sao_Paulo', 'pt-BR') AS id;
SELECT pg_temp.logout();
GRANT SELECT ON mfa_household TO authenticated;

SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f1', '{"aal": "aal1", "amr": [{"method": "otp"}]}');
SELECT pg_temp.assert_fails(
  format(
    $q$SELECT public.create_invite(%L, 'member', 'mfa-test-hash', now() + interval '1 day')$q$,
    (SELECT id FROM mfa_household)
  ),
  'AAL1 session with TOTP cannot create an invite'
);
SELECT pg_temp.assert_fails(
  format($q$SELECT * FROM public.account_balances(%L, current_date)$q$, (SELECT id FROM mfa_household)),
  'AAL1 session with TOTP cannot read balances through an RPC'
);
SELECT pg_temp.assert_fails(
  format($q$SELECT * FROM public.daily_flows(%L, current_date - 30, current_date)$q$, (SELECT id FROM mfa_household)),
  'AAL1 session with TOTP cannot read daily flows through an RPC'
);
SELECT pg_temp.assert_fails(
  $q$SELECT public.save_push_subscription('https://fcm.googleapis.com/fcm/send/x', 'p', 'a')$q$,
  'AAL1 session with TOTP cannot register a push endpoint'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f1', '{"aal": "aal1", "amr": [{"method": "passkey"}]}');
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.account_balances((SELECT id FROM mfa_household), current_date)) >= 0,
  'passkey session still reads balances through an RPC'
);
SELECT pg_temp.logout();

-- Push endpoints are limited to the browsers' push services (no request forgery).
SELECT pg_temp.login_with('00000000-0000-0000-0000-0000000000f2', '{"aal": "aal1", "amr": [{"method": "otp"}]}');
SELECT pg_temp.assert(
  public.save_push_subscription('https://web.push.apple.com/abc', 'p', 'a') IS NOT NULL,
  'an Apple push endpoint is saved'
);
SELECT pg_temp.assert_fails(
  $q$SELECT public.save_push_subscription('https://169.254.169.254/latest', 'p', 'a')$q$,
  'an endpoint outside the push services is refused'
);
SELECT pg_temp.assert_fails(
  $q$SELECT public.save_push_subscription('https://fcm.googleapis.com.evil.example/x', 'p', 'a')$q$,
  'a look-alike push host is refused'
);
SELECT pg_temp.logout();

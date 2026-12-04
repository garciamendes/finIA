-- Two-step verification at the database level (ADR-045): a session that still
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

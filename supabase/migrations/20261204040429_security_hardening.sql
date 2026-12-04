-- Phase 8 hardening (ADR-046).

-- Recovery codes are server-only: the app reads and writes them through the
-- privileged connection, never as anon/authenticated.
REVOKE ALL ON TABLE public.mfa_recovery_codes FROM anon, authenticated;

-- Supabase's dashboard can add public.rls_auto_enable() (an event-trigger helper
-- that turns RLS on for new tables). It is SECURITY DEFINER and was executable by
-- anon and authenticated through the Data API; only the event trigger needs it.
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
  END IF;
END
$$;

-- Two-step verification in the database too (ADR-046). The app enforces it in
-- getCurrentUser(), but a session that still owes the authenticator code holds a
-- valid AAL1 access token, which the Data API and Storage API would accept. This
-- restrictive policy makes every row invisible to such a token. Rule (mirrors
-- src/lib/auth/mfa.ts): fine when the session is AAL2, was opened with a passkey,
-- or the user has no verified TOTP factor. SECURITY DEFINER RPCs bypass RLS, so
-- they rely on the app check; turning off the Data API (the app never uses it,
-- ADR-004) removes that path too (docs/OPERATIONS.md).
CREATE OR REPLACE FUNCTION private.mfa_satisfied()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
BEGIN
  IF coalesce(v_claims ->> 'aal', 'aal1') = 'aal2' THEN
    RETURN true;
  END IF;
  IF coalesce(v_claims -> 'amr', '[]'::jsonb) @> '[{"method": "passkey"}]'::jsonb THEN
    RETURN true;
  END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM auth.mfa_factors f
    WHERE f.user_id = (v_claims ->> 'sub')::uuid
      AND f.factor_type = 'totp'
      AND f.status = 'verified'
  );
END;
$$;

REVOKE ALL ON FUNCTION private.mfa_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.mfa_satisfied() TO authenticated;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT n.nspname AS schema_name, c.relname AS table_name
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind = 'r'
      AND c.relrowsecurity
      AND (n.nspname = 'public' OR (n.nspname = 'storage' AND c.relname = 'objects'))
      AND NOT EXISTS (
        SELECT 1 FROM pg_policies p
        WHERE p.schemaname = n.nspname AND p.tablename = c.relname AND p.policyname = 'require_mfa'
      )
  LOOP
    EXECUTE format(
      'CREATE POLICY require_mfa ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()))',
      t.schema_name, t.table_name
    );
  END LOOP;
END
$$;

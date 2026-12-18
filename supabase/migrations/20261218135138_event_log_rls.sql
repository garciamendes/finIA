-- Security review 2026-12-18 (ADR-065) and the audit trail (ADR-066).

-- ---------------------------------------------------------------------------
-- 1. App lock sessions: server-only, like mfa_recovery_codes.
-- ---------------------------------------------------------------------------
REVOKE ALL ON TABLE public.app_lock_sessions FROM anon, authenticated;
CREATE POLICY require_mfa ON public.app_lock_sessions AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

-- ---------------------------------------------------------------------------
-- 2. pg_net: anon and authenticated could call net.http_get/http_post (an
--    outbound request from the database server) through any API that reaches
--    SQL. Only pg_cron (as postgres) uses it.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  f record;
BEGIN
  IF to_regnamespace('net') IS NULL THEN
    RETURN;
  END IF;
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'net'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
  END LOOP;
  EXECUTE 'REVOKE USAGE ON SCHEMA net FROM anon, authenticated';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'could not revoke pg_net grants: %', SQLERRM;
END
$$;

-- ---------------------------------------------------------------------------
-- 3. Event log (audit trail). Rows are written by the server (privileged
--    connection) and by the trigger below; nobody can change or delete them
--    through the API. Members read their own events, owners (audit.view) also
--    their household's.
-- ---------------------------------------------------------------------------
REVOKE ALL ON TABLE public.event_log FROM anon, authenticated;
GRANT SELECT ON TABLE public.event_log TO authenticated;

CREATE POLICY require_mfa ON public.event_log AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

CREATE POLICY event_log_select ON public.event_log
  FOR SELECT TO authenticated
  USING (
    actor_id = (SELECT auth.uid())
    OR (household_id IS NOT NULL AND private.can(household_id, 'audit.view'))
  );

-- Replaces every value that could be sensitive with a marker and lists those
-- fields. Kept as-is: nulls, booleans, ids (uuids), dates and timestamps, and
-- a short list of plain enum-like fields. Everything else (amounts, names,
-- descriptions, notes, e-mails, file names, tokens, keys, hashes) is masked.
CREATE OR REPLACE FUNCTION private.event_redact(p_row jsonb, OUT redacted jsonb, OUT sensitive_fields text[])
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_key text;
  v_value jsonb;
  v_text text;
BEGIN
  redacted := '{}'::jsonb;
  sensitive_fields := '{}'::text[];
  IF p_row IS NULL THEN
    RETURN;
  END IF;
  FOR v_key, v_value IN SELECT * FROM jsonb_each(p_row) LOOP
    v_text := CASE WHEN jsonb_typeof(v_value) = 'string' THEN v_value #>> '{}' ELSE NULL END;
    IF v_key ~ '(hash|secret|token|password|_enc$|endpoint|p256dh|^auth$|key$|code|email|(^|_)ip$)' THEN
      IF jsonb_typeof(v_value) = 'null' THEN
        redacted := redacted || jsonb_build_object(v_key, v_value);
      ELSE
        redacted := redacted || jsonb_build_object(v_key, '[sensitive]');
        sensitive_fields := sensitive_fields || v_key;
      END IF;
    ELSIF jsonb_typeof(v_value) IN ('null', 'boolean')
      OR v_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR v_text ~ '^\d{4}-\d{2}-\d{2}([ T][0-9:.]+([+-]\d{2}(:?\d{2})?|Z)?)?$'
      OR v_key IN (
        'type', 'kind', 'status', 'role', 'ownership', 'currency', 'timezone', 'locale', 'theme', 'frequency',
        'interval_count', 'split_mode', 'source', 'provider', 'month', 'invoice_month', 'installment_number',
        'installments', 'closing_day', 'due_day', 'sort_order', 'icon', 'color', 'feature', 'to_all',
        'mime_type', 'generated_count'
      )
    THEN
      redacted := redacted || jsonb_build_object(v_key, v_value);
    ELSE
      redacted := redacted || jsonb_build_object(v_key, '[sensitive]');
      sensitive_fields := sensitive_fields || v_key;
    END IF;
  END LOOP;
END;
$$;

-- Columns whose changes alone are bookkeeping, not an event.
CREATE OR REPLACE FUNCTION private.event_noise_keys()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY['updated_at', 'last_synced_at', 'last_used_at', 'last_success_at', 'bank_balance_at']
$$;

-- AFTER INSERT/UPDATE/DELETE on every user table. TG_ARGV[0] = 'personal'
-- keeps the event out of the household's view (only the actor sees it).
-- Logging never blocks the write: a failure becomes a warning.
CREATE OR REPLACE FUNCTION private.log_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  v_new jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  v_row jsonb := coalesce(v_new, v_old);
  v_action text;
  v_details jsonb;
  v_sensitive text[] := '{}'::text[];
  v_changes jsonb := '{}'::jsonb;
  v_key text;
  v_from record;
  v_to record;
  v_household uuid;
  v_private boolean := false;
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_actor uuid := nullif(v_claims ->> 'sub', '')::uuid;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      v_action := 'created';
      SELECT * INTO v_to FROM private.event_redact(v_new);
      v_details := jsonb_build_object('row', v_to.redacted);
      v_sensitive := v_to.sensitive_fields;
    ELSIF TG_OP = 'DELETE' THEN
      v_action := 'deleted';
      SELECT * INTO v_from FROM private.event_redact(v_old);
      v_details := jsonb_build_object('row', v_from.redacted);
      v_sensitive := v_from.sensitive_fields;
    ELSE
      FOR v_key IN SELECT k FROM jsonb_object_keys(v_new) k LOOP
        IF v_old -> v_key IS DISTINCT FROM v_new -> v_key AND NOT v_key = ANY (private.event_noise_keys()) THEN
          v_changes := v_changes || jsonb_build_object(v_key, jsonb_build_array(v_old -> v_key, v_new -> v_key));
        END IF;
      END LOOP;
      IF v_changes = '{}'::jsonb THEN
        RETURN NULL;
      END IF;
      v_action := CASE
        WHEN v_changes ? 'deleted_at' AND v_new ->> 'deleted_at' IS NOT NULL THEN 'deleted'
        WHEN v_changes ? 'deleted_at' THEN 'restored'
        WHEN v_changes ? 'archived_at' AND v_new ->> 'archived_at' IS NOT NULL THEN 'archived'
        ELSE 'updated'
      END;
      SELECT * INTO v_from FROM private.event_redact(
        (SELECT jsonb_object_agg(k, v -> 0) FROM jsonb_each(v_changes) AS e(k, v))
      );
      SELECT * INTO v_to FROM private.event_redact(
        (SELECT jsonb_object_agg(k, v -> 1) FROM jsonb_each(v_changes) AS e(k, v))
      );
      v_details := jsonb_build_object('from', v_from.redacted, 'to', v_to.redacted);
      v_sensitive := ARRAY(SELECT DISTINCT unnest(v_from.sensitive_fields || v_to.sensitive_fields));
    END IF;

    -- Whose household sees it: none for personal tables and private entries.
    IF coalesce(TG_ARGV[0], '') <> 'personal' THEN
      v_household := CASE
        WHEN TG_TABLE_NAME = 'households' THEN (v_row ->> 'id')::uuid
        ELSE nullif(v_row ->> 'household_id', '')::uuid
      END;
      v_private := coalesce((v_row ->> 'is_private')::boolean, false);
      IF NOT v_private AND v_row ? 'transaction_id' THEN
        SELECT t.is_private INTO v_private FROM public.transactions t WHERE t.id = (v_row ->> 'transaction_id')::uuid;
        v_private := coalesce(v_private, false);
      END IF;
      IF v_private THEN
        v_household := NULL;
      END IF;
    END IF;

    INSERT INTO public.event_log (
      category, action, actor_id, household_id, target_table, target_id, sensitive, sensitive_fields, details
    ) VALUES (
      'data',
      TG_TABLE_NAME || '.' || v_action,
      v_actor,
      v_household,
      TG_TABLE_NAME,
      coalesce(v_row ->> 'id', v_row ->> 'transaction_id', v_row ->> 'settlement_id', v_row ->> 'account_id', v_row ->> 'user_id'),
      cardinality(v_sensitive) > 0,
      v_sensitive,
      v_details || jsonb_build_object('via', CASE WHEN v_actor IS NULL THEN 'system' ELSE 'user' END)
    );
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'event_log: % on %.% not logged: %', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME, SQLERRM;
  END;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.log_row_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.event_redact(jsonb) FROM PUBLIC, anon;

-- Tables that are logs, counters or secrets themselves stay out; tables that
-- hold one person's own settings are 'personal'.
CREATE OR REPLACE FUNCTION private.event_log_excluded_tables()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'event_log', 'audit_log', 'transaction_events', 'rate_limits', 'mfa_recovery_codes',
    'app_lock_sessions', 'notification_log', 'ai_usage'
  ]
$$;

CREATE OR REPLACE FUNCTION private.event_log_personal_tables()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'profiles', 'notification_preferences', 'push_subscriptions', 'voice_tokens', 'bank_connections',
    'subscription_dismissals'
  ]
$$;

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND NOT c.relname = ANY (private.event_log_excluded_tables())
  LOOP
    EXECUTE format(
      'CREATE OR REPLACE TRIGGER log_row_change AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.log_row_change(%L)',
      t.relname,
      CASE WHEN t.relname = ANY (private.event_log_personal_tables()) THEN 'personal' ELSE 'household' END
    );
  END LOOP;
END
$$;

-- Keeps a year of events; called by the daily cron.
CREATE OR REPLACE FUNCTION private.prune_event_log(p_days integer DEFAULT 365)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH d AS (DELETE FROM public.event_log WHERE occurred_at < now() - make_interval(days => p_days) RETURNING 1)
  SELECT count(*)::integer FROM d
$$;

REVOKE ALL ON FUNCTION private.prune_event_log(integer) FROM PUBLIC, anon, authenticated;

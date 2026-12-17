-- Security review 2026-12-17 (ADR-064).
--
-- 1. Two-step verification for the RPC functions. The `require_mfa` policy
--    (ADR-046) hides rows from a session that still owes the authenticator
--    code, but SECURITY DEFINER functions bypass RLS. With the Data API on, such
--    an AAL1 token could call /rest/v1/rpc/create_invite on the victim's
--    household, join it with another account and read everything, or read the
--    balances through account_balances. `require_user()` now also checks
--    `mfa_satisfied()`, and every public function that did not call it does now.
CREATE OR REPLACE FUNCTION private.require_user()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT private.mfa_satisfied() THEN
    RAISE EXCEPTION 'mfa_required' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.account_balances(p_household_id uuid, p_as_of date)
 RETURNS TABLE(account_id uuid, balance_minor bigint, committed_minor bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.require_user();
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH moves AS (
    SELECT t.account_id AS acc, t.occurred_on, t.awaiting_receipt AS awaiting,
      CASE t.type WHEN 'income' THEN t.amount_minor ELSE -t.amount_minor END AS delta
    FROM public.transactions t
    WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.affects_balance
    UNION ALL
    SELECT t.to_account_id, t.occurred_on, false, t.amount_minor
    FROM public.transactions t
    WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type = 'transfer' AND t.affects_balance
  )
  SELECT a.id,
    (a.initial_balance_minor + coalesce(sum(m.delta) FILTER (WHERE m.occurred_on <= p_as_of AND NOT m.awaiting), 0))::bigint,
    (a.initial_balance_minor + coalesce(sum(m.delta), 0))::bigint
  FROM public.accounts a
  LEFT JOIN moves m ON m.acc = a.id
  WHERE a.household_id = p_household_id
  GROUP BY a.id, a.initial_balance_minor;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.category_totals(p_household_id uuid, p_from date, p_to date)
 RETURNS TABLE(category_id uuid, type text, total_minor bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.require_user();
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT t.category_id, t.type, sum(t.amount_minor)::bigint
  FROM public.transactions t
  WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type <> 'transfer'
    AND NOT t.awaiting_receipt
    AND t.occurred_on BETWEEN p_from AND p_to
  GROUP BY t.category_id, t.type;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.invoice_totals(p_household_id uuid, p_account_id uuid, p_from date, p_to date)
 RETURNS TABLE(invoice_month date, charges_minor bigint, refunds_minor bigint, payments_minor bigint, hidden_minor bigint, hidden_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM private.require_user();
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT t.invoice_month,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.account_id = p_account_id AND t.type IN ('expense', 'transfer')), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.account_id = p_account_id AND t.type = 'income'), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.to_account_id = p_account_id), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (
      WHERE t.account_id = p_account_id AND t.is_private AND t.created_by IS DISTINCT FROM v_uid AND t.type = 'expense'
    ), 0)::bigint,
    (count(*) FILTER (
      WHERE t.account_id = p_account_id AND t.is_private AND t.created_by IS DISTINCT FROM v_uid
    ))::integer
  FROM public.transactions t
  WHERE t.household_id = p_household_id AND t.deleted_at IS NULL
    AND (t.account_id = p_account_id OR t.to_account_id = p_account_id)
    AND t.invoice_month BETWEEN p_from AND p_to
  GROUP BY t.invoice_month;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.daily_flows(p_household_id uuid, p_from date, p_to date)
 RETURNS TABLE(day date, income_minor bigint, expense_minor bigint, scheduled_income_minor bigint, scheduled_expense_minor bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_today date;
BEGIN
  PERFORM private.require_user();
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_to < p_from OR p_to - p_from > 800 THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = '22023';
  END IF;
  SELECT (now() AT TIME ZONE h.timezone)::date INTO v_today FROM public.households h WHERE h.id = p_household_id;
  RETURN QUERY
  SELECT t.occurred_on,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.type = 'income'), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (WHERE t.type = 'expense'), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (
      WHERE t.type = 'income' AND (t.recurring_rule_id IS NOT NULL OR t.installment_plan_id IS NOT NULL)
    ), 0)::bigint,
    coalesce(sum(t.amount_minor) FILTER (
      WHERE t.type = 'expense' AND (t.recurring_rule_id IS NOT NULL OR t.installment_plan_id IS NOT NULL)
    ), 0)::bigint
  FROM public.transactions t
  WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type <> 'transfer'
    AND t.occurred_on BETWEEN p_from AND p_to
    AND NOT (t.awaiting_receipt AND t.occurred_on <= v_today)
  GROUP BY t.occurred_on
  ORDER BY t.occurred_on;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.first_entry_day(p_household_id uuid)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.require_user();
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT min(t.occurred_on) FROM public.transactions t
          WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type <> 'transfer');
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.variable_cash_spending(p_household_id uuid, p_from date, p_to date)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_total bigint;
BEGIN
  PERFORM private.require_user();
  IF NOT private.is_member(p_household_id) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_to < p_from OR p_to - p_from > 800 THEN
    RAISE EXCEPTION 'invalid_range' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(sum(t.amount_minor), 0)::bigint INTO v_total
  FROM public.transactions t
  JOIN public.accounts a ON a.id = t.account_id
  WHERE t.household_id = p_household_id AND t.deleted_at IS NULL
    AND t.type = 'expense' AND t.affects_balance
    AND t.recurring_rule_id IS NULL AND t.installment_plan_id IS NULL
    AND a.type <> 'credit_card'
    AND t.occurred_on BETWEEN p_from AND p_to;
  RETURN v_total;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.run_due_recurring(p_household_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.require_user();
  IF NOT private.can(p_household_id, 'transactions.create') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN private.generate_recurring(p_household_id);
END;
$function$;
--> statement-breakpoint
-- 2. Push endpoints: only the browsers' push services. The server POSTs to the
--    saved endpoint, so any other URL made the app send requests wherever a
--    user pointed it (server-side request forgery).
CREATE OR REPLACE FUNCTION private.is_push_endpoint(p_endpoint text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT char_length(p_endpoint) <= 1000
    AND p_endpoint ~ '^https://(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)/'
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text DEFAULT NULL::text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_id uuid;
BEGIN
  IF p_endpoint IS NULL OR NOT private.is_push_endpoint(p_endpoint) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 200))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent, created_at = now(), last_success_at = NULL
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

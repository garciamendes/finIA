-- Income still waiting for "Did you receive it?" (ADR-059) is left out of
-- what already happened: day flows up to today (month income, charts, recap,
-- assistant) and category totals. Expected income dated after today still
-- counts in the day flows, which feed the forecast.

CREATE OR REPLACE FUNCTION public.daily_flows(p_household_id uuid, p_from date, p_to date)
RETURNS TABLE (
  day date, income_minor bigint, expense_minor bigint, scheduled_income_minor bigint, scheduled_expense_minor bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date;
BEGIN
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
$$;

CREATE OR REPLACE FUNCTION public.category_totals(p_household_id uuid, p_from date, p_to date)
RETURNS TABLE (category_id uuid, type text, total_minor bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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
$$;

-- A rule created on the day of an occurrence also asks for it (only earlier
-- days count as already received).
CREATE OR REPLACE FUNCTION private.generate_recurring(p_household_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_rule public.recurring_rules;
  v_today date;
  v_created date;
  v_day date;
  v_count integer := 0;
  v_steps integer;
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  FOR v_rule IN
    SELECT r.* FROM public.recurring_rules r
    JOIN public.households h ON h.id = r.household_id
    WHERE (p_household_id IS NULL OR r.household_id = p_household_id)
      AND r.paused_at IS NULL
      AND r.deleted_at IS NULL
      AND r.next_on IS NOT NULL
      AND r.next_on <= (now() AT TIME ZONE h.timezone)::date
    ORDER BY r.next_on
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    SELECT (now() AT TIME ZONE h.timezone)::date, (v_rule.created_at AT TIME ZONE h.timezone)::date
      INTO v_today, v_created
      FROM public.households h WHERE h.id = v_rule.household_id;
    v_steps := 0;
    v_day := v_rule.next_on;
    BEGIN
      WHILE v_day IS NOT NULL AND v_day <= v_today AND (v_rule.end_on IS NULL OR v_day <= v_rule.end_on) AND v_steps < 400 LOOP
        INSERT INTO public.transactions (
          household_id, type, amount_minor, account_id, to_account_id, category_id, occurred_on,
          description, is_private, created_by, paid_by, recurring_rule_id, awaiting_receipt
        ) VALUES (
          v_rule.household_id, v_rule.type, v_rule.amount_minor, v_rule.account_id, v_rule.to_account_id,
          v_rule.category_id, v_day, v_rule.description, v_rule.is_private, v_rule.created_by, v_rule.created_by, v_rule.id,
          v_rule.type = 'income' AND v_rule.confirm_receipt AND v_day >= v_created
        )
        ON CONFLICT (recurring_rule_id, occurred_on) DO NOTHING;
        IF FOUND THEN
          v_count := v_count + 1;
        END IF;
        v_steps := v_steps + 1;
        v_rule.generated_count := v_rule.generated_count + 1;
        v_day := private.recurrence_date(v_rule.start_on, v_rule.frequency, v_rule.interval_count, v_rule.generated_count);
      END LOOP;
      UPDATE public.recurring_rules SET generated_count = v_rule.generated_count, last_error = NULL WHERE id = v_rule.id;
    EXCEPTION WHEN others THEN
      UPDATE public.recurring_rules SET paused_at = now(), last_error = left(SQLERRM, 200) WHERE id = v_rule.id;
    END;
  END LOOP;

  PERFORM set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.generate_recurring(uuid) FROM PUBLIC;

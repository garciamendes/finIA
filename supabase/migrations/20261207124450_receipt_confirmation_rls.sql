-- "Did you receive it?" for expected income (ADR-059).
-- An income dated in the future, or posted by a recurring rule that asks for
-- confirmation, waits with awaiting_receipt = true. It stays out of the
-- account balance (still in the "committed" one) until someone confirms it.

GRANT UPDATE (awaiting_receipt) ON TABLE public.transactions TO authenticated;
GRANT UPDATE (confirm_receipt) ON TABLE public.recurring_rules TO authenticated;
GRANT UPDATE (incomes) ON TABLE public.notification_preferences TO authenticated;

-- Income typed in with a future date waits for confirmation; an entry that
-- stops being an income stops waiting (the check allows it on income only).
CREATE OR REPLACE FUNCTION private.set_awaiting_receipt()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.type <> 'income' THEN
    NEW.awaiting_receipt := false;
  ELSIF TG_OP = 'INSERT' AND NOT NEW.awaiting_receipt
    AND NEW.occurred_on > (SELECT (now() AT TIME ZONE h.timezone)::date FROM public.households h WHERE h.id = NEW.household_id)
  THEN
    NEW.awaiting_receipt := true;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transactions_receipt
  BEFORE INSERT OR UPDATE OF type, awaiting_receipt ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION private.set_awaiting_receipt();

-- Income already typed in for a future day now waits for confirmation.
UPDATE public.transactions t
SET awaiting_receipt = true
FROM public.households h
WHERE h.id = t.household_id
  AND t.type = 'income'
  AND t.deleted_at IS NULL
  AND t.occurred_on > (now() AT TIME ZONE h.timezone)::date;

-- Track the answer in the entry history.
CREATE OR REPLACE FUNCTION private.log_transaction_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_action text;
  v_changes jsonb := '{}'::jsonb;
  v_old jsonb;
  v_new jsonb;
  v_field text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_action := 'created';
  ELSIF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
    v_action := 'deleted';
  ELSIF NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL THEN
    v_action := 'restored';
  ELSE
    v_action := 'updated';
    v_old := to_jsonb(OLD);
    v_new := to_jsonb(NEW);
    FOREACH v_field IN ARRAY ARRAY[
      'type', 'amount_minor', 'account_id', 'to_account_id', 'category_id', 'occurred_on', 'description', 'notes',
      'is_private', 'paid_by', 'split_mode', 'paid_on', 'affects_balance', 'awaiting_receipt'
    ] LOOP
      IF v_old -> v_field IS DISTINCT FROM v_new -> v_field THEN
        v_changes := v_changes || jsonb_build_object(v_field, jsonb_build_array(v_old -> v_field, v_new -> v_field));
      END IF;
    END LOOP;
    IF v_changes = '{}'::jsonb THEN
      RETURN NULL;
    END IF;
  END IF;

  INSERT INTO public.transaction_events (household_id, transaction_id, actor_id, action, changes)
  VALUES (NEW.household_id, NEW.id, coalesce((SELECT auth.uid()), NEW.created_by), v_action, v_changes);
  RETURN NULL;
END;
$$;

-- Income still waiting is left out of today's balance, but stays in the
-- committed balance (it is still expected).
CREATE OR REPLACE FUNCTION public.account_balances(p_household_id uuid, p_as_of date)
RETURNS TABLE (account_id uuid, balance_minor bigint, committed_minor bigint)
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
$$;

-- Same as before, plus: income from a rule that asks for confirmation waits
-- for it, except occurrences dated on or before the day the rule was created
-- (catching up on the past, which was already received).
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
          v_rule.type = 'income' AND v_rule.confirm_receipt AND v_day > v_created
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

-- "Mark as paid" on entries (ADR-044): editors set paid_on and affects_balance;
-- entries paid outside the wallet leave account balances; history tracks both.

GRANT UPDATE (paid_on, affects_balance) ON TABLE public.transactions TO authenticated;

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
      'is_private', 'paid_by', 'split_mode', 'paid_on', 'affects_balance'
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

-- Same as before, minus entries marked paid outside the wallet.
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
    SELECT t.account_id AS acc, t.occurred_on,
      CASE t.type WHEN 'income' THEN t.amount_minor ELSE -t.amount_minor END AS delta
    FROM public.transactions t
    WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.affects_balance
    UNION ALL
    SELECT t.to_account_id, t.occurred_on, t.amount_minor
    FROM public.transactions t
    WHERE t.household_id = p_household_id AND t.deleted_at IS NULL AND t.type = 'transfer' AND t.affects_balance
  )
  SELECT a.id,
    (a.initial_balance_minor + coalesce(sum(m.delta) FILTER (WHERE m.occurred_on <= p_as_of), 0))::bigint,
    (a.initial_balance_minor + coalesce(sum(m.delta), 0))::bigint
  FROM public.accounts a
  LEFT JOIN moves m ON m.acc = a.id
  WHERE a.household_id = p_household_id
  GROUP BY a.id, a.initial_balance_minor;
END;
$$;

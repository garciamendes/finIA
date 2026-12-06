-- Month forecast on the home page (ADR-051): average everyday spending that
-- leaves cash. Sums one-off expenses (no recurring rule, no installment plan)
-- paid from accounts that are not credit cards and that moved the balance.
-- Card purchases are left out because they reach cash later, through the card
-- bill. SECURITY DEFINER like daily_flows, so members' private entries count
-- as amounts without exposing their rows.
CREATE OR REPLACE FUNCTION public.variable_cash_spending(p_household_id uuid, p_from date, p_to date)
RETURNS bigint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total bigint;
BEGIN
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
$$;

REVOKE EXECUTE ON FUNCTION public.variable_cash_spending(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.variable_cash_spending(uuid, date, date) TO authenticated;

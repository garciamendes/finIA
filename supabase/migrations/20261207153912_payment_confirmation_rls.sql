-- "Did you pay it?" (ADR-061): scheduled bills wait for confirmation like
-- expected income (ADR-059). awaiting_receipt now means "scheduled, not
-- confirmed yet": income not received or bill not paid. Card purchases never
-- wait (they are paid through the card bill), nor do installments.

GRANT UPDATE (payments) ON TABLE public.notification_preferences TO authenticated;

CREATE OR REPLACE FUNCTION private.set_awaiting_receipt()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.type = 'transfer' OR NEW.paid_on IS NOT NULL OR NEW.installment_plan_id IS NOT NULL
    OR (NEW.type = 'expense' AND EXISTS (
      SELECT 1 FROM public.accounts a WHERE a.id = NEW.account_id AND a.type = 'credit_card'))
  THEN
    NEW.awaiting_receipt := false;
  ELSIF TG_OP = 'INSERT' AND NOT NEW.awaiting_receipt
    AND NEW.occurred_on > (SELECT (now() AT TIME ZONE h.timezone)::date FROM public.households h WHERE h.id = NEW.household_id)
  THEN
    NEW.awaiting_receipt := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER transactions_receipt ON public.transactions;
CREATE TRIGGER transactions_receipt
  BEFORE INSERT OR UPDATE OF type, awaiting_receipt, paid_on, account_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION private.set_awaiting_receipt();

-- Bills already typed in for a future day now wait for "Did you pay it?".
UPDATE public.transactions t
SET awaiting_receipt = true
FROM public.households h, public.accounts a
WHERE h.id = t.household_id AND a.id = t.account_id
  AND t.type = 'expense' AND a.type <> 'credit_card'
  AND t.deleted_at IS NULL AND t.paid_on IS NULL AND t.installment_plan_id IS NULL
  AND t.occurred_on > (now() AT TIME ZONE h.timezone)::date;

-- Same as before, and expense rules (not on a card) ask "Did you pay it?" too.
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
  v_card boolean;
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
    SELECT a.type = 'credit_card' INTO v_card FROM public.accounts a WHERE a.id = v_rule.account_id;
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
          v_rule.confirm_receipt AND v_day >= v_created
            AND (v_rule.type = 'income' OR (v_rule.type = 'expense' AND NOT v_card))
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

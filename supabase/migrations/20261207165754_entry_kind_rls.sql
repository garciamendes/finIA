-- Entry kind in quick entry (ADR-062): a repeating expense can be marked as a
-- subscription, and installments can be typed in on any account (a carnê or a
-- boleto parcelado). Installments on a card still never wait (they are paid
-- through the card bill); on other accounts each future installment now waits
-- for "Did you pay it?" like any scheduled bill (ADR-061).

GRANT UPDATE (is_subscription) ON TABLE public.recurring_rules TO authenticated;

CREATE OR REPLACE FUNCTION private.set_awaiting_receipt()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.type = 'transfer' OR NEW.paid_on IS NOT NULL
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

-- Future installments already on an account that is not a card wait too.
UPDATE public.transactions t
SET awaiting_receipt = true
FROM public.households h, public.accounts a
WHERE h.id = t.household_id AND a.id = t.account_id
  AND t.type = 'expense' AND a.type <> 'credit_card'
  AND t.deleted_at IS NULL AND t.paid_on IS NULL AND t.installment_plan_id IS NOT NULL
  AND t.occurred_on > (now() AT TIME ZONE h.timezone)::date;

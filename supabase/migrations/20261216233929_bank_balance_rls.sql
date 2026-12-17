-- Bank balance follows the bank (ADR-063). The app keeps computing balances
-- from entries (initial balance + entries), so to make a linked account show
-- what the bank says, this moves the account's initial balance by the
-- difference. Checking/savings: today's balance becomes the bank balance.
-- Cards: the committed balance (all purchases including future installments)
-- becomes minus the used limit, and the card limit follows the bank.
--
-- SECURITY DEFINER because editors may feed a shared account they cannot edit
-- (ADR-013): the caller must own the link and be allowed to link that account.
CREATE OR REPLACE FUNCTION public.apply_bank_balance(p_link_id uuid, p_balance_minor bigint, p_limit_minor bigint)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_household uuid;
  v_account uuid;
  v_type text;
  v_today date;
  v_balance bigint;
  v_committed bigint;
  v_delta bigint;
BEGIN
  SELECT l.household_id, l.account_id INTO v_household, v_account
  FROM public.bank_account_links l
  JOIN public.bank_connections c ON c.id = l.connection_id
  WHERE l.id = p_link_id AND c.user_id = (SELECT auth.uid());
  IF v_account IS NULL OR NOT private.mfa_satisfied() OR NOT private.can_link_bank_account(v_household, v_account) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  IF p_balance_minor IS NULL OR abs(p_balance_minor) >= 100000000000000
     OR (p_limit_minor IS NOT NULL AND (p_limit_minor < 0 OR p_limit_minor >= 100000000000000)) THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;

  SELECT a.type INTO v_type FROM public.accounts a WHERE a.id = v_account FOR UPDATE;
  SELECT (now() AT TIME ZONE h.timezone)::date INTO v_today FROM public.households h WHERE h.id = v_household;
  SELECT b.balance_minor, b.committed_minor INTO v_balance, v_committed
  FROM public.account_balances(v_household, v_today) b WHERE b.account_id = v_account;

  v_delta := p_balance_minor - CASE WHEN v_type = 'credit_card' THEN v_committed ELSE v_balance END;
  IF v_delta <> 0 THEN
    UPDATE public.accounts SET initial_balance_minor = initial_balance_minor + v_delta WHERE id = v_account;
  END IF;
  IF v_type = 'credit_card' AND p_limit_minor IS NOT NULL AND p_limit_minor > 0 THEN
    UPDATE public.credit_card_details SET limit_minor = p_limit_minor
    WHERE account_id = v_account AND limit_minor IS DISTINCT FROM p_limit_minor;
  END IF;
  UPDATE public.bank_account_links
  SET bank_balance_minor = p_balance_minor, bank_balance_at = now()
  WHERE id = p_link_id;
  RETURN v_delta;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_bank_balance(uuid, bigint, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_bank_balance(uuid, bigint, bigint) TO authenticated;

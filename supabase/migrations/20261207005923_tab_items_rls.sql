-- Running tabs ("conta acumulada", ADR-057): items noted on one expense during
-- the month (e.g. the bakery), paid in one go. The entry's amount is always the
-- sum of its items, so reports, budgets, the month forecast and "mark as paid"
-- keep working on the entry as before.

-- ---------------------------------------------------------------------------
-- Integrity
-- ---------------------------------------------------------------------------

-- Items go on a live, unsplit expense that is not an installment, and belong
-- to the entry's household.
CREATE OR REPLACE FUNCTION private.validate_transaction_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_txn public.transactions;
BEGIN
  SELECT * INTO v_txn FROM public.transactions t WHERE t.id = NEW.transaction_id;
  IF NOT FOUND OR v_txn.household_id <> NEW.household_id THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = '22023';
  END IF;
  IF v_txn.type <> 'expense' OR v_txn.split_mode IS NOT NULL OR v_txn.installment_plan_id IS NOT NULL
    OR v_txn.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'invalid_tab' USING ERRCODE = '22023';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := (SELECT auth.uid());
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transaction_items_validate
  BEFORE INSERT OR UPDATE ON public.transaction_items
  FOR EACH ROW EXECUTE FUNCTION private.validate_transaction_item();

-- Keeps the entry's amount equal to the sum of its items. Removing the last
-- item is refused: delete the entry instead.
CREATE OR REPLACE FUNCTION private.sync_tab_total()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid := coalesce(NEW.transaction_id, OLD.transaction_id);
  v_count integer;
  v_sum bigint;
BEGIN
  SELECT count(*), coalesce(sum(i.amount_minor), 0) INTO v_count, v_sum
  FROM public.transaction_items i WHERE i.transaction_id = v_id;
  IF v_count = 0 THEN
    -- The entry itself is being deleted (cascade): nothing to keep in sync.
    IF NOT EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = v_id) THEN
      RETURN NULL;
    END IF;
    RAISE EXCEPTION 'last_tab_item' USING ERRCODE = '22023';
  END IF;
  UPDATE public.transactions SET amount_minor = v_sum
  WHERE id = v_id AND amount_minor IS DISTINCT FROM v_sum;
  RETURN NULL;
END;
$$;

CREATE TRIGGER transaction_items_sync_total
  AFTER INSERT OR UPDATE OF amount_minor OR DELETE ON public.transaction_items
  FOR EACH ROW EXECUTE FUNCTION private.sync_tab_total();

-- While an entry has items, its amount comes from them: it cannot be typed in,
-- split, or turned into another kind of entry.
CREATE OR REPLACE FUNCTION private.guard_tab_transaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
  v_sum bigint;
BEGIN
  SELECT count(*), coalesce(sum(i.amount_minor), 0) INTO v_count, v_sum
  FROM public.transaction_items i WHERE i.transaction_id = NEW.id;
  IF v_count = 0 THEN
    RETURN NEW;
  END IF;
  IF NEW.amount_minor <> v_sum OR NEW.type <> 'expense' OR NEW.split_mode IS NOT NULL
    OR NEW.installment_plan_id IS NOT NULL THEN
    RAISE EXCEPTION 'invalid_tab' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transactions_guard_tab
  BEFORE UPDATE OF amount_minor, type, split_mode, installment_plan_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION private.guard_tab_transaction();

REVOKE ALL ON FUNCTION
  private.validate_transaction_item(),
  private.sync_tab_total(),
  private.guard_tab_transaction()
FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- Grants and policies: items follow their entry (visible when the entry is,
-- changed by whoever may edit the entry).
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE public.transaction_items FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.transaction_items TO authenticated;
GRANT UPDATE (amount_minor, occurred_on, note) ON TABLE public.transaction_items TO authenticated;

CREATE POLICY transaction_items_select_visible ON public.transaction_items
  FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id));
CREATE POLICY transaction_items_insert_editor ON public.transaction_items
  FOR INSERT TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));
CREATE POLICY transaction_items_update_editor ON public.transaction_items
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));
CREATE POLICY transaction_items_delete_editor ON public.transaction_items
  FOR DELETE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));

-- Two-step verification applies here too (ADR-046).
CREATE POLICY require_mfa ON public.transaction_items AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

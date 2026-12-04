-- Investments tracked by hand and the net worth page (ADR-048). Investments
-- are owned like accounts: shared ones are managed with accounts.manage_shared,
-- personal ones only by their member (private.can_manage_account). Every
-- member sees them, as with account balances on the household wallet.

CREATE TRIGGER investments_set_updated_at
  BEFORE UPDATE ON public.investments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Author is the caller; personal investments belong to a member; household,
-- ownership and owner never change.
CREATE OR REPLACE FUNCTION private.validate_investment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce((SELECT auth.uid()), NEW.created_by);
    IF (SELECT auth.uid()) IS NOT NULL THEN
      NEW.created_at := now();
      NEW.updated_at := now();
      NEW.archived_at := NULL;
    END IF;
    IF NEW.ownership = 'personal' AND NOT EXISTS (
      SELECT 1 FROM public.household_members m
      WHERE m.household_id = NEW.household_id AND m.user_id = NEW.owner_user_id
    ) THEN
      RAISE EXCEPTION 'invalid_owner' USING ERRCODE = '22023';
    END IF;
  ELSIF NEW.household_id <> OLD.household_id OR NEW.ownership <> OLD.ownership
     OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER investments_validate
  BEFORE INSERT OR UPDATE ON public.investments
  FOR EACH ROW EXECUTE FUNCTION private.validate_investment();

-- Entries: author is the caller; archived investments take no new entries.
CREATE OR REPLACE FUNCTION private.validate_investment_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.created_by := coalesce((SELECT auth.uid()), NEW.created_by);
  IF (SELECT auth.uid()) IS NOT NULL THEN
    NEW.created_at := now();
  END IF;
  IF EXISTS (SELECT 1 FROM public.investments i WHERE i.id = NEW.investment_id AND i.archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'investment_archived' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER investment_entries_validate
  BEFORE INSERT ON public.investment_entries
  FOR EACH ROW EXECUTE FUNCTION private.validate_investment_entry();

-- Touch the investment so "last updated" follows its newest entry.
CREATE OR REPLACE FUNCTION private.touch_investment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.investments SET updated_at = now()
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.investment_id ELSE NEW.investment_id END;
  RETURN NULL;
END;
$$;

CREATE TRIGGER investment_entries_touch_investment
  AFTER INSERT OR DELETE ON public.investment_entries
  FOR EACH ROW EXECUTE FUNCTION private.touch_investment();

REVOKE EXECUTE ON FUNCTION
  private.validate_investment(),
  private.validate_investment_entry(),
  private.touch_investment()
FROM PUBLIC;

REVOKE ALL ON TABLE public.investments, public.investment_entries FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.investments, public.investment_entries TO authenticated;
GRANT UPDATE (name, kind, color, archived_at) ON TABLE public.investments TO authenticated;

CREATE POLICY investments_select_member ON public.investments
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY investments_insert_capable ON public.investments
  FOR INSERT TO authenticated WITH CHECK (private.can_manage_account(household_id, ownership, owner_user_id));
CREATE POLICY investments_update_capable ON public.investments
  FOR UPDATE TO authenticated
  USING (private.can_manage_account(household_id, ownership, owner_user_id))
  WITH CHECK (private.can_manage_account(household_id, ownership, owner_user_id));
CREATE POLICY investments_delete_capable ON public.investments
  FOR DELETE TO authenticated USING (private.can_manage_account(household_id, ownership, owner_user_id));

CREATE POLICY investment_entries_select_member ON public.investment_entries
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY investment_entries_insert_capable ON public.investment_entries
  FOR INSERT TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.investments i
    WHERE i.id = investment_id AND i.household_id = investment_entries.household_id
      AND private.can_manage_account(i.household_id, i.ownership, i.owner_user_id)
  ));
CREATE POLICY investment_entries_delete_capable ON public.investment_entries
  FOR DELETE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.investments i
    WHERE i.id = investment_id AND private.can_manage_account(i.household_id, i.ownership, i.owner_user_id)
  ));

-- Bank sync through Open Finance (ADR-056). Connections are personal: each
-- member keeps their own provider credentials (the free personal plans only
-- cover the holder's own accounts), and nobody else in the household can see
-- or use them. Imported entries go through import_batches like files do.

CREATE TRIGGER bank_connections_set_updated_at
  BEFORE UPDATE ON public.bank_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- The owner is the caller; household and owner never change.
CREATE OR REPLACE FUNCTION private.validate_bank_connection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (SELECT auth.uid()) IS NOT NULL THEN
      NEW.user_id := (SELECT auth.uid());
      NEW.created_at := now();
      NEW.updated_at := now();
    END IF;
  ELSIF NEW.household_id <> OLD.household_id OR NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER bank_connections_validate
  BEFORE INSERT OR UPDATE ON public.bank_connections
  FOR EACH ROW EXECUTE FUNCTION private.validate_bank_connection();

-- A link feeds an account the member may add entries to: a shared account or
-- one of their own personal accounts, not archived.
CREATE OR REPLACE FUNCTION private.can_link_bank_account(p_household uuid, p_account uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.can(p_household, 'transactions.create') AND EXISTS (
    SELECT 1 FROM public.accounts a
    WHERE a.id = p_account AND a.household_id = p_household AND a.archived_at IS NULL
      AND (a.ownership = 'shared' OR a.owner_user_id = (SELECT auth.uid()))
  );
$$;

REVOKE EXECUTE ON FUNCTION private.validate_bank_connection(), private.can_link_bank_account(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_link_bank_account(uuid, uuid) TO authenticated;

REVOKE ALL ON TABLE public.bank_connections, public.bank_account_links FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.bank_connections, public.bank_account_links TO authenticated;
GRANT UPDATE (client_id, client_secret_enc, item_ids, auto_import, last_synced_at, last_error)
  ON TABLE public.bank_connections TO authenticated;
GRANT UPDATE (account_id, label, last_synced_at) ON TABLE public.bank_account_links TO authenticated;

CREATE POLICY bank_connections_own ON public.bank_connections
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.is_member(household_id))
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_member(household_id));

CREATE POLICY bank_account_links_select_own ON public.bank_account_links
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.bank_connections c
    WHERE c.id = connection_id AND c.user_id = (SELECT auth.uid())
  ));
CREATE POLICY bank_account_links_insert_own ON public.bank_account_links
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bank_connections c
      WHERE c.id = connection_id AND c.household_id = bank_account_links.household_id
        AND c.user_id = (SELECT auth.uid())
    )
    AND private.can_link_bank_account(household_id, account_id)
  );
CREATE POLICY bank_account_links_update_own ON public.bank_account_links
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.bank_connections c
    WHERE c.id = connection_id AND c.user_id = (SELECT auth.uid())
  ))
  WITH CHECK (private.can_link_bank_account(household_id, account_id));
CREATE POLICY bank_account_links_delete_own ON public.bank_account_links
  FOR DELETE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.bank_connections c
    WHERE c.id = connection_id AND c.user_id = (SELECT auth.uid())
  ));

-- Two-step verification applies here too (ADR-046).
CREATE POLICY require_mfa ON public.bank_connections AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));
CREATE POLICY require_mfa ON public.bank_account_links AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

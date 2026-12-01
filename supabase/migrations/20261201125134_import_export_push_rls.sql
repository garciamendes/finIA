-- Phase 6: statement imports, merchant → category learning, exports audit and
-- web push. Permissions come from private.can() (ADR-013).

-- ---------------------------------------------------------------------------
-- Import batches
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.validate_import_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_account public.accounts;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(v_uid, NEW.created_by);
    IF v_uid IS NOT NULL THEN
      NEW.created_at := now();
      NEW.undone_at := NULL;
    END IF;
    SELECT * INTO v_account FROM public.accounts a WHERE a.id = NEW.account_id;
    IF v_account.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'account_archived' USING ERRCODE = '22023';
    END IF;
    IF v_uid IS NOT NULL AND v_account.ownership = 'personal' AND v_account.owner_user_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- Only undo is allowed, once.
  IF OLD.undone_at IS NOT NULL OR NEW.undone_at IS NULL THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  NEW.undone_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER import_batches_validate
  BEFORE INSERT OR UPDATE ON public.import_batches
  FOR EACH ROW EXECUTE FUNCTION private.validate_import_batch();

-- ---------------------------------------------------------------------------
-- Merchant → category map
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.validate_merchant_category()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.categories c WHERE c.id = NEW.category_id AND c.kind = NEW.kind AND c.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'invalid_category' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER merchant_category_map_validate
  BEFORE INSERT OR UPDATE ON public.merchant_category_map
  FOR EACH ROW EXECUTE FUNCTION private.validate_merchant_category();

-- ---------------------------------------------------------------------------
-- Notification preferences (own row only)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.validate_notification_preferences()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.user_id := coalesce(v_uid, NEW.user_id);
  ELSIF NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER notification_preferences_validate
  BEFORE INSERT OR UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION private.validate_notification_preferences();

-- ---------------------------------------------------------------------------
-- Push subscriptions: saved through an RPC, because the same browser endpoint
-- moves to whoever subscribes on it last (signing in as someone else).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_id uuid;
BEGIN
  INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  VALUES (v_uid, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 200))
  ON CONFLICT (endpoint) DO UPDATE
    SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent, created_at = now(), last_success_at = NULL
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- Exports are audited. CSV of what the member can see: any member.
-- Full backup: owners (data.export).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.log_export(p_household_id uuid, p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_user();
  IF p_kind NOT IN ('transactions_csv', 'backup') THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = '22023';
  END IF;
  IF NOT private.is_member(p_household_id)
    OR (p_kind = 'backup' AND NOT private.can(p_household_id, 'data.export')) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM private.audit(p_household_id, 'data.exported', NULL, jsonb_build_object('kind', p_kind));
END;
$$;

REVOKE EXECUTE ON FUNCTION
  private.validate_import_batch(),
  private.validate_merchant_category(),
  private.validate_notification_preferences()
FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION
  public.save_push_subscription(text, text, text, text),
  public.log_export(uuid, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.save_push_subscription(text, text, text, text),
  public.log_export(uuid, text)
TO authenticated;

-- ---------------------------------------------------------------------------
-- Grants and policies
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE
  public.import_batches, public.merchant_category_map, public.push_subscriptions,
  public.notification_preferences, public.notification_log
FROM anon, authenticated;

GRANT SELECT, INSERT ON TABLE public.import_batches, public.merchant_category_map TO authenticated;
GRANT UPDATE (undone_at) ON TABLE public.import_batches TO authenticated;
GRANT UPDATE (category_id, hits) ON TABLE public.merchant_category_map TO authenticated;
GRANT SELECT, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT SELECT, INSERT ON TABLE public.notification_preferences TO authenticated;
GRANT UPDATE (bills, budgets, invites, goals) ON TABLE public.notification_preferences TO authenticated;
-- notification_log: server only (no grants).

CREATE POLICY import_batches_select_member ON public.import_batches
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY import_batches_insert_capable ON public.import_batches
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'transactions.create'));
-- The importer undoes their own import; owners can undo any.
CREATE POLICY import_batches_update_author ON public.import_batches
  FOR UPDATE TO authenticated
  USING (
    (created_by = (SELECT auth.uid()) AND private.can(household_id, 'transactions.edit_own'))
    OR private.can(household_id, 'transactions.edit_any')
  );

CREATE POLICY merchant_category_map_select_member ON public.merchant_category_map
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY merchant_category_map_insert_capable ON public.merchant_category_map
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'transactions.create'));
CREATE POLICY merchant_category_map_update_capable ON public.merchant_category_map
  FOR UPDATE TO authenticated
  USING (private.can(household_id, 'transactions.create'))
  WITH CHECK (private.can(household_id, 'transactions.create'));

CREATE POLICY push_subscriptions_select_own ON public.push_subscriptions
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY push_subscriptions_delete_own ON public.push_subscriptions
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

CREATE POLICY notification_preferences_select_own ON public.notification_preferences
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY notification_preferences_insert_own ON public.notification_preferences
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY notification_preferences_update_own ON public.notification_preferences
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

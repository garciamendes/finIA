-- Phase 3: RLS, integrity triggers, edit history, default categories and the
-- attachments Storage bucket for accounts, categories, transactions, tags and
-- attachments. Permissions come from private.can() (capability map, ADR-013).

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Who may change a transaction: its author (transactions.edit_own) or anyone
-- with transactions.edit_any.
CREATE OR REPLACE FUNCTION private.can_edit_transaction(p_household_id uuid, p_created_by uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.can(p_household_id, 'transactions.edit_any')
    OR (p_created_by = (SELECT auth.uid()) AND private.can(p_household_id, 'transactions.edit_own'))
$$;

-- Shared accounts are managed by accounts.manage_shared; personal accounts
-- only by the member they belong to.
CREATE OR REPLACE FUNCTION private.can_manage_account(p_household_id uuid, p_ownership text, p_owner_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE p_ownership
    WHEN 'shared' THEN private.can(p_household_id, 'accounts.manage_shared')
    WHEN 'personal' THEN p_owner_user_id = (SELECT auth.uid()) AND private.can(p_household_id, 'accounts.create_personal')
    ELSE false
  END
$$;

-- Casts text to uuid, NULL when malformed (used on Storage object paths).
CREATE OR REPLACE FUNCTION private.try_uuid(p_value text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
BEGIN
  RETURN p_value::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  private.can_edit_transaction(uuid, uuid),
  private.can_manage_account(uuid, text, uuid),
  private.try_uuid(text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  private.can_edit_transaction(uuid, uuid),
  private.can_manage_account(uuid, text, uuid),
  private.try_uuid(text)
TO authenticated;

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------

CREATE TRIGGER accounts_set_updated_at
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Accounts: author is the caller; personal accounts belong to a member;
-- household, type and ownership never change.
CREATE OR REPLACE FUNCTION private.validate_account()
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
  ELSIF NEW.household_id <> OLD.household_id OR NEW.type <> OLD.type OR NEW.ownership <> OLD.ownership
     OR NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  IF NEW.ownership = 'personal' AND TG_OP = 'INSERT' AND NOT EXISTS (
    SELECT 1 FROM public.household_members m
    WHERE m.household_id = NEW.household_id AND m.user_id = NEW.owner_user_id
  ) THEN
    RAISE EXCEPTION 'invalid_owner' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER accounts_validate
  BEFORE INSERT OR UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION private.validate_account();

-- Credit card details only for credit card accounts.
CREATE OR REPLACE FUNCTION private.validate_credit_card_details()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = NEW.account_id AND a.type = 'credit_card') THEN
    RAISE EXCEPTION 'not_a_credit_card' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER credit_card_details_validate
  BEFORE INSERT OR UPDATE ON public.credit_card_details
  FOR EACH ROW EXECUTE FUNCTION private.validate_credit_card_details();

-- Categories: two levels at most, children share the parent's kind.
CREATE OR REPLACE FUNCTION private.validate_category()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_parent public.categories;
BEGIN
  IF TG_OP = 'INSERT' AND (SELECT auth.uid()) IS NOT NULL THEN
    NEW.created_at := now();
    NEW.archived_at := NULL;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.household_id <> OLD.household_id OR NEW.kind <> OLD.kind) THEN
    RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO v_parent FROM public.categories c WHERE c.id = NEW.parent_id;
    IF v_parent.parent_id IS NOT NULL OR v_parent.kind <> NEW.kind THEN
      RAISE EXCEPTION 'invalid_parent' USING ERRCODE = '22023';
    END IF;
    IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM public.categories c WHERE c.parent_id = NEW.id) THEN
      RAISE EXCEPTION 'invalid_parent' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER categories_validate
  BEFORE INSERT OR UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION private.validate_category();

-- Transactions: author and household are fixed; the category matches the
-- type; archived accounts/categories and other members' personal accounts
-- cannot receive new entries.
CREATE OR REPLACE FUNCTION private.validate_transaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_account public.accounts;
  v_category public.categories;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(v_uid, NEW.created_by);
    NEW.deleted_at := NULL;
    NEW.deleted_by := NULL;
    IF v_uid IS NOT NULL THEN
      NEW.created_at := now();
      NEW.updated_at := now();
    END IF;
  ELSE
    IF NEW.id <> OLD.id OR NEW.household_id <> OLD.household_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'immutable_field' USING ERRCODE = '22023';
    END IF;
    NEW.updated_at := now();
    IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL THEN
      NEW.deleted_at := now();
      NEW.deleted_by := v_uid;
    ELSIF NEW.deleted_at IS NULL THEN
      NEW.deleted_by := NULL;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.account_id <> OLD.account_id THEN
    SELECT * INTO v_account FROM public.accounts a WHERE a.id = NEW.account_id;
    IF v_account.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'account_archived' USING ERRCODE = '22023';
    END IF;
    IF v_uid IS NOT NULL AND v_account.ownership = 'personal' AND v_account.owner_user_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.to_account_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.to_account_id IS DISTINCT FROM OLD.to_account_id) THEN
    SELECT * INTO v_account FROM public.accounts a WHERE a.id = NEW.to_account_id;
    IF v_account.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'account_archived' USING ERRCODE = '22023';
    END IF;
    IF v_uid IS NOT NULL AND v_account.ownership = 'personal' AND v_account.owner_user_id IS DISTINCT FROM v_uid THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.category_id IS NOT NULL THEN
    SELECT * INTO v_category FROM public.categories c WHERE c.id = NEW.category_id;
    IF v_category.kind <> NEW.type THEN
      RAISE EXCEPTION 'invalid_category' USING ERRCODE = '22023';
    END IF;
    IF v_category.archived_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.category_id IS DISTINCT FROM OLD.category_id) THEN
      RAISE EXCEPTION 'category_archived' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER transactions_validate
  BEFORE INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION private.validate_transaction();

-- Edit history: one event per insert/update, with the changed fields.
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
      'type', 'amount_minor', 'account_id', 'to_account_id', 'category_id', 'occurred_on', 'description', 'notes'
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

CREATE TRIGGER transactions_log_event
  AFTER INSERT OR UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION private.log_transaction_event();

-- Attachments: author is the caller; the object path is <household>/<transaction>/<file>.
CREATE OR REPLACE FUNCTION private.validate_attachment()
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
  IF NEW.storage_path NOT LIKE NEW.household_id::text || '/' || NEW.transaction_id::text || '/%' THEN
    RAISE EXCEPTION 'invalid_path' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER attachments_validate
  BEFORE INSERT ON public.attachments
  FOR EACH ROW EXECUTE FUNCTION private.validate_attachment();

-- Tags and card details: only server-owned timestamp to force.
CREATE OR REPLACE FUNCTION private.force_created_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.created_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER tags_force_created_at
  BEFORE INSERT ON public.tags
  FOR EACH ROW EXECUTE FUNCTION private.force_created_at();

-- ---------------------------------------------------------------------------
-- Grants (allow-list) and RLS policies
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE
  public.accounts, public.credit_card_details, public.categories, public.transactions,
  public.tags, public.transaction_tags, public.attachments, public.transaction_events
FROM anon, authenticated;

GRANT SELECT ON TABLE
  public.accounts, public.credit_card_details, public.categories, public.transactions,
  public.tags, public.transaction_tags, public.attachments, public.transaction_events
TO authenticated;

-- INSERT is granted on whole tables (Drizzle lists every column, using DEFAULT
-- for missing ones); the BEFORE INSERT triggers force the server-owned columns
-- (author, timestamps, archive/delete markers). UPDATE stays column-limited.
GRANT INSERT ON TABLE
  public.accounts, public.credit_card_details, public.categories, public.transactions,
  public.tags, public.transaction_tags, public.attachments
TO authenticated;
GRANT UPDATE (name, initial_balance_minor, color, archived_at) ON TABLE public.accounts TO authenticated;
GRANT UPDATE (closing_day, due_day, limit_minor) ON TABLE public.credit_card_details TO authenticated;
GRANT UPDATE (parent_id, name, icon, color, sort_order, archived_at) ON TABLE public.categories TO authenticated;
GRANT UPDATE (type, amount_minor, account_id, to_account_id, category_id, occurred_on, description, notes, deleted_at)
  ON TABLE public.transactions TO authenticated;
GRANT DELETE ON TABLE public.transaction_tags, public.attachments TO authenticated;

-- Accounts
CREATE POLICY accounts_select_member ON public.accounts
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY accounts_insert_capable ON public.accounts
  FOR INSERT TO authenticated WITH CHECK (private.can_manage_account(household_id, ownership, owner_user_id));
CREATE POLICY accounts_update_capable ON public.accounts
  FOR UPDATE TO authenticated
  USING (private.can_manage_account(household_id, ownership, owner_user_id))
  WITH CHECK (private.can_manage_account(household_id, ownership, owner_user_id));

CREATE POLICY credit_card_details_select_member ON public.credit_card_details
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY credit_card_details_write_capable ON public.credit_card_details
  FOR INSERT TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.accounts a
    WHERE a.id = account_id AND private.can_manage_account(a.household_id, a.ownership, a.owner_user_id)
  ));
CREATE POLICY credit_card_details_update_capable ON public.credit_card_details
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.accounts a
    WHERE a.id = account_id AND private.can_manage_account(a.household_id, a.ownership, a.owner_user_id)
  ));

-- Categories
CREATE POLICY categories_select_member ON public.categories
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY categories_insert_capable ON public.categories
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'categories.edit'));
CREATE POLICY categories_update_capable ON public.categories
  FOR UPDATE TO authenticated
  USING (private.can(household_id, 'categories.edit'))
  WITH CHECK (private.can(household_id, 'categories.edit'));

-- Transactions (soft delete = UPDATE of deleted_at; no DELETE grant)
CREATE POLICY transactions_select_member ON public.transactions
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY transactions_insert_capable ON public.transactions
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'transactions.create'));
CREATE POLICY transactions_update_capable ON public.transactions
  FOR UPDATE TO authenticated
  USING (private.can_edit_transaction(household_id, created_by))
  WITH CHECK (private.can_edit_transaction(household_id, created_by));

-- Tags
CREATE POLICY tags_select_member ON public.tags
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY tags_insert_capable ON public.tags
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'transactions.create'));

CREATE POLICY transaction_tags_select_member ON public.transaction_tags
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY transaction_tags_insert_editor ON public.transaction_tags
  FOR INSERT TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));
CREATE POLICY transaction_tags_delete_editor ON public.transaction_tags
  FOR DELETE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));

-- Attachments
CREATE POLICY attachments_select_member ON public.attachments
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY attachments_insert_editor ON public.attachments
  FOR INSERT TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));
CREATE POLICY attachments_delete_editor ON public.attachments
  FOR DELETE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id = transaction_id AND private.can_edit_transaction(t.household_id, t.created_by)
  ));

-- Edit history: read-only for members, written by the trigger.
CREATE POLICY transaction_events_select_member ON public.transaction_events
  FOR SELECT TO authenticated USING (private.is_member(household_id));

-- ---------------------------------------------------------------------------
-- Storage: private bucket for receipts, path <household>/<transaction>/<file>
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'attachments', 'attachments', false, 10485760,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY attachments_objects_select_member ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'attachments'
    AND private.is_member(private.try_uuid((storage.foldername(name))[1]))
  );

CREATE POLICY attachments_objects_insert_editor ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'attachments'
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = private.try_uuid((storage.foldername(name))[2])
        AND t.household_id = private.try_uuid((storage.foldername(name))[1])
        AND private.can_edit_transaction(t.household_id, t.created_by)
    )
  );

CREATE POLICY attachments_objects_delete_editor ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'attachments'
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id = private.try_uuid((storage.foldername(name))[2])
        AND t.household_id = private.try_uuid((storage.foldername(name))[1])
        AND private.can_edit_transaction(t.household_id, t.created_by)
    )
  );

-- ---------------------------------------------------------------------------
-- Defaults for new households: categories in the creator's language and one
-- shared account, so quick entry works right away.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.seed_household_defaults(p_household_id uuid, p_locale text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_pt boolean := p_locale = 'pt-BR';
  v_row record;
  v_parent uuid;
  v_order int := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.categories c WHERE c.household_id = p_household_id) THEN
    RETURN;
  END IF;

  -- kind, parent key, en, pt-BR, icon, color
  FOR v_row IN
    SELECT * FROM (VALUES
      ('expense', NULL, 'Housing', 'Moradia', 'house', 'indigo'),
      ('expense', 'Housing', 'Rent', 'Aluguel', 'key-round', 'indigo'),
      ('expense', 'Housing', 'Utilities', 'Contas da casa', 'plug', 'indigo'),
      ('expense', 'Housing', 'Internet & phone', 'Internet e celular', 'wifi', 'indigo'),
      ('expense', NULL, 'Groceries', 'Mercado', 'shopping-cart', 'green'),
      ('expense', NULL, 'Restaurants', 'Restaurantes', 'utensils', 'orange'),
      ('expense', NULL, 'Transport', 'Transporte', 'car', 'sky'),
      ('expense', 'Transport', 'Fuel', 'Combustível', 'fuel', 'sky'),
      ('expense', 'Transport', 'Public transport', 'Transporte público', 'bus', 'sky'),
      ('expense', 'Transport', 'Ride-hailing', 'Aplicativos de corrida', 'car-taxi-front', 'sky'),
      ('expense', NULL, 'Health', 'Saúde', 'heart-pulse', 'rose'),
      ('expense', 'Health', 'Pharmacy', 'Farmácia', 'pill', 'rose'),
      ('expense', 'Health', 'Health insurance', 'Plano de saúde', 'shield-plus', 'rose'),
      ('expense', NULL, 'Education', 'Educação', 'graduation-cap', 'violet'),
      ('expense', NULL, 'Leisure', 'Lazer', 'party-popper', 'fuchsia'),
      ('expense', NULL, 'Shopping', 'Compras', 'shopping-bag', 'pink'),
      ('expense', NULL, 'Subscriptions', 'Assinaturas', 'repeat', 'cyan'),
      ('expense', NULL, 'Personal care', 'Cuidados pessoais', 'sparkles', 'amber'),
      ('expense', NULL, 'Pets', 'Pets', 'paw-print', 'lime'),
      ('expense', NULL, 'Taxes & fees', 'Impostos e taxas', 'landmark', 'slate'),
      ('expense', NULL, 'Gifts & donations', 'Presentes e doações', 'gift', 'red'),
      ('expense', NULL, 'Other expenses', 'Outras despesas', 'circle-ellipsis', 'slate'),
      ('income', NULL, 'Salary', 'Salário', 'briefcase', 'green'),
      ('income', NULL, 'Freelance', 'Freelance', 'laptop', 'teal'),
      ('income', NULL, 'Investments', 'Investimentos', 'trending-up', 'blue'),
      ('income', NULL, 'Refunds', 'Reembolsos', 'undo-2', 'cyan'),
      ('income', NULL, 'Other income', 'Outras receitas', 'circle-ellipsis', 'slate')
    ) AS d(kind, parent, en, pt, icon, color)
  LOOP
    v_order := v_order + 1;
    v_parent := NULL;
    IF v_row.parent IS NOT NULL THEN
      SELECT c.id INTO v_parent FROM public.categories c
      WHERE c.household_id = p_household_id AND c.parent_id IS NULL AND c.kind = v_row.kind
        AND c.name = CASE WHEN v_pt THEN (
          SELECT p.pt FROM (VALUES
            ('Housing', 'Moradia'), ('Transport', 'Transporte'), ('Health', 'Saúde')
          ) AS p(en, pt) WHERE p.en = v_row.parent
        ) ELSE v_row.parent END;
    END IF;
    INSERT INTO public.categories (household_id, parent_id, kind, name, icon, color, sort_order)
    VALUES (p_household_id, v_parent, v_row.kind, CASE WHEN v_pt THEN v_row.pt ELSE v_row.en END,
            v_row.icon, v_row.color, v_order);
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.household_id = p_household_id) THEN
    INSERT INTO public.accounts (household_id, name, type, ownership, color, created_by)
    SELECT p_household_id, CASE WHEN v_pt THEN 'Conta principal' ELSE 'Main account' END, 'checking', 'shared', 'indigo',
           h.created_by
    FROM public.households h WHERE h.id = p_household_id;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.seed_household_defaults(uuid, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.create_household(p_name text, p_currency text, p_timezone text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_id uuid;
BEGIN
  INSERT INTO public.households (name, currency, timezone, created_by)
  VALUES (p_name, upper(p_currency), p_timezone, v_uid)
  RETURNING id INTO v_id;

  INSERT INTO public.household_members (household_id, user_id, role) VALUES (v_id, v_uid, 'owner');
  UPDATE public.profiles SET current_household_id = v_id WHERE id = v_uid;
  PERFORM private.seed_household_defaults(v_id, (SELECT p.locale FROM public.profiles p WHERE p.id = v_uid));
  PERFORM private.audit(v_id, 'household.created', NULL, jsonb_build_object('name', btrim(p_name)));
  RETURN v_id;
END;
$$;

-- Backfill households created before this migration.
SELECT private.seed_household_defaults(h.id, coalesce(p.locale, 'en'))
FROM public.households h
LEFT JOIN public.profiles p ON p.id = h.created_by;

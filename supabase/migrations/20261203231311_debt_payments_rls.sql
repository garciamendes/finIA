-- "Mark as paid" and proof of payment for debts (ADR-043).

-- A payment can point at the registered debt it pays off: same household,
-- same two people, and the referenced row must be a debt.
CREATE OR REPLACE FUNCTION private.validate_settlement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_debt public.settlements;
BEGIN
  NEW.created_by := coalesce((SELECT auth.uid()), NEW.created_by);
  IF (SELECT auth.uid()) IS NOT NULL THEN
    NEW.created_at := now();
  END IF;
  IF NOT private.is_household_member(NEW.household_id, NEW.from_user_id)
    OR NOT private.is_household_member(NEW.household_id, NEW.to_user_id) THEN
    RAISE EXCEPTION 'invalid_member' USING ERRCODE = '22023';
  END IF;
  IF NEW.settles_id IS NOT NULL THEN
    SELECT * INTO v_debt FROM public.settlements WHERE id = NEW.settles_id;
    IF NOT FOUND OR v_debt.kind <> 'debt' OR v_debt.household_id <> NEW.household_id
      OR v_debt.from_user_id <> NEW.from_user_id OR v_debt.to_user_id <> NEW.to_user_id THEN
      RAISE EXCEPTION 'invalid_debt' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Who may add or remove proof for a settlement: one of its two people, its
-- author, or an owner; and only with the capability to record settlements.
CREATE OR REPLACE FUNCTION private.can_manage_settlement(p_settlement_id uuid, p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.settlements s
    WHERE s.id = p_settlement_id
      AND s.household_id = p_household_id
      AND private.can(s.household_id, 'settlements.record')
      AND (
        (SELECT auth.uid()) IN (s.from_user_id, s.to_user_id, s.created_by)
        OR private.can(s.household_id, 'transactions.edit_any')
      )
  )
$$;

REVOKE ALL ON FUNCTION private.can_manage_settlement(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_settlement(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.validate_settlement_receipt()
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
  IF NOT EXISTS (
    SELECT 1 FROM public.settlements s WHERE s.id = NEW.settlement_id AND s.household_id = NEW.household_id
  ) THEN
    RAISE EXCEPTION 'invalid_settlement' USING ERRCODE = '22023';
  END IF;
  IF NEW.storage_path NOT LIKE NEW.household_id::text || '/settlements/' || NEW.settlement_id::text || '/%' THEN
    RAISE EXCEPTION 'invalid_path' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER settlement_receipts_validate
  BEFORE INSERT ON public.settlement_receipts
  FOR EACH ROW EXECUTE FUNCTION private.validate_settlement_receipt();

REVOKE ALL ON TABLE public.settlement_receipts FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.settlement_receipts TO authenticated;

CREATE POLICY settlement_receipts_select_member ON public.settlement_receipts
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY settlement_receipts_insert_party ON public.settlement_receipts
  FOR INSERT TO authenticated WITH CHECK (private.can_manage_settlement(settlement_id, household_id));
CREATE POLICY settlement_receipts_delete_party ON public.settlement_receipts
  FOR DELETE TO authenticated USING (private.can_manage_settlement(settlement_id, household_id));

-- Storage: same private bucket, path <household>/settlements/<settlement>/<file>.
-- The transaction policies never match these paths ("settlements" is not a uuid).
CREATE POLICY settlement_receipts_objects_select_member ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'attachments'
    AND (storage.foldername(name))[2] = 'settlements'
    AND private.is_member(private.try_uuid((storage.foldername(name))[1]))
  );

CREATE POLICY settlement_receipts_objects_insert_party ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'attachments'
    AND (storage.foldername(name))[2] = 'settlements'
    AND private.can_manage_settlement(
      private.try_uuid((storage.foldername(name))[3]),
      private.try_uuid((storage.foldername(name))[1])
    )
  );

CREATE POLICY settlement_receipts_objects_delete_party ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'attachments'
    AND (storage.foldername(name))[2] = 'settlements'
    AND private.can_manage_settlement(
      private.try_uuid((storage.foldername(name))[3]),
      private.try_uuid((storage.foldername(name))[1])
    )
  );

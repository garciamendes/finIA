-- Household notices (ADR-060): a member writes a short message to one fellow
-- member or to everyone else in the household. One row per recipient. Only the
-- sender and the recipient can see a row; the recipient marks it read; either
-- of them can delete it (the sender "unsends", the recipient clears it).

-- Rows are stamped by the database, never by the caller.
CREATE OR REPLACE FUNCTION private.stamp_household_notice()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.sender_id := (SELECT auth.uid());
  NEW.created_at := now();
  NEW.read_at := NULL;
  NEW.body := btrim(NEW.body);
  RETURN NEW;
END;
$$;

CREATE TRIGGER household_notices_stamp
  BEFORE INSERT ON public.household_notices
  FOR EACH ROW EXECUTE FUNCTION private.stamp_household_notice();

REVOKE ALL ON FUNCTION private.stamp_household_notice() FROM PUBLIC;

REVOKE ALL ON TABLE public.household_notices FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.household_notices TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.household_notices TO authenticated;

CREATE POLICY household_notices_select_own ON public.household_notices
  FOR SELECT TO authenticated
  USING (
    (sender_id = (SELECT auth.uid()) OR recipient_id = (SELECT auth.uid()))
    AND private.is_member(household_id)
  );

-- Any member (viewers too: a notice is not a change to the money) may write to
-- another member of the same household.
CREATE POLICY household_notices_insert_member ON public.household_notices
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (SELECT auth.uid())
    AND recipient_id <> (SELECT auth.uid())
    AND private.is_member(household_id)
    AND EXISTS (
      SELECT 1 FROM public.household_members m
      WHERE m.household_id = household_notices.household_id AND m.user_id = household_notices.recipient_id
    )
  );

CREATE POLICY household_notices_update_recipient ON public.household_notices
  FOR UPDATE TO authenticated
  USING (recipient_id = (SELECT auth.uid()) AND private.is_member(household_id))
  WITH CHECK (recipient_id = (SELECT auth.uid()));

CREATE POLICY household_notices_delete_own ON public.household_notices
  FOR DELETE TO authenticated
  USING (sender_id = (SELECT auth.uid()) OR recipient_id = (SELECT auth.uid()));

-- Two-step verification applies here too (ADR-046).
CREATE POLICY require_mfa ON public.household_notices AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

-- Notice push opt-out.
GRANT UPDATE (notices) ON TABLE public.notification_preferences TO authenticated;

-- Engagement (ADR-046): monthly household challenges and the weekly summary
-- push preference. Streaks and achievements are derived from existing data.

-- Challenges: any member who can add entries (owner, member) starts or drops
-- one; everyone in the household sees them. Progress is computed on read.
CREATE OR REPLACE FUNCTION private.validate_challenge()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.created_by := coalesce((SELECT auth.uid()), NEW.created_by);
  NEW.created_at := now();
  IF NEW.category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories c
    WHERE c.id = NEW.category_id AND c.household_id = NEW.household_id AND c.kind = 'expense'
  ) THEN
    RAISE EXCEPTION 'invalid_category' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER challenges_validate
  BEFORE INSERT ON public.challenges
  FOR EACH ROW EXECUTE FUNCTION private.validate_challenge();

REVOKE EXECUTE ON FUNCTION private.validate_challenge() FROM PUBLIC;

REVOKE ALL ON TABLE public.challenges FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.challenges TO authenticated;

CREATE POLICY challenges_select_member ON public.challenges
  FOR SELECT TO authenticated USING (private.is_member(household_id));
CREATE POLICY challenges_insert_capable ON public.challenges
  FOR INSERT TO authenticated WITH CHECK (private.can(household_id, 'transactions.create'));
CREATE POLICY challenges_delete_capable ON public.challenges
  FOR DELETE TO authenticated USING (private.can(household_id, 'transactions.create'));

-- Weekly summary opt-out.
GRANT UPDATE (weekly) ON TABLE public.notification_preferences TO authenticated;

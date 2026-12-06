-- Subscriptions (ADR-051): detected on read from entries. Each user can hide a
-- detected subscription from their own list and alerts ("not a subscription");
-- the hidden keys are private to that user.

REVOKE ALL ON TABLE public.subscription_dismissals FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.subscription_dismissals TO authenticated;

CREATE POLICY subscription_dismissals_select_own ON public.subscription_dismissals
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.is_member(household_id));
CREATE POLICY subscription_dismissals_insert_own ON public.subscription_dismissals
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_member(household_id));
CREATE POLICY subscription_dismissals_delete_own ON public.subscription_dismissals
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Two-step verification applies here too (ADR-046).
CREATE POLICY require_mfa ON public.subscription_dismissals AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

-- Price increase alerts opt-out.
GRANT UPDATE (subscriptions) ON TABLE public.notification_preferences TO authenticated;

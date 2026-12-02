-- Phase 7: AI. Users can turn AI off for themselves; token usage is read by
-- household members and written only by the server (service connection), so
-- nobody can lower their own count to get around the monthly cap.

GRANT UPDATE (ai_enabled) ON TABLE public.profiles TO authenticated;

REVOKE ALL ON TABLE public.ai_usage FROM anon, authenticated;
GRANT SELECT ON TABLE public.ai_usage TO authenticated;

CREATE POLICY ai_usage_select_member ON public.ai_usage
  FOR SELECT TO authenticated USING (private.is_member(household_id));

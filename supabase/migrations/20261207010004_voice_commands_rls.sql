-- Voice commands (ADR-058). Each member names their own assistant and may
-- create one personal key per household for a Siri Shortcut. Only the key's
-- SHA-256 hash is stored; the server looks it up without RLS and then runs the
-- command under RLS as that member.

GRANT UPDATE (assistant_name) ON TABLE public.profiles TO authenticated;

REVOKE ALL ON TABLE public.voice_tokens FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.voice_tokens TO authenticated;

CREATE POLICY voice_tokens_select_own ON public.voice_tokens
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE POLICY voice_tokens_insert_own ON public.voice_tokens
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.is_member(household_id));
CREATE POLICY voice_tokens_delete_own ON public.voice_tokens
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Two-step verification applies here too (ADR-046).
CREATE POLICY require_mfa ON public.voice_tokens AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT private.mfa_satisfied())) WITH CHECK ((SELECT private.mfa_satisfied()));

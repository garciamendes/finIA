-- Profiles: RLS policies, column grants and the new-user trigger.
-- Hand-written (drizzle-kit --custom) so policies stay explicit and reviewable.

-- Lock down defaults. Supabase grants ALL on public tables to anon/authenticated
-- by default, so every grant below is an explicit allow-list.
REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (display_name, locale, theme, passkey_prompt_dismissed_at) ON TABLE public.profiles TO authenticated;


CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()));

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- No INSERT/DELETE policies: rows are created by the trigger below and removed
-- by the ON DELETE CASCADE from auth.users.

-- Keep updated_at fresh.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Create a profile for every new auth user. The locale comes from the
-- sign-up metadata (sent by the login form) and falls back to 'en'.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  requested_locale text := NEW.raw_user_meta_data ->> 'locale';
BEGIN
  INSERT INTO public.profiles (id, email, locale)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    CASE WHEN requested_locale IN ('en', 'pt-BR') THEN requested_locale ELSE 'en' END
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Keep profiles.email in sync when a user changes their email.
CREATE OR REPLACE FUNCTION public.handle_user_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles SET email = COALESCE(NEW.email, '') WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_user_email_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_email_changed
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.handle_user_email_change();

-- Rate limit counters are server-only.
REVOKE ALL ON TABLE public.rate_limits FROM anon, authenticated;

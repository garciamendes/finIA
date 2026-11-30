-- Households, members, invites and audit log: helpers, RLS, grants and RPCs.
--
-- Model: reads go through RLS policies; every multi-step or sensitive write goes
-- through a SECURITY DEFINER function below that checks auth.uid() and the
-- capability map, then writes the audit log in the same transaction.

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;

-- BEGIN CAPABILITIES (generated from src/lib/permissions/capabilities.ts; do not edit by hand)
CREATE OR REPLACE FUNCTION private.role_can(p_role text, p_action text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM (VALUES
    ('member', 'accounts.create_personal'),
    ('owner', 'accounts.create_personal'),
    ('owner', 'accounts.manage_shared'),
    ('owner', 'audit.view'),
    ('owner', 'budgets.manage'),
    ('member', 'categories.edit'),
    ('owner', 'categories.edit'),
    ('owner', 'data.export'),
    ('member', 'goals.contribute'),
    ('owner', 'goals.contribute'),
    ('owner', 'goals.manage'),
    ('owner', 'household.delete'),
    ('member', 'household.leave'),
    ('owner', 'household.leave'),
    ('viewer', 'household.leave'),
    ('owner', 'household.transfer_ownership'),
    ('owner', 'household.update'),
    ('member', 'household.view'),
    ('owner', 'household.view'),
    ('viewer', 'household.view'),
    ('owner', 'members.change_role'),
    ('owner', 'members.invite'),
    ('owner', 'members.remove'),
    ('owner', 'members.revoke_invite'),
    ('member', 'members.view'),
    ('owner', 'members.view'),
    ('viewer', 'members.view'),
    ('member', 'transactions.create'),
    ('owner', 'transactions.create'),
    ('owner', 'transactions.edit_any'),
    ('member', 'transactions.edit_own'),
    ('owner', 'transactions.edit_own')
    ) AS c(role, action)
    WHERE c.role = p_role AND c.action = p_action
  )
$$;
-- END CAPABILITIES

-- Role of the calling user in a household (NULL when not a member).
CREATE OR REPLACE FUNCTION private.household_role(p_household_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT m.role FROM public.household_members m
  WHERE m.household_id = p_household_id AND m.user_id = (SELECT auth.uid())
$$;

CREATE OR REPLACE FUNCTION private.is_member(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.household_role(p_household_id) IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION private.can(p_household_id uuid, p_action text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(private.role_can(private.household_role(p_household_id), p_action), false)
$$;

-- True when the calling user and p_user_id share at least one household.
CREATE OR REPLACE FUNCTION private.shares_household(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.household_members mine
    JOIN public.household_members theirs ON theirs.household_id = mine.household_id
    WHERE mine.user_id = (SELECT auth.uid()) AND theirs.user_id = p_user_id
  )
$$;

CREATE OR REPLACE FUNCTION private.audit(
  p_household_id uuid, p_action text, p_target_user_id uuid DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.audit_log (household_id, actor_id, action, target_user_id, metadata)
  VALUES (p_household_id, (SELECT auth.uid()), p_action, p_target_user_id, coalesce(p_metadata, '{}'::jsonb))
$$;

CREATE OR REPLACE FUNCTION private.require_user()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION private.require_capability(p_household_id uuid, p_action text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.require_user();
  IF NOT private.can(p_household_id, p_action) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  private.role_can(text, text),
  private.household_role(uuid),
  private.is_member(uuid),
  private.can(uuid, text),
  private.shares_household(uuid)
TO authenticated;

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------

CREATE TRIGGER households_set_updated_at
  BEFORE UPDATE ON public.households
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Rejects unknown IANA time zones.
CREATE OR REPLACE FUNCTION private.validate_household()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  PERFORM now() AT TIME ZONE NEW.timezone;
  NEW.name := btrim(NEW.name);
  RETURN NEW;
EXCEPTION WHEN invalid_parameter_value THEN
  RAISE EXCEPTION 'invalid_timezone' USING ERRCODE = '22023';
END;
$$;

CREATE TRIGGER households_validate
  BEFORE INSERT OR UPDATE ON public.households
  FOR EACH ROW EXECUTE FUNCTION private.validate_household();

-- Every household keeps at least one owner. Skipped while the household itself
-- is being deleted (ON DELETE CASCADE).
CREATE OR REPLACE FUNCTION private.ensure_an_owner_remains()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.role <> 'owner' OR (TG_OP = 'UPDATE' AND NEW.role = 'owner') THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.households h WHERE h.id = OLD.household_id) THEN
    RETURN coalesce(NEW, OLD);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.household_members m
    WHERE m.household_id = OLD.household_id AND m.role = 'owner' AND m.user_id <> OLD.user_id
  ) THEN
    RAISE EXCEPTION 'last_owner' USING ERRCODE = 'P0001';
  END IF;
  RETURN coalesce(NEW, OLD);
END;
$$;

CREATE TRIGGER household_members_keep_owner
  BEFORE UPDATE OF role OR DELETE ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION private.ensure_an_owner_remains();

-- ---------------------------------------------------------------------------
-- Grants (allow-list) and RLS policies
-- ---------------------------------------------------------------------------

REVOKE ALL ON TABLE public.households, public.household_members, public.invites, public.audit_log FROM anon, authenticated;

GRANT SELECT ON TABLE public.households TO authenticated;
GRANT UPDATE (name, currency, timezone) ON TABLE public.households TO authenticated;
GRANT SELECT ON TABLE public.household_members TO authenticated;
GRANT SELECT ON TABLE public.invites TO authenticated;
GRANT SELECT ON TABLE public.audit_log TO authenticated;

CREATE POLICY households_select_member ON public.households
  FOR SELECT TO authenticated
  USING (private.is_member(id));

CREATE POLICY households_update_capable ON public.households
  FOR UPDATE TO authenticated
  USING (private.can(id, 'household.update'))
  WITH CHECK (private.can(id, 'household.update'));

CREATE POLICY household_members_select_member ON public.household_members
  FOR SELECT TO authenticated
  USING (private.is_member(household_id));

CREATE POLICY invites_select_capable ON public.invites
  FOR SELECT TO authenticated
  USING (private.can(household_id, 'members.invite'));

CREATE POLICY audit_log_select_capable ON public.audit_log
  FOR SELECT TO authenticated
  USING (household_id IS NOT NULL AND private.can(household_id, 'audit.view'));

-- Profiles: members of a shared household can see each other's name/email.
CREATE POLICY profiles_select_household_peers ON public.profiles
  FOR SELECT TO authenticated
  USING (private.shares_household(id));

-- current_household_id may only point at a household the user belongs to.
GRANT UPDATE (current_household_id) ON TABLE public.profiles TO authenticated;
DROP POLICY profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (
    id = (SELECT auth.uid())
    AND (current_household_id IS NULL OR private.is_member(current_household_id))
  );

-- ---------------------------------------------------------------------------
-- RPCs (called from Server Actions as the signed-in user)
-- ---------------------------------------------------------------------------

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
  PERFORM private.audit(v_id, 'household.created', NULL, jsonb_build_object('name', btrim(p_name)));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_invite(
  p_household_id uuid, p_role text, p_token_hash text, p_expires_at timestamptz, p_label text DEFAULT NULL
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
  PERFORM private.require_capability(p_household_id, 'members.invite');
  IF p_expires_at <= now() OR p_expires_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'invalid_expiry' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.invites (household_id, token_hash, role, label, created_by, expires_at)
  VALUES (p_household_id, p_token_hash, p_role, nullif(btrim(p_label), ''), v_uid, p_expires_at)
  RETURNING id INTO v_id;

  PERFORM private.audit(
    p_household_id, 'invite.created', NULL,
    jsonb_build_object('invite_id', v_id, 'role', p_role, 'label', nullif(btrim(p_label), ''), 'expires_at', p_expires_at)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_invite(p_invite_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_invite public.invites;
BEGIN
  PERFORM private.require_user();
  SELECT * INTO v_invite FROM public.invites WHERE id = p_invite_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM private.require_capability(v_invite.household_id, 'members.revoke_invite');
  IF v_invite.used_at IS NOT NULL OR v_invite.revoked_at IS NOT NULL THEN
    RETURN;
  END IF;
  UPDATE public.invites SET revoked_at = now() WHERE id = p_invite_id;
  PERFORM private.audit(v_invite.household_id, 'invite.revoked', NULL, jsonb_build_object('invite_id', p_invite_id));
END;
$$;

-- Invite status from the invitee's point of view (does not reveal anything for unknown tokens).
CREATE OR REPLACE FUNCTION private.invite_status(v_invite public.invites, p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN v_invite.id IS NULL THEN 'not_found'
    WHEN EXISTS (
      SELECT 1 FROM public.household_members m WHERE m.household_id = v_invite.household_id AND m.user_id = p_user_id
    ) THEN 'already_member'
    WHEN v_invite.revoked_at IS NOT NULL THEN 'revoked'
    WHEN v_invite.used_at IS NOT NULL THEN 'used'
    WHEN v_invite.expires_at <= now() THEN 'expired'
    ELSE 'valid'
  END
$$;

CREATE OR REPLACE FUNCTION public.preview_invite(p_token_hash text)
RETURNS TABLE (status text, household_id uuid, household_name text, role text, invited_by text, expires_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_invite public.invites;
  v_status text;
BEGIN
  SELECT * INTO v_invite FROM public.invites i WHERE i.token_hash = p_token_hash;
  v_status := private.invite_status(v_invite, v_uid);
  IF v_status = 'not_found' THEN
    RETURN QUERY SELECT v_status, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  RETURN QUERY
    SELECT v_status, h.id, h.name, v_invite.role, coalesce(p.display_name, p.email), v_invite.expires_at
    FROM public.households h
    LEFT JOIN public.profiles p ON p.id = v_invite.created_by
    WHERE h.id = v_invite.household_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_invite(p_token_hash text)
RETURNS TABLE (status text, household_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_invite public.invites;
  v_status text;
BEGIN
  SELECT * INTO v_invite FROM public.invites i WHERE i.token_hash = p_token_hash FOR UPDATE;
  v_status := private.invite_status(v_invite, v_uid);
  IF v_status <> 'valid' THEN
    RETURN QUERY SELECT v_status, CASE WHEN v_status = 'not_found' THEN NULL ELSE v_invite.household_id END;
    RETURN;
  END IF;

  INSERT INTO public.household_members (household_id, user_id, role)
  VALUES (v_invite.household_id, v_uid, v_invite.role);
  UPDATE public.invites SET used_by = v_uid, used_at = now() WHERE id = v_invite.id;
  UPDATE public.profiles SET current_household_id = v_invite.household_id WHERE id = v_uid;
  PERFORM private.audit(
    v_invite.household_id, 'invite.accepted', v_uid,
    jsonb_build_object('invite_id', v_invite.id, 'role', v_invite.role)
  );
  RETURN QUERY SELECT 'joined'::text, v_invite.household_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.change_member_role(p_household_id uuid, p_user_id uuid, p_role text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_old text;
BEGIN
  PERFORM private.require_capability(p_household_id, 'members.change_role');
  IF p_role NOT IN ('owner', 'member', 'viewer') THEN
    RAISE EXCEPTION 'invalid_role' USING ERRCODE = '22023';
  END IF;
  SELECT role INTO v_old FROM public.household_members
  WHERE household_id = p_household_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_old = p_role THEN
    RETURN;
  END IF;
  UPDATE public.household_members SET role = p_role WHERE household_id = p_household_id AND user_id = p_user_id;
  PERFORM private.audit(p_household_id, 'member.role_changed', p_user_id, jsonb_build_object('from', v_old, 'to', p_role));
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_member(p_household_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_role text;
BEGIN
  PERFORM private.require_capability(p_household_id, 'members.remove');
  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'use_leave' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.household_members
  WHERE household_id = p_household_id AND user_id = p_user_id
  RETURNING role INTO v_role;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.profiles SET current_household_id = NULL
  WHERE id = p_user_id AND current_household_id = p_household_id;
  PERFORM private.audit(p_household_id, 'member.removed', p_user_id, jsonb_build_object('role', v_role));
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_household(p_household_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
  v_role text;
BEGIN
  PERFORM private.require_capability(p_household_id, 'household.leave');
  PERFORM private.audit(p_household_id, 'member.left', v_uid);
  DELETE FROM public.household_members
  WHERE household_id = p_household_id AND user_id = v_uid
  RETURNING role INTO v_role;
  UPDATE public.profiles SET current_household_id = NULL
  WHERE id = v_uid AND current_household_id = p_household_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transfer_ownership(p_household_id uuid, p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := private.require_user();
BEGIN
  PERFORM private.require_capability(p_household_id, 'household.transfer_ownership');
  IF p_user_id = v_uid THEN
    RAISE EXCEPTION 'invalid_target' USING ERRCODE = '22023';
  END IF;
  UPDATE public.household_members SET role = 'owner'
  WHERE household_id = p_household_id AND user_id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.household_members SET role = 'member'
  WHERE household_id = p_household_id AND user_id = v_uid;
  PERFORM private.audit(p_household_id, 'ownership.transferred', p_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_household(p_household_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text;
BEGIN
  PERFORM private.require_capability(p_household_id, 'household.delete');
  SELECT name INTO v_name FROM public.households WHERE id = p_household_id;
  -- Kept after deletion (household_id becomes NULL); readable only with the secret key.
  PERFORM private.audit(p_household_id, 'household.deleted', NULL, jsonb_build_object('household_id', p_household_id, 'name', v_name));
  DELETE FROM public.households WHERE id = p_household_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.create_household(text, text, text),
  public.create_invite(uuid, text, text, timestamptz, text),
  public.revoke_invite(uuid),
  public.preview_invite(text),
  public.accept_invite(text),
  public.change_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.leave_household(uuid),
  public.transfer_ownership(uuid, uuid),
  public.delete_household(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.create_household(text, text, text),
  public.create_invite(uuid, text, text, timestamptz, text),
  public.revoke_invite(uuid),
  public.preview_invite(text),
  public.accept_invite(text),
  public.change_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.leave_household(uuid),
  public.transfer_ownership(uuid, uuid),
  public.delete_household(uuid)
TO authenticated;

-- Local development seed (runs after migrations on `pnpm db:reset`).
--
-- Demo users (sign in with the email code; codes appear in Mailpit at
-- http://localhost:54324):
--   ana@demo.finia.local    owner of "Casa Demo"
--   bruno@demo.finia.local  member
--   carla@demo.finia.local  viewer
--   diego@demo.finia.local  no household yet: open the demo invite as Diego
--
-- Demo invite link (member, valid for 30 days after seeding):
--   http://localhost:3000/invite/demoInviteTokenForLocalDevelopmentOnly00001
-- Only its SHA-256 hash is stored, like every real invite.
--
-- Never run this against production.

-- Users ---------------------------------------------------------------------
-- Token columns must be '' (not NULL) or Supabase Auth fails to load the user.
INSERT INTO auth.users (
  instance_id, id, aud, role, email, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
SELECT
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, now(),
  '{"provider":"email","providers":["email"]}', jsonb_build_object('locale', u.locale), now(), now(),
  '', '', '', ''
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'ana@demo.finia.local', 'pt-BR'),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'bruno@demo.finia.local', 'pt-BR'),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'carla@demo.finia.local', 'en'),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'diego@demo.finia.local', 'en')
) AS u(id, email, locale)
ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
SELECT u.id::text, u.id, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now()
FROM auth.users u
WHERE u.email LIKE '%@demo.finia.local'
ON CONFLICT (provider_id, provider) DO NOTHING;

-- Profiles are created by the on_auth_user_created trigger; add names.
UPDATE public.profiles p SET display_name = n.name
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'Ana'),
  ('a0000000-0000-4000-8000-000000000002'::uuid, 'Bruno'),
  ('a0000000-0000-4000-8000-000000000003'::uuid, 'Carla'),
  ('a0000000-0000-4000-8000-000000000004'::uuid, 'Diego')
) AS n(id, name)
WHERE p.id = n.id;

-- Household and members ----------------------------------------------------
INSERT INTO public.households (id, name, currency, timezone, created_by)
VALUES ('b0000000-0000-4000-8000-000000000001', 'Casa Demo', 'BRL', 'America/Sao_Paulo',
        'a0000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.household_members (household_id, user_id, role, joined_at) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'owner', now() - interval '30 days'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002', 'member', now() - interval '20 days'),
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003', 'viewer', now() - interval '10 days')
ON CONFLICT DO NOTHING;

UPDATE public.profiles SET current_household_id = 'b0000000-0000-4000-8000-000000000001'
WHERE id IN ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
             'a0000000-0000-4000-8000-000000000003');

-- Invites: one active (token above), one used by Carla, one revoked.
INSERT INTO public.invites (id, household_id, token_hash, role, label, created_by, created_at, expires_at, used_by, used_at, revoked_at) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
   'b02ffd3620f117d51603a92f14fbba647bfaadb9ccfab8ffe282743c2f748ca8', 'member', 'For Diego',
   'a0000000-0000-4000-8000-000000000001', now(), now() + interval '30 days', NULL, NULL, NULL),
  ('c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001',
   repeat('0', 63) || '2', 'viewer', 'For Carla',
   'a0000000-0000-4000-8000-000000000001', now() - interval '11 days', now() - interval '4 days',
   'a0000000-0000-4000-8000-000000000003', now() - interval '10 days', NULL),
  ('c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000001',
   repeat('0', 63) || '3', 'member', 'Old link',
   'a0000000-0000-4000-8000-000000000001', now() - interval '25 days', now() - interval '18 days',
   NULL, NULL, now() - interval '24 days')
ON CONFLICT (id) DO NOTHING;

-- Audit trail matching the data above.
INSERT INTO public.audit_log (household_id, actor_id, action, target_user_id, metadata, created_at)
SELECT 'b0000000-0000-4000-8000-000000000001', a.actor, a.action, a.target, a.metadata, now() - a.age
FROM (VALUES
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'household.created', NULL::uuid, '{"name":"Casa Demo"}'::jsonb, interval '30 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.created', NULL, '{"role":"member","label":"Old link"}', interval '25 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.revoked', NULL, '{}', interval '24 days'),
  ('a0000000-0000-4000-8000-000000000002', 'invite.accepted', 'a0000000-0000-4000-8000-000000000002', '{"role":"member"}', interval '20 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.created', NULL, '{"role":"viewer","label":"For Carla"}', interval '11 days'),
  ('a0000000-0000-4000-8000-000000000003', 'invite.accepted', 'a0000000-0000-4000-8000-000000000003', '{"role":"viewer"}', interval '10 days'),
  ('a0000000-0000-4000-8000-000000000001', 'invite.created', NULL, '{"role":"member","label":"For Diego"}', interval '0 days')
) AS a(actor, action, target, metadata, age)
WHERE NOT EXISTS (SELECT 1 FROM public.audit_log WHERE household_id = 'b0000000-0000-4000-8000-000000000001');

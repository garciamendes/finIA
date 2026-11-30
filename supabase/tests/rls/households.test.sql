-- RLS + RPC tests for households, members, invites and the audit log.
-- Users: ana (owner of H1), bruno (member of H1 via invite), carla (viewer of H1),
--        dave (owner of H2, unrelated household), eve (no household).

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'bruno@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'carla@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'dave@example.com'),
  ('00000000-0000-0000-0000-0000000000e5', 'eve@example.com');

CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON ids TO authenticated, anon;

-- Ana creates H1, Dave creates H2.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('h1', public.create_household('Casa Ana & Bruno', 'brl', 'America/Sao_Paulo'));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids VALUES ('h2', public.create_household('Dave Home', 'USD', 'America/New_York'));
SELECT pg_temp.logout();

SELECT pg_temp.assert((SELECT currency FROM public.households WHERE id = (SELECT v FROM ids WHERE k = 'h1')) = 'BRL', 'currency is upper-cased');
SELECT pg_temp.assert(
  (SELECT current_household_id FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a1') = (SELECT v FROM ids WHERE k = 'h1'),
  'creating a household makes it current'
);

-- Ana invites Bruno (member) and Carla (viewer); one more invite that will expire, one that gets revoked.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('inv_bruno', public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', repeat('a', 64), now() + interval '7 days', 'Bruno'));
INSERT INTO ids VALUES ('inv_carla', public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'viewer', repeat('b', 64), now() + interval '7 days', NULL));
INSERT INTO ids VALUES ('inv_revoked', public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', repeat('c', 64), now() + interval '1 day', NULL));
INSERT INTO ids VALUES ('inv_expiring', public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', repeat('d', 64), now() + interval '1 day', NULL));
SELECT public.revoke_invite((SELECT v FROM ids WHERE k = 'inv_revoked'));
SELECT pg_temp.assert_fails(
  $$SELECT public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'owner', repeat('e', 64), now() + interval '1 day', NULL)$$,
  'invites cannot grant owner'
);
SELECT pg_temp.assert_fails(
  $$SELECT public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', repeat('e', 64), now() + interval '60 days', NULL)$$,
  'invite expiry is capped at 30 days'
);
SELECT pg_temp.assert_fails(
  $$SELECT public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', 'plaintext-token', now() + interval '1 day', NULL)$$,
  'only SHA-256 hex hashes are stored'
);
SELECT pg_temp.logout();

-- Simulate expiry (as superuser).
UPDATE public.invites SET expires_at = now() - interval '1 minute' WHERE id = (SELECT v FROM ids WHERE k = 'inv_expiring');

-- Dave cannot invite into H1.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert_fails(
  $$SELECT public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', repeat('f', 64), now() + interval '1 day', NULL)$$,
  'non-member cannot create invites'
);
SELECT pg_temp.assert_fails($$SELECT public.revoke_invite((SELECT v FROM ids WHERE k = 'inv_bruno'))$$, 'non-member cannot revoke invites');
SELECT pg_temp.logout();

-- Bruno previews and accepts.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT status FROM public.preview_invite(repeat('a', 64))) = 'valid', 'preview: valid invite');
SELECT pg_temp.assert((SELECT household_name FROM public.preview_invite(repeat('a', 64))) = 'Casa Ana & Bruno', 'preview shows household name');
SELECT pg_temp.assert((SELECT invited_by FROM public.preview_invite(repeat('a', 64))) = 'ana@example.com', 'preview shows inviter');
SELECT pg_temp.assert((SELECT status FROM public.preview_invite(repeat('9', 64))) = 'not_found', 'preview: unknown token');
SELECT pg_temp.assert((SELECT household_name FROM public.preview_invite(repeat('9', 64))) IS NULL, 'unknown token reveals nothing');
SELECT pg_temp.assert((SELECT status FROM public.preview_invite(repeat('c', 64))) = 'revoked', 'preview: revoked');
SELECT pg_temp.assert((SELECT status FROM public.preview_invite(repeat('d', 64))) = 'expired', 'preview: expired');
SELECT pg_temp.assert((SELECT status FROM public.accept_invite(repeat('c', 64))) = 'revoked', 'accept: revoked invite is rejected');
SELECT pg_temp.assert((SELECT status FROM public.accept_invite(repeat('d', 64))) = 'expired', 'accept: expired invite is rejected');
SELECT pg_temp.assert((SELECT status FROM public.accept_invite(repeat('a', 64))) = 'joined', 'accept: joins household');
SELECT pg_temp.assert((SELECT status FROM public.accept_invite(repeat('a', 64))) = 'already_member', 'accept: already a member');
SELECT pg_temp.assert((SELECT role FROM public.household_members WHERE user_id = '00000000-0000-0000-0000-0000000000b2') = 'member', 'joined with preset role');
SELECT pg_temp.logout();

-- Carla accepts her viewer invite; Eve tries Bruno's used invite.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT status FROM public.accept_invite(repeat('b', 64))) = 'joined', 'viewer joins');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000e5');
SELECT pg_temp.assert((SELECT status FROM public.accept_invite(repeat('a', 64))) = 'used', 'accept: single use');
SELECT pg_temp.assert((SELECT count(*) FROM public.households) = 0, 'user without household sees no households');
SELECT pg_temp.assert((SELECT count(*) FROM public.household_members) = 0, 'user without household sees no members');
SELECT pg_temp.logout();

-- Household isolation: Dave sees only H2, nothing from H1.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.households) = 1, 'other household owner sees only their household');
SELECT pg_temp.assert((SELECT count(*) FROM public.household_members WHERE household_id = (SELECT v FROM ids WHERE k = 'h1')) = 0, 'cannot list members of another household');
SELECT pg_temp.assert((SELECT count(*) FROM public.invites WHERE household_id = (SELECT v FROM ids WHERE k = 'h1')) = 0, 'cannot list invites of another household');
SELECT pg_temp.assert((SELECT count(*) FROM public.audit_log WHERE household_id = (SELECT v FROM ids WHERE k = 'h1')) = 0, 'cannot read audit log of another household');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 1, 'cannot see profiles of people in other households');
WITH changed AS (UPDATE public.households SET name = 'pwned' WHERE id = (SELECT v FROM ids WHERE k = 'h1') RETURNING 1)
SELECT pg_temp.assert((SELECT count(*) FROM changed) = 0, 'cannot rename another household');
SELECT pg_temp.assert_fails($$UPDATE public.profiles SET current_household_id = (SELECT v FROM ids WHERE k = 'h1') WHERE id = '00000000-0000-0000-0000-0000000000d4'$$, 'cannot point current household at a foreign household');
SELECT pg_temp.assert_fails($$SELECT public.delete_household((SELECT v FROM ids WHERE k = 'h1'))$$, 'cannot delete another household');
SELECT pg_temp.assert_fails($$SELECT public.remove_member((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000b2')$$, 'cannot remove members of another household');
SELECT pg_temp.assert_fails($$INSERT INTO public.household_members (household_id, user_id, role) VALUES ((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000d4', 'owner')$$, 'cannot insert memberships directly');
SELECT pg_temp.logout();

-- Member (Bruno): sees shared data, cannot manage.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.household_members WHERE household_id = (SELECT v FROM ids WHERE k = 'h1')) = 3, 'member sees all members');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 3, 'member sees co-member profiles');
SELECT pg_temp.assert((SELECT count(*) FROM public.invites) = 0, 'member cannot see invites');
SELECT pg_temp.assert((SELECT count(*) FROM public.audit_log) = 0, 'member cannot read audit log');
WITH changed AS (UPDATE public.households SET name = 'Renamed' WHERE id = (SELECT v FROM ids WHERE k = 'h1') RETURNING 1)
SELECT pg_temp.assert((SELECT count(*) FROM changed) = 0, 'member cannot rename household');
SELECT pg_temp.assert_fails($$SELECT public.change_member_role((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000b2', 'owner')$$, 'member cannot promote themselves');
SELECT pg_temp.assert_fails($$SELECT public.create_invite((SELECT v FROM ids WHERE k = 'h1'), 'member', repeat('f', 64), now() + interval '1 day', NULL)$$, 'member cannot invite');
SELECT pg_temp.assert_fails($$SELECT public.remove_member((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000c3')$$, 'member cannot remove members');
SELECT pg_temp.assert_fails($$SELECT public.delete_household((SELECT v FROM ids WHERE k = 'h1'))$$, 'member cannot delete household');
SELECT pg_temp.logout();

-- Viewer (Carla): read-only.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.households) = 1, 'viewer can read the household');
SELECT pg_temp.assert(NOT private.can((SELECT v FROM ids WHERE k = 'h1'), 'transactions.create'), 'viewer cannot create transactions');
SELECT pg_temp.assert(private.can((SELECT v FROM ids WHERE k = 'h1'), 'members.view'), 'viewer can view members');
SELECT pg_temp.logout();

-- Owner (Ana): manage roles, last-owner protection, audit log.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.invites) = 4, 'owner lists invites');
SELECT pg_temp.assert(
  (SELECT used_by FROM public.invites WHERE id = (SELECT v FROM ids WHERE k = 'inv_bruno')) = '00000000-0000-0000-0000-0000000000b2',
  'owner sees who accepted an invite'
);
UPDATE public.households SET name = 'Casa A&B' WHERE id = (SELECT v FROM ids WHERE k = 'h1');
SELECT pg_temp.assert((SELECT name FROM public.households WHERE id = (SELECT v FROM ids WHERE k = 'h1')) = 'Casa A&B', 'owner renames household');
SELECT pg_temp.assert_fails($$UPDATE public.households SET timezone = 'Mars/Olympus' WHERE id = (SELECT v FROM ids WHERE k = 'h1')$$, 'invalid timezone rejected');
SELECT pg_temp.assert_fails($$UPDATE public.households SET created_by = NULL WHERE id = (SELECT v FROM ids WHERE k = 'h1')$$, 'owner cannot change protected household columns');
SELECT public.change_member_role((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000c3', 'member');
SELECT pg_temp.assert((SELECT role FROM public.household_members WHERE user_id = '00000000-0000-0000-0000-0000000000c3') = 'member', 'owner changes a role');
SELECT pg_temp.assert_fails($$SELECT public.change_member_role((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000a1', 'member')$$, 'last owner cannot demote themselves');
SELECT pg_temp.assert_fails($$SELECT public.leave_household((SELECT v FROM ids WHERE k = 'h1'))$$, 'last owner cannot leave');
SELECT public.remove_member((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.household_members WHERE household_id = (SELECT v FROM ids WHERE k = 'h1')) = 2, 'owner removes a member');
SELECT public.transfer_ownership((SELECT v FROM ids WHERE k = 'h1'), '00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT role FROM public.household_members WHERE user_id = '00000000-0000-0000-0000-0000000000a1') = 'member', 'transfer demotes the previous owner');
SELECT pg_temp.logout();

-- The new owner sees the audit trail.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert(
  (SELECT array_agg(action ORDER BY created_at, action) FROM public.audit_log WHERE household_id = (SELECT v FROM ids WHERE k = 'h1'))
  @> ARRAY['household.created', 'invite.created', 'invite.revoked', 'invite.accepted', 'member.role_changed', 'member.removed', 'ownership.transferred'],
  'audit log records sensitive actions'
);
SELECT pg_temp.assert_fails($$INSERT INTO public.audit_log (household_id, action) VALUES ((SELECT v FROM ids WHERE k = 'h1'), 'forged')$$, 'audit log cannot be written directly');
SELECT pg_temp.assert_fails($$DELETE FROM public.audit_log$$, 'audit log cannot be deleted');
SELECT public.delete_household((SELECT v FROM ids WHERE k = 'h1'));
SELECT pg_temp.assert((SELECT count(*) FROM public.households) = 0, 'owner deletes household (members cascade)');
SELECT pg_temp.logout();
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.audit_log WHERE action = 'household.deleted' AND household_id IS NULL) = 1,
  'household deletion stays in the audit log'
);

-- Anonymous callers cannot use the RPCs.
SELECT pg_temp.login_anon();
SELECT pg_temp.assert_fails($$SELECT public.create_household('x', 'BRL', 'UTC')$$, 'anon cannot create households');
SELECT pg_temp.assert_fails($$SELECT * FROM public.preview_invite(repeat('a', 64))$$, 'anon cannot preview invites');
SELECT pg_temp.assert_fails($$SELECT * FROM public.households$$, 'anon cannot read households');
SELECT pg_temp.logout();

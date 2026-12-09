-- RLS tests for household notices (ADR-060).
-- Users: ana (owner of H1), bruno (member of H1), carla (viewer of H1), dave (owner of H2).

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'bruno@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'carla@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'dave@example.com');

CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON ids TO authenticated, anon;
CREATE FUNCTION pg_temp.id(p_key text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM ids WHERE k = p_key $$;

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('h1', public.create_household('Casa', 'BRL', 'America/Sao_Paulo'));
SELECT public.create_invite(pg_temp.id('h1'), 'member', repeat('a', 64), now() + interval '1 day', NULL);
SELECT public.create_invite(pg_temp.id('h1'), 'viewer', repeat('c', 64), now() + interval '1 day', NULL);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT public.accept_invite(repeat('a', 64));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT public.accept_invite(repeat('c', 64));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids VALUES ('h2', public.create_household('Dave Home', 'USD', 'America/New_York'));
SELECT pg_temp.logout();

-- Sending ------------------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('b1', gen_random_uuid());
INSERT INTO public.household_notices (household_id, batch_id, recipient_id, to_all, body, sender_id, read_at)
VALUES (pg_temp.id('h1'), pg_temp.id('b1'), '00000000-0000-0000-0000-0000000000b2', false, '  Paga a conta de luz  ',
        '00000000-0000-0000-0000-0000000000c3', now());
SELECT pg_temp.assert(
  (SELECT sender_id = '00000000-0000-0000-0000-0000000000a1' AND read_at IS NULL AND body = 'Paga a conta de luz'
   FROM public.household_notices WHERE batch_id = pg_temp.id('b1')),
  'the sender, time and read state are stamped by the database, and the text is trimmed');
SELECT pg_temp.assert_fails($$INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body) VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000a1', 'oi')$$, 'nobody sends a notice to themselves');
SELECT pg_temp.assert_fails($$INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body) VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000d4', 'oi')$$, 'only to members of the same household');
SELECT pg_temp.assert_fails($$INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body) VALUES (pg_temp.id('h2'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000d4', 'oi')$$, 'not in a household one is not a member of');
SELECT pg_temp.assert_fails($$INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body) VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', '   ')$$, 'the text cannot be blank');
SELECT pg_temp.assert_fails($$INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body) VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', repeat('x', 501))$$, 'the text has at most 500 characters');
SELECT pg_temp.logout();

-- A viewer can write too (to everyone) -------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
INSERT INTO ids VALUES ('b2', gen_random_uuid());
INSERT INTO public.household_notices (household_id, batch_id, recipient_id, to_all, body) VALUES
  (pg_temp.id('h1'), pg_temp.id('b2'), '00000000-0000-0000-0000-0000000000a1', true, 'Cheguei'),
  (pg_temp.id('h1'), pg_temp.id('b2'), '00000000-0000-0000-0000-0000000000b2', true, 'Cheguei');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM public.household_notices), 'a viewer sees what they sent, not the notices between others');
SELECT pg_temp.logout();

-- Reading ------------------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM public.household_notices), 'a recipient sees the notices sent to them');
UPDATE public.household_notices SET read_at = now() WHERE batch_id = pg_temp.id('b1');
SELECT pg_temp.assert((SELECT read_at IS NOT NULL FROM public.household_notices WHERE batch_id = pg_temp.id('b1')), 'the recipient marks a notice read');
SELECT pg_temp.assert_fails($$UPDATE public.household_notices SET body = 'outra coisa' WHERE batch_id = pg_temp.id('b1')$$, 'nobody rewrites the text');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
UPDATE public.household_notices SET read_at = NULL WHERE batch_id = pg_temp.id('b1');
SELECT pg_temp.assert(
  (SELECT read_at IS NOT NULL FROM public.household_notices WHERE batch_id = pg_temp.id('b1')),
  'the sender cannot change the read state');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM public.household_notices), 'other households see nothing');
DELETE FROM public.household_notices;
SELECT pg_temp.logout();

-- Deleting -----------------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
DELETE FROM public.household_notices WHERE batch_id = pg_temp.id('b2');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM public.household_notices), 'a recipient clears a notice from their list');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) = 2 FROM public.household_notices), 'that does not touch the other recipients or the sender');
DELETE FROM public.household_notices WHERE batch_id = pg_temp.id('b1');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM public.household_notices), 'the sender takes a notice back');
SELECT pg_temp.logout();

-- Push preference ----------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO public.notification_preferences (user_id) VALUES ('00000000-0000-0000-0000-0000000000b2');
UPDATE public.notification_preferences SET notices = false;
SELECT pg_temp.assert((SELECT NOT notices FROM public.notification_preferences), 'users turn notice pushes off');
SELECT pg_temp.logout();

-- Remind if not seen ---------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('b3', gen_random_uuid());
INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body, remind_at, reminded_at)
VALUES (pg_temp.id('h1'), pg_temp.id('b3'), '00000000-0000-0000-0000-0000000000b2', 'Lembra da luz',
        now() - interval '1 day', now());
SELECT pg_temp.assert(
  (SELECT remind_at = now() + interval '15 minutes' AND reminded_at IS NULL
   FROM public.household_notices WHERE batch_id = pg_temp.id('b3')),
  'a reminder in the past moves to 15 minutes from now, and is not marked sent');
INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body, remind_at)
VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 'Amanha cedo', now() + interval '16 hours');
SELECT pg_temp.assert(
  (SELECT remind_at = now() + interval '16 hours' FROM public.household_notices WHERE body = 'Amanha cedo'),
  'the sender picks when the reminder goes out');
INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body, remind_at)
VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 'Mes que vem', now() + interval '30 days');
SELECT pg_temp.assert(
  (SELECT remind_at = now() + interval '7 days' FROM public.household_notices WHERE body = 'Mes que vem'),
  'at most a week ahead');
INSERT INTO public.household_notices (household_id, batch_id, recipient_id, body)
VALUES (pg_temp.id('h1'), gen_random_uuid(), '00000000-0000-0000-0000-0000000000b2', 'Sem lembrete');
SELECT pg_temp.assert(
  (SELECT remind_at IS NULL FROM public.household_notices WHERE body = 'Sem lembrete'),
  'without asking there is no reminder');
SELECT pg_temp.assert_fails($$UPDATE public.household_notices SET remind_at = now() WHERE batch_id = pg_temp.id('b3')$$, 'the sender cannot move the reminder');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert_fails($$UPDATE public.household_notices SET reminded_at = now() WHERE batch_id = pg_temp.id('b3')$$, 'the recipient cannot mark it reminded');
SELECT pg_temp.logout();

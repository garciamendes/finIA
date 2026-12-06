-- RLS tests for hidden subscriptions ("not a subscription") and the price rise preference.
-- Users: ana (owner of H1), bruno (member of H1), dave (owner of H2).

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'bruno@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'dave@example.com');

CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON ids TO authenticated, anon;
CREATE FUNCTION pg_temp.id(p_key text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM ids WHERE k = p_key $$;

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('h1', public.create_household('Casa', 'BRL', 'America/Sao_Paulo'));
SELECT public.create_invite(pg_temp.id('h1'), 'member', repeat('a', 64), now() + interval '1 day', NULL);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT public.accept_invite(repeat('a', 64));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids VALUES ('h2', public.create_household('Dave Home', 'USD', 'America/New_York'));
SELECT pg_temp.logout();

-- Each user hides for themselves ------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.subscription_dismissals (user_id, household_id, key)
VALUES ('00000000-0000-0000-0000-0000000000a1', pg_temp.id('h1'), 'aluguel');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM public.subscription_dismissals), 'a member hides a subscription for themselves');
SELECT pg_temp.assert_fails($$INSERT INTO public.subscription_dismissals (user_id, household_id, key) VALUES ('00000000-0000-0000-0000-0000000000b2', pg_temp.id('h1'), 'netflix')$$, 'nobody hides one for another member');
SELECT pg_temp.assert_fails($$INSERT INTO public.subscription_dismissals (user_id, household_id, key) VALUES ('00000000-0000-0000-0000-0000000000a1', pg_temp.id('h2'), 'netflix')$$, 'not in a household one is not a member of');
SELECT pg_temp.assert_fails($$INSERT INTO public.subscription_dismissals (user_id, household_id, key) VALUES ('00000000-0000-0000-0000-0000000000a1', pg_temp.id('h1'), '')$$, 'the key cannot be empty');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM public.subscription_dismissals), 'other members do not see what someone hid');
DELETE FROM public.subscription_dismissals;
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM public.subscription_dismissals), 'and cannot remove it');
DELETE FROM public.subscription_dismissals WHERE key = 'aluguel';
SELECT pg_temp.assert((SELECT count(*) = 0 FROM public.subscription_dismissals), 'the owner of the row shows it again');

-- Price rise preference ----------------------------------------------------------------
INSERT INTO public.notification_preferences (user_id) VALUES ('00000000-0000-0000-0000-0000000000a1');
UPDATE public.notification_preferences SET subscriptions = false;
SELECT pg_temp.assert((SELECT NOT subscriptions FROM public.notification_preferences), 'users turn price rise alerts off');
SELECT pg_temp.logout();

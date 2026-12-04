-- RLS tests for monthly challenges and the weekly summary preference.
-- Users: ana (owner of H1), bruno (member), carla (viewer), dave (owner of H2).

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
SELECT public.create_invite(pg_temp.id('h1'), 'viewer', repeat('b', 64), now() + interval '1 day', NULL);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT public.accept_invite(repeat('a', 64));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT public.accept_invite(repeat('b', 64));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids VALUES ('h2', public.create_household('Dave Home', 'USD', 'America/New_York'));
SELECT pg_temp.logout();

INSERT INTO ids SELECT 'cat_exp', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND kind = 'expense' AND parent_id IS NULL ORDER BY sort_order LIMIT 1;
INSERT INTO ids SELECT 'cat_inc', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND kind = 'income' AND parent_id IS NULL ORDER BY sort_order LIMIT 1;
INSERT INTO ids SELECT 'cat_h2', id FROM public.categories WHERE household_id = pg_temp.id('h2') AND kind = 'expense' AND parent_id IS NULL ORDER BY sort_order LIMIT 1;

-- Members start challenges --------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('ch', gen_random_uuid());
INSERT INTO public.challenges (id, household_id, month, kind, category_id, created_by)
VALUES (pg_temp.id('ch'), pg_temp.id('h1'), '2026-12-01', 'no_category', pg_temp.id('cat_exp'), '00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT created_by = '00000000-0000-0000-0000-0000000000b2' FROM public.challenges WHERE id = pg_temp.id('ch')), 'members start challenges; the server owns created_by');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind, category_id) VALUES (pg_temp.id('h1'), '2026-12-01', 'no_category', pg_temp.id('cat_exp'))$$, 'one challenge of each kind per month');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind, category_id) VALUES (pg_temp.id('h1'), '2027-01-01', 'no_category', pg_temp.id('cat_inc'))$$, 'the category must be an expense category');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind, category_id) VALUES (pg_temp.id('h1'), '2027-01-01', 'no_category', pg_temp.id('cat_h2'))$$, 'the category must belong to the household');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind) VALUES (pg_temp.id('h1'), '2026-12-01', 'no_spend_days')$$, 'no-spend days need a target');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind) VALUES (pg_temp.id('h1'), '2026-12-15', 'spend_less')$$, 'months start on day 1');
INSERT INTO public.challenges (household_id, month, kind, target) VALUES (pg_temp.id('h1'), '2026-12-01', 'no_spend_days', 8);
SELECT pg_temp.assert_fails($$UPDATE public.challenges SET target = 1 WHERE household_id = pg_temp.id('h1')$$, 'challenges cannot be edited');
SELECT pg_temp.logout();

-- Viewers watch, outsiders see nothing ------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.challenges WHERE household_id = pg_temp.id('h1')) = 2, 'viewers see challenges');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind) VALUES (pg_temp.id('h1'), '2026-12-01', 'daily_log')$$, 'viewers cannot start challenges');
DELETE FROM public.challenges WHERE id = pg_temp.id('ch');
SELECT pg_temp.assert((SELECT count(*) FROM public.challenges WHERE id = pg_temp.id('ch')) = 1, 'viewers cannot drop challenges');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.challenges WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see challenges');
SELECT pg_temp.assert_fails($$INSERT INTO public.challenges (household_id, month, kind) VALUES (pg_temp.id('h1'), '2026-12-01', 'daily_log')$$, 'other households cannot start challenges');
DELETE FROM public.challenges WHERE id = pg_temp.id('ch');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT count(*) FROM public.challenges WHERE id = pg_temp.id('ch')) = 1, 'other households cannot drop challenges');

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
DELETE FROM public.challenges WHERE id = pg_temp.id('ch');
SELECT pg_temp.assert((SELECT count(*) FROM public.challenges WHERE id = pg_temp.id('ch')) = 0, 'members drop challenges');
SELECT pg_temp.logout();

-- Weekly summary preference -------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
INSERT INTO public.notification_preferences (user_id, weekly) VALUES ('00000000-0000-0000-0000-0000000000c3', false);
UPDATE public.notification_preferences SET weekly = true WHERE user_id = '00000000-0000-0000-0000-0000000000c3';
SELECT pg_temp.assert((SELECT weekly FROM public.notification_preferences WHERE user_id = '00000000-0000-0000-0000-0000000000c3'), 'users turn the weekly summary on and off');
SELECT pg_temp.logout();

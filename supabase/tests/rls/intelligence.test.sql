-- RLS tests for Phase 5: goals, contributions and the daily flows function.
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

INSERT INTO ids SELECT 'acc_main', id FROM public.accounts WHERE household_id = pg_temp.id('h1');
INSERT INTO ids SELECT 'cat_food', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND kind = 'expense' AND parent_id IS NULL ORDER BY sort_order LIMIT 1;

-- Goals ---------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('goal', gen_random_uuid()), ('card', gen_random_uuid());
INSERT INTO public.goals (id, household_id, name, target_minor, target_date, account_id, completed_at, created_by)
VALUES (pg_temp.id('goal'), pg_temp.id('h1'), 'Trip', 10000, '2027-06-01', pg_temp.id('acc_main'), now(), '00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT completed_at IS NULL AND created_by = '00000000-0000-0000-0000-0000000000a1' FROM public.goals WHERE id = pg_temp.id('goal')), 'server owns completed_at and created_by');
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('card'), pg_temp.id('h1'), 'Card', 'credit_card');
SELECT pg_temp.assert_fails($$UPDATE public.goals SET account_id = pg_temp.id('card') WHERE id = pg_temp.id('goal')$$, 'a goal cannot be linked to a credit card');
SELECT pg_temp.assert_fails($$UPDATE public.goals SET completed_at = now() WHERE id = pg_temp.id('goal')$$, 'completed_at cannot be set by users');
SELECT pg_temp.assert_fails($$DELETE FROM public.goals WHERE id = pg_temp.id('goal')$$, 'goals are archived, not deleted');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert_fails($$INSERT INTO public.goals (household_id, name, target_minor) VALUES (pg_temp.id('h1'), 'Mine', 100)$$, 'members cannot create goals');
UPDATE public.goals SET name = 'Hacked' WHERE id = pg_temp.id('goal');
SELECT pg_temp.assert((SELECT name FROM public.goals WHERE id = pg_temp.id('goal')) = 'Trip', 'members cannot edit goals');
INSERT INTO ids VALUES ('c_bruno', gen_random_uuid());
INSERT INTO public.goal_contributions (id, household_id, goal_id, user_id, amount_minor, contributed_on)
VALUES (pg_temp.id('c_bruno'), pg_temp.id('h1'), pg_temp.id('goal'), '00000000-0000-0000-0000-0000000000a1', 6000, '2026-03-01');
SELECT pg_temp.assert((SELECT user_id FROM public.goal_contributions WHERE id = pg_temp.id('c_bruno')) = '00000000-0000-0000-0000-0000000000b2', 'a contribution is recorded as the caller''s');
SELECT pg_temp.assert((SELECT completed_at IS NULL FROM public.goals WHERE id = pg_temp.id('goal')), 'not complete below the target');
SELECT pg_temp.assert_fails($$INSERT INTO public.goal_contributions (household_id, goal_id, amount_minor, contributed_on) VALUES (pg_temp.id('h1'), pg_temp.id('goal'), -7000, '2026-03-02')$$, 'cannot withdraw more than the goal holds');
INSERT INTO public.goal_contributions (household_id, goal_id, amount_minor, contributed_on) VALUES (pg_temp.id('h1'), pg_temp.id('goal'), 4000, '2026-03-02');
SELECT pg_temp.assert((SELECT completed_at IS NOT NULL FROM public.goals WHERE id = pg_temp.id('goal')), 'reaching the target completes the goal');
DELETE FROM public.goal_contributions WHERE id = pg_temp.id('c_bruno');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM public.goal_contributions WHERE id = pg_temp.id('c_bruno')), 'members remove their own contributions');
SELECT pg_temp.assert((SELECT completed_at IS NULL FROM public.goals WHERE id = pg_temp.id('goal')), 'dropping below the target reopens the goal');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.goals WHERE household_id = pg_temp.id('h1')) = 1, 'viewers see goals');
SELECT pg_temp.assert_fails($$INSERT INTO public.goal_contributions (household_id, goal_id, amount_minor, contributed_on) VALUES (pg_temp.id('h1'), pg_temp.id('goal'), 100, '2026-03-03')$$, 'viewers cannot contribute');
DELETE FROM public.goal_contributions WHERE household_id = pg_temp.id('h1');
SELECT pg_temp.assert((SELECT count(*) FROM public.goal_contributions WHERE household_id = pg_temp.id('h1')) = 1, 'viewers cannot remove contributions');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.goals WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see goals');
SELECT pg_temp.assert((SELECT count(*) FROM public.goal_contributions WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see contributions');
SELECT pg_temp.assert_fails($$INSERT INTO public.goal_contributions (household_id, goal_id, amount_minor, contributed_on) VALUES (pg_temp.id('h1'), pg_temp.id('goal'), 100, '2026-03-03')$$, 'other households cannot contribute');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
UPDATE public.goals SET target_minor = 4000 WHERE id = pg_temp.id('goal');
SELECT pg_temp.assert((SELECT completed_at IS NOT NULL FROM public.goals WHERE id = pg_temp.id('goal')), 'lowering the target can complete the goal');
UPDATE public.goals SET archived_at = now() WHERE id = pg_temp.id('goal');
SELECT pg_temp.assert_fails($$INSERT INTO public.goal_contributions (household_id, goal_id, amount_minor, contributed_on) VALUES (pg_temp.id('h1'), pg_temp.id('goal'), 100, '2026-03-04')$$, 'archived goals take no contributions');
SELECT pg_temp.logout();

-- Daily flows ---------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, category_id, occurred_on, is_private)
VALUES (pg_temp.id('h1'), 'expense', 700, pg_temp.id('acc_main'), pg_temp.id('cat_food'), '2026-04-02', true);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('h1'), 'income', 5000, pg_temp.id('acc_main'), '2026-04-01'),
       (pg_temp.id('h1'), 'expense', 300, pg_temp.id('acc_main'), '2026-04-02');
SELECT pg_temp.assert((SELECT expense_minor FROM public.daily_flows(pg_temp.id('h1'), '2026-04-01', '2026-04-30') WHERE day = '2026-04-02') = 1000, 'daily flows include others'' private entries as amounts');
SELECT pg_temp.assert((SELECT income_minor FROM public.daily_flows(pg_temp.id('h1'), '2026-04-01', '2026-04-30') WHERE day = '2026-04-01') = 5000, 'daily flows sum income');
SELECT pg_temp.assert(public.first_entry_day(pg_temp.id('h1')) = '2026-04-01', 'first entry day');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('h1'), 'expense', 4000, pg_temp.id('card'), '2026-04-03');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on, paid_on, affects_balance)
VALUES (pg_temp.id('h1'), 'expense', 900, pg_temp.id('acc_main'), '2026-04-03', '2026-04-03', false);
SELECT pg_temp.assert(public.variable_cash_spending(pg_temp.id('h1'), '2026-04-01', '2026-04-30') = 1000, 'cash spending counts private entries and skips card purchases and entries paid outside the wallet');
SELECT pg_temp.assert(public.variable_cash_spending(pg_temp.id('h1'), '2026-04-03', '2026-04-30') = 0, 'cash spending respects the range');
SELECT pg_temp.assert_fails($$SELECT public.variable_cash_spending(pg_temp.id('h1'), '2020-01-01', '2026-01-01')$$, 'cash spending rejects very long ranges');
SELECT pg_temp.assert_fails($$SELECT * FROM public.daily_flows(pg_temp.id('h1'), '2020-01-01', '2026-01-01')$$, 'daily flows reject very long ranges');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert_fails($$SELECT * FROM public.daily_flows(pg_temp.id('h1'), '2026-04-01', '2026-04-30')$$, 'other households cannot read daily flows');
SELECT pg_temp.assert_fails($$SELECT public.first_entry_day(pg_temp.id('h1'))$$, 'other households cannot read the first entry day');
SELECT pg_temp.assert_fails($$SELECT public.variable_cash_spending(pg_temp.id('h1'), '2026-04-01', '2026-04-30')$$, 'other households cannot read cash spending');
SELECT pg_temp.logout();

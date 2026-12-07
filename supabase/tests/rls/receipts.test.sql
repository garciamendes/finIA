-- Expected income waits for "Did you receive it?" (ADR-059).
-- Users: ana (owner of H1), bruno (viewer of H1).

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'bruno@example.com');

CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON ids TO authenticated, anon;
CREATE FUNCTION pg_temp.id(p_key text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM ids WHERE k = p_key $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;
CREATE FUNCTION pg_temp.balance() RETURNS bigint LANGUAGE sql AS $$
  SELECT balance_minor FROM public.account_balances(pg_temp.id('h1'), pg_temp.today()) WHERE account_id = pg_temp.id('acc') $$;
CREATE FUNCTION pg_temp.committed() RETURNS bigint LANGUAGE sql AS $$
  SELECT committed_minor FROM public.account_balances(pg_temp.id('h1'), pg_temp.today()) WHERE account_id = pg_temp.id('acc') $$;

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('h1', public.create_household('Casa', 'BRL', 'America/Sao_Paulo'));
SELECT public.create_invite(pg_temp.id('h1'), 'viewer', repeat('a', 64), now() + interval '1 day', NULL);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT public.accept_invite(repeat('a', 64));
SELECT pg_temp.logout();

INSERT INTO ids SELECT 'acc', id FROM public.accounts WHERE household_id = pg_temp.id('h1');
INSERT INTO ids VALUES ('future', gen_random_uuid()), ('past', gen_random_uuid()), ('rule', gen_random_uuid()),
  ('quiet_rule', gen_random_uuid()), ('bill', gen_random_uuid());

-- Typed-in income ----------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, description) VALUES
  (pg_temp.id('future'), pg_temp.id('h1'), 'income', 5000, pg_temp.id('acc'), pg_temp.today() + 3, 'Freela'),
  (pg_temp.id('past'), pg_temp.id('h1'), 'income', 700, pg_temp.id('acc'), pg_temp.today() - 1, 'Pix'),
  (pg_temp.id('bill'), pg_temp.id('h1'), 'expense', 300, pg_temp.id('acc'), pg_temp.today() + 3, 'Luz');
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('future')), 'income dated in the future waits for confirmation');
SELECT pg_temp.assert(NOT (SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('past')), 'income dated today or before counts right away');
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('bill')), 'bills dated in the future wait for "did you pay it?" too (ADR-061)');

-- Its day comes, but the money did not.
UPDATE public.transactions SET occurred_on = pg_temp.today() WHERE id = pg_temp.id('future');
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('future')), 'it still waits on its day');
SELECT pg_temp.assert(pg_temp.balance() = 700, 'waiting income is left out of the balance');
SELECT pg_temp.assert(pg_temp.committed() = 5400, 'but still counts in the committed balance');
SELECT pg_temp.assert((SELECT coalesce(sum(income_minor), 0) FROM public.daily_flows(pg_temp.id('h1'), pg_temp.today() - 5, pg_temp.today())) = 700, 'waiting income is left out of the day flows (month income, charts)');
SELECT pg_temp.assert((SELECT coalesce(sum(total_minor), 0) FROM public.category_totals(pg_temp.id('h1'), pg_temp.today() - 5, pg_temp.today()) WHERE type = 'income') = 700, 'and out of category totals');
UPDATE public.transactions SET occurred_on = pg_temp.today() + 2 WHERE id = pg_temp.id('future');
SELECT pg_temp.assert((SELECT coalesce(sum(income_minor), 0) FROM public.daily_flows(pg_temp.id('h1'), pg_temp.today() + 1, pg_temp.today() + 5)) = 5000, 'expected income after today still feeds the forecast');
UPDATE public.transactions SET occurred_on = pg_temp.today() WHERE id = pg_temp.id('future');

-- Confirmed.
UPDATE public.transactions SET awaiting_receipt = false WHERE id = pg_temp.id('future');
SELECT pg_temp.assert(pg_temp.balance() = 5700, 'confirmed income counts in the balance');
SELECT pg_temp.assert((SELECT bool_or(changes ? 'awaiting_receipt') FROM public.transaction_events WHERE transaction_id = pg_temp.id('future')), 'the answer is in the entry history');
UPDATE public.transactions SET awaiting_receipt = true WHERE id = pg_temp.id('future');
UPDATE public.transactions SET type = 'expense' WHERE id = pg_temp.id('future');
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('future')), 'an income turned into a bill keeps waiting (now for "did you pay it?")');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.transactions SET awaiting_receipt = false WHERE id = pg_temp.id('past');
SELECT pg_temp.logout();
SELECT pg_temp.assert(NOT (SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('past')), 'viewers cannot confirm (row unchanged)');

-- Recurring income ---------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, description, frequency, start_on, confirm_receipt) VALUES
  (pg_temp.id('rule'), pg_temp.id('h1'), 'income', 100000, pg_temp.id('acc'), 'Salário', 'monthly', pg_temp.today() - 40, true),
  (pg_temp.id('quiet_rule'), pg_temp.id('h1'), 'income', 2000, pg_temp.id('acc'), 'Aluguel', 'monthly', pg_temp.today() - 40, false);
SELECT pg_temp.logout();
-- Pretend both rules were created 20 days ago: the first occurrence is from before that, the second after.
UPDATE public.recurring_rules SET created_at = now() - interval '20 days' WHERE id IN (pg_temp.id('rule'), pg_temp.id('quiet_rule'));
INSERT INTO ids VALUES ('today_rule', gen_random_uuid());
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.run_due_recurring(pg_temp.id('h1'));
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE recurring_rule_id = pg_temp.id('rule')) = 2, 'both occurrences are posted');
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE recurring_rule_id = pg_temp.id('rule') AND awaiting_receipt) = 1, 'only the occurrence due after the rule was created waits');
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE recurring_rule_id = pg_temp.id('quiet_rule') AND awaiting_receipt) = 0, 'rules that do not ask post income as received');
INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, description, frequency, start_on) VALUES
  (pg_temp.id('today_rule'), pg_temp.id('h1'), 'income', 50000, pg_temp.id('acc'), 'Pai', 'monthly', pg_temp.today());
SELECT public.run_due_recurring(pg_temp.id('h1'));
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE recurring_rule_id = pg_temp.id('today_rule')), 'a rule created on its due day asks for that occurrence too');
UPDATE public.recurring_rules SET confirm_receipt = false WHERE id = pg_temp.id('rule');
SELECT pg_temp.assert(NOT (SELECT confirm_receipt FROM public.recurring_rules WHERE id = pg_temp.id('rule')), 'members can turn the question off for a rule');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.notification_preferences SET incomes = false;
INSERT INTO public.notification_preferences (user_id, incomes) VALUES ('00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.assert(NOT (SELECT incomes FROM public.notification_preferences), 'members can turn the incomes push off');
SELECT pg_temp.logout();

-- Bills (ADR-061) ----------------------------------------------------------------
INSERT INTO ids VALUES ('card', gen_random_uuid()), ('card_buy', gen_random_uuid()), ('bill_rule', gen_random_uuid()), ('card_rule', gen_random_uuid());
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('card'), pg_temp.id('h1'), 'Card', 'credit_card');
INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day) VALUES (pg_temp.id('card'), pg_temp.id('h1'), 5, 12);
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, description)
VALUES (pg_temp.id('card_buy'), pg_temp.id('h1'), 'expense', 900, pg_temp.id('card'), pg_temp.today() + 4, 'Flight');
SELECT pg_temp.assert(NOT (SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('card_buy')), 'card purchases never wait (paid through the card bill)');

-- The bill's day comes: out of the balance and the spending until paid.
UPDATE public.transactions SET occurred_on = pg_temp.today() WHERE id = pg_temp.id('bill');
SELECT pg_temp.assert((SELECT coalesce(sum(expense_minor), 0) FROM public.daily_flows(pg_temp.id('h1'), pg_temp.today(), pg_temp.today())) = 0, 'a due bill not paid yet is not spending yet');
UPDATE public.transactions SET paid_on = pg_temp.today() WHERE id = pg_temp.id('bill');
SELECT pg_temp.assert(NOT (SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('bill')), 'paying a bill confirms it');
SELECT pg_temp.assert((SELECT coalesce(sum(expense_minor), 0) FROM public.daily_flows(pg_temp.id('h1'), pg_temp.today(), pg_temp.today())) = 300, 'then it is spending');
UPDATE public.transactions SET awaiting_receipt = true WHERE id = pg_temp.id('bill');
SELECT pg_temp.assert(NOT (SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('bill')), 'a paid bill cannot wait');
UPDATE public.transactions SET paid_on = NULL, awaiting_receipt = true WHERE id = pg_temp.id('bill');
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE id = pg_temp.id('bill')), 'undoing the payment makes it wait again');

INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, description, frequency, start_on) VALUES
  (pg_temp.id('bill_rule'), pg_temp.id('h1'), 'expense', 15000, pg_temp.id('acc'), 'Rent', 'monthly', pg_temp.today()),
  (pg_temp.id('card_rule'), pg_temp.id('h1'), 'expense', 3990, pg_temp.id('card'), 'Streaming', 'monthly', pg_temp.today());
SELECT public.run_due_recurring(pg_temp.id('h1'));
SELECT pg_temp.assert((SELECT awaiting_receipt FROM public.transactions WHERE recurring_rule_id = pg_temp.id('bill_rule')), 'recurring bills wait for "did you pay it?"');
SELECT pg_temp.assert(NOT (SELECT awaiting_receipt FROM public.transactions WHERE recurring_rule_id = pg_temp.id('card_rule')), 'recurring card charges do not');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.notification_preferences SET payments = false;
SELECT pg_temp.assert(NOT (SELECT payments FROM public.notification_preferences), 'members can turn the payments push off');
SELECT pg_temp.logout();

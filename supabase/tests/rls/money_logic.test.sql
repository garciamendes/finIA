-- RLS tests for Phase 4: private transactions, card invoices, splits,
-- recurring rules, budgets, settlements, installment plans and the totals
-- functions. Users: ana (owner of H1), bruno (member), carla (viewer),
-- dave (owner of H2, unrelated household).

-- Dates in these tests are the São Paulo household's local day (the app uses it too); a UTC
-- current_date runs a day ahead late in the evening and flips entries to "scheduled".
SET LOCAL TIME ZONE 'America/Sao_Paulo';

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
INSERT INTO ids SELECT 'cat_sub', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND parent_id IS NOT NULL LIMIT 1;
INSERT INTO ids SELECT 'cat_income', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND kind = 'income' LIMIT 1;

-- Capability map ------------------------------------------------------------
SELECT pg_temp.assert(private.role_can('member', 'recurring.manage') AND NOT private.role_can('viewer', 'recurring.manage'), 'members manage recurring rules, viewers do not');
SELECT pg_temp.assert(private.role_can('member', 'settlements.record') AND NOT private.role_can('viewer', 'settlements.record'), 'members record settlements, viewers do not');

-- Credit card and invoice month ---------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('card', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('card'), pg_temp.id('h1'), 'Card', 'credit_card');
INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day) VALUES (pg_temp.id('card'), pg_temp.id('h1'), 5, 12);

INSERT INTO ids VALUES ('buy_before', gen_random_uuid()), ('buy_on', gen_random_uuid()), ('payment', gen_random_uuid()), ('plain', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, invoice_month)
VALUES
  (pg_temp.id('buy_before'), pg_temp.id('h1'), 'expense', 1000, pg_temp.id('card'), '2026-03-04', '2030-01-01'),
  (pg_temp.id('buy_on'), pg_temp.id('h1'), 'expense', 2000, pg_temp.id('card'), '2026-03-05', NULL),
  (pg_temp.id('plain'), pg_temp.id('h1'), 'expense', 500, pg_temp.id('acc_main'), '2026-03-05', '2026-03-01');
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, to_account_id, occurred_on, invoice_month)
VALUES (pg_temp.id('payment'), pg_temp.id('h1'), 'transfer', 1000, pg_temp.id('acc_main'), pg_temp.id('card'), '2026-03-10', '2026-03-01');
SELECT pg_temp.assert((SELECT invoice_month FROM public.transactions WHERE id = pg_temp.id('buy_before')) = '2026-03-01', 'a purchase before the closing day goes to this month''s invoice (spoofed value ignored)');
SELECT pg_temp.assert((SELECT invoice_month FROM public.transactions WHERE id = pg_temp.id('buy_on')) = '2026-04-01', 'a purchase on the closing day goes to the next invoice');
SELECT pg_temp.assert((SELECT invoice_month FROM public.transactions WHERE id = pg_temp.id('plain')) IS NULL, 'non-card entries have no invoice');
SELECT pg_temp.assert((SELECT invoice_month FROM public.transactions WHERE id = pg_temp.id('payment')) = '2026-03-01', 'a payment keeps the invoice it pays');
UPDATE public.transactions SET occurred_on = '2026-03-20' WHERE id = pg_temp.id('buy_before');
SELECT pg_temp.assert((SELECT invoice_month FROM public.transactions WHERE id = pg_temp.id('buy_before')) = '2026-04-01', 'changing the date moves the purchase to the right invoice');
SELECT pg_temp.assert(
  (SELECT charges_minor = 3000 AND payments_minor = 0 FROM public.invoice_totals(pg_temp.id('h1'), pg_temp.id('card'), '2026-04-01', '2026-04-01')),
  'invoice totals add up the charges of the invoice'
);
SELECT pg_temp.assert(
  (SELECT payments_minor = 1000 FROM public.invoice_totals(pg_temp.id('h1'), pg_temp.id('card'), '2026-03-01', '2026-03-01')),
  'invoice totals count payments linked to the invoice'
);
SELECT pg_temp.assert((SELECT paid_by FROM public.transactions WHERE id = pg_temp.id('plain')) = '00000000-0000-0000-0000-0000000000a1', 'the payer defaults to the author');
SELECT pg_temp.assert_fails(
  $$UPDATE public.transactions SET paid_by = '00000000-0000-0000-0000-0000000000d4' WHERE id = pg_temp.id('plain')$$,
  'the payer must be a household member'
);
SELECT pg_temp.logout();

-- Private transactions -------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('secret', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, category_id, occurred_on, description, is_private)
VALUES (pg_temp.id('secret'), pg_temp.id('h1'), 'expense', 7000, pg_temp.id('acc_main'), pg_temp.id('cat_food'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'Gift for Ana', true);
INSERT INTO public.tags (household_id, name) VALUES (pg_temp.id('h1'), 'surprise');
INSERT INTO public.transaction_tags (transaction_id, tag_id, household_id)
SELECT pg_temp.id('secret'), id, pg_temp.id('h1') FROM public.tags WHERE name = 'surprise';
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE id = pg_temp.id('secret')) = 1, 'the author sees their private entry');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE id = pg_temp.id('secret')) = 0, 'other members (even the owner) cannot see a private entry');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_tags WHERE transaction_id = pg_temp.id('secret')) = 0, 'nor its tags');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_events WHERE transaction_id = pg_temp.id('secret')) = 0, 'nor its history');
SELECT pg_temp.assert(
  (SELECT balance_minor FROM public.account_balances(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date) WHERE account_id = pg_temp.id('acc_main')) = -8500,
  'account balances still include private entries'
);
SELECT pg_temp.assert(
  (SELECT total_minor FROM public.category_totals(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, (now() AT TIME ZONE 'America/Sao_Paulo')::date) WHERE category_id = pg_temp.id('cat_food')) = 7000,
  'category totals still include private entries'
);
UPDATE public.transactions SET is_private = false WHERE id = pg_temp.id('secret');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT is_private FROM public.transactions WHERE id = pg_temp.id('secret')), 'another member cannot make a private entry public');

-- Mark as paid: the author marks it paid outside the wallet; balances drop it.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.transactions SET paid_on = (now() AT TIME ZONE 'America/Sao_Paulo')::date, affects_balance = false WHERE id = pg_temp.id('secret');
SELECT pg_temp.assert((SELECT paid_on FROM public.transactions WHERE id = pg_temp.id('secret')) = (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'the author marks an entry as paid');
SELECT pg_temp.assert(
  (SELECT balance_minor FROM public.account_balances(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date) WHERE account_id = pg_temp.id('acc_main')) = -8500 + (SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('secret')),
  'an entry paid outside the wallet leaves account balances'
);
SELECT pg_temp.assert(
  (SELECT total_minor FROM public.category_totals(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, (now() AT TIME ZONE 'America/Sao_Paulo')::date) WHERE category_id = pg_temp.id('cat_food')) = 7000,
  'but still counts as spending'
);
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.transaction_events WHERE transaction_id = pg_temp.id('secret') AND changes ? 'paid_on') = 1,
  'marking as paid shows in the history'
);
SELECT pg_temp.assert_fails(
  $$UPDATE public.transactions SET paid_on = NULL WHERE id = pg_temp.id('secret')$$,
  'an entry kept out of balances must stay marked as paid'
);
UPDATE public.transactions SET paid_on = NULL, affects_balance = true WHERE id = pg_temp.id('secret');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
UPDATE public.transactions SET paid_on = (now() AT TIME ZONE 'America/Sao_Paulo')::date WHERE household_id = pg_temp.id('h1');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE household_id = pg_temp.id('h1') AND paid_on IS NOT NULL) = 0, 'viewers cannot mark entries as paid');

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert_fails($$SELECT * FROM public.account_balances(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$, 'outsiders cannot read another household''s balances');
SELECT pg_temp.assert_fails($$SELECT * FROM public.category_totals(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$, 'outsiders cannot read another household''s totals');
SELECT pg_temp.assert_fails($$SELECT * FROM public.invoice_totals(pg_temp.id('h1'), pg_temp.id('card'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$, 'outsiders cannot read another household''s invoices');
SELECT pg_temp.logout();

-- Expense splits (shares are checked at commit; the helpers force the check) -
CREATE FUNCTION pg_temp.split(p_txn uuid, p_shares bigint[], p_users uuid[]) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.transactions SET split_mode = 'fixed' WHERE id = p_txn;
  INSERT INTO public.transaction_splits (transaction_id, household_id, user_id, share_minor)
  SELECT p_txn, pg_temp.id('h1'), u, s FROM unnest(p_users, p_shares) AS x(u, s);
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
END;
$$;

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('dinner', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('dinner'), pg_temp.id('h1'), 'expense', 10000, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date);
SELECT pg_temp.split(pg_temp.id('dinner'), ARRAY[6000, 4000]::bigint[], ARRAY['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2']::uuid[]);
SELECT pg_temp.assert((SELECT sum(share_minor) FROM public.transaction_splits WHERE transaction_id = pg_temp.id('dinner')) = 10000, 'a split whose shares add up is saved');
SELECT pg_temp.assert_fails(
  $$SELECT pg_temp.split(pg_temp.id('plain'), ARRAY[100, 100]::bigint[], ARRAY['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2']::uuid[])$$,
  'shares must add up to the amount'
);
SELECT pg_temp.assert_fails(
  $$SELECT pg_temp.split(pg_temp.id('plain'), ARRAY[250, 250]::bigint[], ARRAY['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000d4']::uuid[])$$,
  'shares can only go to household members'
);
SELECT pg_temp.assert_fails(
  $$UPDATE public.transactions SET amount_minor = 9000 WHERE id = pg_temp.id('dinner'); SET CONSTRAINTS ALL IMMEDIATE$$,
  'changing the amount of a split expense without new shares fails'
);
SET CONSTRAINTS ALL DEFERRED;
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_splits WHERE transaction_id = pg_temp.id('dinner')) = 2, 'members see the splits');
SELECT pg_temp.assert_fails(
  $$UPDATE public.transactions SET split_mode = 'equal' WHERE id = pg_temp.id('secret')$$,
  'a private entry cannot be split'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transaction_splits (transaction_id, household_id, user_id, share_minor) VALUES (pg_temp.id('dinner'), pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000c3', 1)$$,
  'viewers cannot change splits'
);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_splits WHERE household_id = pg_temp.id('h1')) = 0, 'outsiders see no splits');
SELECT pg_temp.logout();

-- Recurring rules -----------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('rule_rent', gen_random_uuid());
INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, category_id, description, frequency, start_on, generated_count, next_on)
VALUES (pg_temp.id('rule_rent'), pg_temp.id('h1'), 'expense', 150000, pg_temp.id('acc_main'), pg_temp.id('cat_food'), 'Rent', 'monthly',
  ((now() AT TIME ZONE 'America/Sao_Paulo')::date - interval '2 months')::date, 99, '2000-01-01');
SELECT pg_temp.assert(
  (SELECT generated_count = 0 AND next_on = start_on AND created_by = '00000000-0000-0000-0000-0000000000b2' FROM public.recurring_rules WHERE id = pg_temp.id('rule_rent')),
  'a new rule starts at its first occurrence (spoofed schedule ignored)'
);
SELECT pg_temp.assert_fails(
  $$UPDATE public.recurring_rules SET frequency = 'weekly' WHERE id = pg_temp.id('rule_rent')$$,
  'the schedule of a rule cannot change'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert(public.run_due_recurring(pg_temp.id('h1')) = 3, 'due occurrences are posted (start, +1 and +2 months)');
SELECT pg_temp.assert((SELECT auth.uid()) = '00000000-0000-0000-0000-0000000000a1', 'the caller''s identity is restored after posting');
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.transactions WHERE recurring_rule_id = pg_temp.id('rule_rent') AND created_by = '00000000-0000-0000-0000-0000000000b2') = 3,
  'posted entries are authored by the rule''s creator'
);
SELECT pg_temp.assert(public.run_due_recurring(pg_temp.id('h1')) = 0, 'posting again creates nothing');
SELECT pg_temp.assert(
  (SELECT next_on = private.recurrence_date(start_on, 'monthly', 1, 3) FROM public.recurring_rules WHERE id = pg_temp.id('rule_rent')),
  'the next date moves past today'
);
UPDATE public.recurring_rules SET paused_at = now() WHERE id = pg_temp.id('rule_rent');
SELECT pg_temp.assert((SELECT paused_at IS NOT NULL FROM public.recurring_rules WHERE id = pg_temp.id('rule_rent')), 'the owner can pause any rule');
INSERT INTO ids VALUES ('rule_ana', gen_random_uuid());
INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, category_id, frequency, start_on)
VALUES (pg_temp.id('rule_ana'), pg_temp.id('h1'), 'income', 500000, pg_temp.id('acc_main'), pg_temp.id('cat_income'), 'monthly', ((now() AT TIME ZONE 'America/Sao_Paulo')::date + 10));
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.recurring_rules SET amount_minor = 1 WHERE id = pg_temp.id('rule_ana');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT amount_minor FROM public.recurring_rules WHERE id = pg_temp.id('rule_ana')) = 500000, 'members cannot change other members'' rules');

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.recurring_rules (household_id, type, amount_minor, account_id, frequency, start_on) VALUES (pg_temp.id('h1'), 'expense', 100, pg_temp.id('acc_main'), 'monthly', (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'viewers cannot create rules'
);
SELECT pg_temp.assert_fails($$SELECT public.run_due_recurring(pg_temp.id('h1'))$$, 'viewers cannot post due occurrences');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.recurring_rules WHERE household_id = pg_temp.id('h1')) = 0, 'outsiders see no rules');
SELECT pg_temp.assert_fails($$SELECT public.run_due_recurring(pg_temp.id('h1'))$$, 'outsiders cannot post another household''s rules');
SELECT pg_temp.logout();

-- A rule whose account was archived is paused with the error.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('old_acc', gen_random_uuid()), ('rule_old', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('old_acc'), pg_temp.id('h1'), 'Old', 'checking');
INSERT INTO public.recurring_rules (id, household_id, type, amount_minor, account_id, frequency, start_on)
VALUES (pg_temp.id('rule_old'), pg_temp.id('h1'), 'expense', 100, pg_temp.id('old_acc'), 'weekly', (now() AT TIME ZONE 'America/Sao_Paulo')::date);
UPDATE public.accounts SET archived_at = now() WHERE id = pg_temp.id('old_acc');
SELECT public.run_due_recurring(pg_temp.id('h1'));
SELECT pg_temp.assert(
  (SELECT paused_at IS NOT NULL AND last_error IS NOT NULL FROM public.recurring_rules WHERE id = pg_temp.id('rule_old')),
  'a failing rule is paused with its error'
);
SELECT pg_temp.logout();

-- Private rules are hidden like private entries.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO public.recurring_rules (household_id, type, amount_minor, account_id, frequency, start_on, is_private, description)
VALUES (pg_temp.id('h1'), 'expense', 100, pg_temp.id('acc_main'), 'monthly', (now() AT TIME ZONE 'America/Sao_Paulo')::date + 3, true, 'Therapy');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.recurring_rules WHERE description = 'Therapy') = 0, 'private rules are hidden from other members');
SELECT pg_temp.logout();

-- Budgets -------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.budgets (household_id, category_id, month, amount_minor) VALUES (pg_temp.id('h1'), pg_temp.id('cat_food'), '2026-11-01', 80000);
SELECT pg_temp.assert(
  (SELECT updated_by FROM public.budgets WHERE category_id = pg_temp.id('cat_food')) = '00000000-0000-0000-0000-0000000000a1',
  'owners set budgets'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.budgets (household_id, category_id, month, amount_minor) VALUES (pg_temp.id('h1'), pg_temp.id('cat_sub'), '2026-11-01', 100)$$,
  'budgets are per top-level category'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.budgets (household_id, category_id, month, amount_minor) VALUES (pg_temp.id('h1'), pg_temp.id('cat_income'), '2026-11-01', 100)$$,
  'budgets are for expense categories'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.budgets (household_id, category_id, month, amount_minor) VALUES (pg_temp.id('h1'), pg_temp.id('cat_food'), '2026-12-15', 100)$$,
  'a budget month starts on day 1'
);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.budgets WHERE household_id = pg_temp.id('h1')) = 1, 'members see budgets');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.budgets (household_id, category_id, month, amount_minor) VALUES (pg_temp.id('h1'), pg_temp.id('cat_food'), '2026-12-01', 100)$$,
  'members cannot set budgets'
);
UPDATE public.budgets SET amount_minor = 1 WHERE household_id = pg_temp.id('h1');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT amount_minor FROM public.budgets WHERE category_id = pg_temp.id('cat_food')) = 80000, 'members cannot change budgets');
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.budgets WHERE household_id = pg_temp.id('h1')) = 0, 'outsiders see no budgets');
SELECT pg_temp.logout();

-- Settlements ---------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('settle', gen_random_uuid());
INSERT INTO public.settlements (id, household_id, from_user_id, to_user_id, amount_minor, settled_on, created_by)
VALUES (pg_temp.id('settle'), pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', 4000, (now() AT TIME ZONE 'America/Sao_Paulo')::date, '00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT created_by FROM public.settlements WHERE id = pg_temp.id('settle')) = '00000000-0000-0000-0000-0000000000b2', 'a member records a payment they made (author forced)');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlements (household_id, from_user_id, to_user_id, amount_minor, settled_on) VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c3', 100, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'members cannot record payments between other members'
);
INSERT INTO public.settlements (household_id, kind, from_user_id, to_user_id, amount_minor, settled_on, note)
VALUES (pg_temp.id('h1'), 'debt', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 1500, (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'Lunch');
SELECT pg_temp.assert((SELECT count(*) FROM public.settlements WHERE kind = 'debt' AND note = 'Lunch') = 1, 'a member registers a debt they are part of');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlements (household_id, kind, from_user_id, to_user_id, amount_minor, settled_on) VALUES (pg_temp.id('h1'), 'debt', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000c3', 100, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'members cannot register debts between other members'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlements (household_id, kind, from_user_id, to_user_id, amount_minor, settled_on) VALUES (pg_temp.id('h1'), 'gift', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 100, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'settlement kind is payment or debt'
);
INSERT INTO ids VALUES ('lunch', (SELECT id FROM public.settlements WHERE kind = 'debt' AND note = 'Lunch'));
INSERT INTO ids VALUES ('lunch_paid', gen_random_uuid());
INSERT INTO public.settlements (id, household_id, kind, from_user_id, to_user_id, amount_minor, settled_on, settles_id)
VALUES (pg_temp.id('lunch_paid'), pg_temp.id('h1'), 'payment', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b2', 1500, (now() AT TIME ZONE 'America/Sao_Paulo')::date, pg_temp.id('lunch'));
SELECT pg_temp.assert((SELECT settles_id FROM public.settlements WHERE id = pg_temp.id('lunch_paid')) = pg_temp.id('lunch'), 'a payment can mark a debt as paid');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlements (household_id, kind, from_user_id, to_user_id, amount_minor, settled_on, settles_id) VALUES (pg_temp.id('h1'), 'payment', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a1', 1500, (now() AT TIME ZONE 'America/Sao_Paulo')::date, pg_temp.id('lunch'))$$,
  'a payment only pays a debt between the same two people, in its direction'
);
INSERT INTO public.settlement_receipts (settlement_id, household_id, storage_path, file_name, mime_type, size_bytes)
VALUES (pg_temp.id('lunch_paid'), pg_temp.id('h1'), pg_temp.id('h1')::text || '/settlements/' || pg_temp.id('lunch_paid')::text || '/r.png', 'r.png', 'image/png', 10);
SELECT pg_temp.assert((SELECT created_by FROM public.settlement_receipts WHERE settlement_id = pg_temp.id('lunch_paid')) = '00000000-0000-0000-0000-0000000000b2', 'a party attaches proof of payment');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlement_receipts (settlement_id, household_id, storage_path, file_name, mime_type, size_bytes) VALUES (pg_temp.id('lunch'), pg_temp.id('h1'), 'elsewhere/r.png', 'r.png', 'image/png', 10)$$,
  'proof of payment lives under its settlement path'
);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.settlement_receipts WHERE settlement_id = pg_temp.id('lunch_paid')) = 1, 'members see proof of payment');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlement_receipts (settlement_id, household_id, storage_path, file_name, mime_type, size_bytes) VALUES (pg_temp.id('lunch'), pg_temp.id('h1'), pg_temp.id('h1')::text || '/settlements/' || pg_temp.id('lunch')::text || '/r.png', 'r.png', 'image/png', 10)$$,
  'people outside a debt cannot attach proof to it'
);
DELETE FROM public.settlement_receipts WHERE settlement_id = pg_temp.id('lunch_paid');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.settlement_receipts) = 0, 'outsiders see no proof of payment');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.settlement_receipts WHERE settlement_id = pg_temp.id('lunch_paid')) = 1, 'others cannot delete proof of payment');
DELETE FROM public.settlements WHERE id = pg_temp.id('lunch_paid');
DELETE FROM public.settlements WHERE kind = 'debt' AND note = 'Lunch';
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlements (household_id, from_user_id, to_user_id, amount_minor, settled_on) VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000a1', 100, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'settlements are between household members'
);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.settlements (household_id, from_user_id, to_user_id, amount_minor, settled_on) VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000a1', 100, (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'viewers cannot record settlements'
);
DELETE FROM public.settlements WHERE id = pg_temp.id('settle');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT count(*) FROM public.settlements WHERE id = pg_temp.id('settle')) = 1, 'viewers cannot delete settlements');
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.settlements WHERE household_id = pg_temp.id('h1')) = 0, 'outsiders see no settlements');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
DELETE FROM public.settlements WHERE id = pg_temp.id('settle');
SELECT pg_temp.assert((SELECT count(*) FROM public.settlements WHERE id = pg_temp.id('settle')) = 0, 'the author can delete a settlement');
SELECT pg_temp.logout();

-- Installment plans ---------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('plan', gen_random_uuid());
INSERT INTO public.installment_plans (id, household_id, account_id, total_minor, installments, first_on, description)
VALUES (pg_temp.id('plan'), pg_temp.id('h1'), pg_temp.id('card'), 30000, 3, '2026-03-01', 'TV');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on, installment_plan_id, installment_number)
SELECT pg_temp.id('h1'), 'expense', 10000, pg_temp.id('card'), ('2026-03-01'::date + make_interval(months => n - 1))::date, pg_temp.id('plan'), n
FROM generate_series(1, 3) AS n;
SELECT pg_temp.assert(
  (SELECT array_agg(invoice_month ORDER BY installment_number) FROM public.transactions WHERE installment_plan_id = pg_temp.id('plan'))
    = ARRAY['2026-03-01', '2026-04-01', '2026-05-01']::date[],
  'each installment lands in its own invoice'
);
SELECT pg_temp.assert_fails(
  $$UPDATE public.transactions SET installment_number = 9 WHERE installment_plan_id = pg_temp.id('plan')$$,
  'installment links cannot change'
);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.installment_plans WHERE id = pg_temp.id('plan')) = 1, 'members see plans of visible entries');
SELECT pg_temp.assert(
  (SELECT committed_minor - balance_minor FROM public.account_balances(pg_temp.id('h1'), '2026-03-31') WHERE account_id = pg_temp.id('card')) = -20000,
  'future installments count in the committed balance only'
);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.installment_plans WHERE household_id = pg_temp.id('h1')) = 0, 'outsiders see no plans');
SELECT pg_temp.logout();

-- Month-end rules -------------------------------------------------------------
SELECT pg_temp.assert(
  ARRAY(SELECT private.recurrence_date('2026-11-30', 'monthly', 1, n) FROM generate_series(0, 4) n)
    = ARRAY['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']::date[],
  'monthly rules starting on a month''s last day follow the last day of every month');
SELECT pg_temp.assert(private.recurrence_date('2026-01-31', 'monthly', 1, 2) = '2026-03-31', 'Jan 31 still reaches Mar 31');
SELECT pg_temp.assert(private.recurrence_date('2026-12-30', 'monthly', 1, 1) = '2027-01-30', 'other days keep the same day of the month');
SELECT pg_temp.assert(private.recurrence_date('2027-02-28', 'monthly', 2, 1) = '2027-04-30', 'every-2-months month-end rules');

-- Default categories follow the UI language passed at creation ----------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids VALUES ('h3', public.create_household('Casa nova', 'BRL', 'America/Sao_Paulo', 'pt-BR'));
INSERT INTO ids VALUES ('h4', public.create_household('New home', 'USD', 'America/New_York', 'en'));
SELECT pg_temp.assert(EXISTS (SELECT 1 FROM public.categories WHERE household_id = pg_temp.id('h3') AND name = 'Mercado'), 'pt-BR UI seeds Portuguese categories');
SELECT pg_temp.assert(EXISTS (SELECT 1 FROM public.categories WHERE household_id = pg_temp.id('h4') AND name = 'Groceries'), 'en UI seeds English categories');
SELECT pg_temp.logout();

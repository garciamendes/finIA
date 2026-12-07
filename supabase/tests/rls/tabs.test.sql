-- RLS and integrity tests for running tabs (transaction_items, ADR-057).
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

INSERT INTO ids SELECT 'acc', id FROM public.accounts WHERE household_id = pg_temp.id('h1');
INSERT INTO ids VALUES ('tab', gen_random_uuid()), ('private_tab', gen_random_uuid()), ('income', gen_random_uuid());

-- The total follows the items -------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, description)
VALUES (pg_temp.id('tab'), pg_temp.id('h1'), 'expense', 1200, pg_temp.id('acc'), '2026-12-31', 'Padaria');
INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on, note, created_by)
VALUES (pg_temp.id('tab'), pg_temp.id('h1'), 1200, '2026-12-01', 'pães', '00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT created_by FROM public.transaction_items) = '00000000-0000-0000-0000-0000000000a1', 'the author of an item is the caller (spoofed value ignored)');
INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on)
VALUES (pg_temp.id('tab'), pg_temp.id('h1'), 850, '2026-12-03'), (pg_temp.id('tab'), pg_temp.id('h1'), 300, '2026-12-05');
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tab')) = 2350, 'the entry amount is the sum of its items');
UPDATE public.transaction_items SET amount_minor = 400 WHERE amount_minor = 300;
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tab')) = 2450, 'editing an item updates the total');
DELETE FROM public.transaction_items WHERE amount_minor = 400;
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tab')) = 2050, 'removing an item updates the total');
SELECT pg_temp.assert_fails($$UPDATE public.transactions SET amount_minor = 999 WHERE id = pg_temp.id('tab')$$, 'the amount of a tab cannot be typed in');
SELECT pg_temp.assert_fails($$UPDATE public.transactions SET type = 'income' WHERE id = pg_temp.id('tab')$$, 'a tab stays an expense');
UPDATE public.transactions SET description = 'Padaria do Zé', paid_on = '2026-12-31' WHERE id = pg_temp.id('tab');
SELECT pg_temp.assert((SELECT description FROM public.transactions WHERE id = pg_temp.id('tab')) = 'Padaria do Zé', 'other fields of a tab still change, and it can be marked as paid');
SELECT pg_temp.assert_fails($$INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on) VALUES (pg_temp.id('tab'), pg_temp.id('h1'), 0, '2026-12-05')$$, 'an item has a positive amount');

INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('income'), pg_temp.id('h1'), 'income', 1000, pg_temp.id('acc'), '2026-12-05');
SELECT pg_temp.assert_fails($$INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on) VALUES (pg_temp.id('income'), pg_temp.id('h1'), 100, '2026-12-05')$$, 'only expenses take items');
SELECT pg_temp.assert_fails($$INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on) VALUES (pg_temp.id('tab'), pg_temp.id('h2'), 100, '2026-12-05')$$, 'an item belongs to the entry''s household');

INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, is_private)
VALUES (pg_temp.id('private_tab'), pg_temp.id('h1'), 'expense', 500, pg_temp.id('acc'), '2026-12-31', true);
INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on)
VALUES (pg_temp.id('private_tab'), pg_temp.id('h1'), 500, '2026-12-02');
SELECT pg_temp.logout();

-- Other members ----------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_items) = 2, 'members see items of shared entries but not of private ones');
SELECT pg_temp.assert_fails($$INSERT INTO public.transaction_items (transaction_id, household_id, amount_minor, occurred_on) VALUES (pg_temp.id('tab'), pg_temp.id('h1'), 100, '2026-12-05')$$, 'a member cannot add to someone else''s tab');
DELETE FROM public.transaction_items;
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_items) = 0, 'other households see no items');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_items) = 3, 'and cannot remove them');
DELETE FROM public.transaction_items WHERE amount_minor = 850;
SELECT pg_temp.assert_fails($$DELETE FROM public.transaction_items WHERE transaction_id = pg_temp.id('tab')$$, 'the last item cannot be removed (delete the entry instead)');
SELECT pg_temp.logout();

-- Hard-deleting the entry removes its items.
DELETE FROM public.transactions WHERE id = pg_temp.id('tab');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_items WHERE transaction_id = pg_temp.id('tab')) = 0, 'deleting the entry deletes its items');

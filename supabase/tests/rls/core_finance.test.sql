-- RLS tests for accounts, categories, transactions, tags, attachments, edit
-- history and the attachments Storage bucket.
-- Users: ana (owner of H1, pt-BR), bruno (member of H1), carla (viewer of H1),
--        dave (owner of H2, unrelated household).

-- Dates in these tests are the São Paulo household's local day (the app uses it too); a UTC
-- current_date runs a day ahead late in the evening and flips entries to "scheduled".
SET LOCAL TIME ZONE 'America/Sao_Paulo';

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'bruno@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'carla@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'dave@example.com');
UPDATE public.profiles SET locale = 'pt-BR' WHERE id = '00000000-0000-0000-0000-0000000000a1';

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

-- Defaults ------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.categories WHERE household_id = pg_temp.id('h1')) = 27, 'new household gets 27 default categories');
SELECT pg_temp.assert(EXISTS (SELECT 1 FROM public.categories WHERE household_id = pg_temp.id('h1') AND name = 'Mercado'), 'defaults use the creator''s language (pt-BR)');
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.categories c JOIN public.categories p ON p.id = c.parent_id WHERE c.household_id = pg_temp.id('h1')) = 8,
  'default subcategories point at their parents'
);
INSERT INTO ids SELECT 'acc_main', id FROM public.accounts WHERE household_id = pg_temp.id('h1');
SELECT pg_temp.assert(pg_temp.id('acc_main') IS NOT NULL, 'new household gets a shared main account');
INSERT INTO ids SELECT 'cat_groceries', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND name = 'Mercado';
INSERT INTO ids SELECT 'cat_salary', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND name = 'Salário';
INSERT INTO ids VALUES ('acc_savings', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('acc_savings'), pg_temp.id('h1'), 'Poupança', 'savings');
SELECT pg_temp.assert((SELECT created_by FROM public.accounts WHERE id = pg_temp.id('acc_savings')) = '00000000-0000-0000-0000-0000000000a1', 'account author is the caller');

INSERT INTO ids VALUES ('tx_ana', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, category_id, occurred_on, description)
VALUES (pg_temp.id('tx_ana'), pg_temp.id('h1'), 'expense', 12345, pg_temp.id('acc_main'), pg_temp.id('cat_groceries'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'Feira');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids SELECT 'acc_dave', id FROM public.accounts WHERE household_id = pg_temp.id('h2');
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.categories WHERE household_id = pg_temp.id('h2') AND name = 'Groceries') = 1,
  'defaults use English for an English-speaking creator'
);
SELECT pg_temp.logout();

-- Isolation ----------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.accounts WHERE household_id = pg_temp.id('h1')) = 0, 'outsider sees no accounts of another household');
SELECT pg_temp.assert((SELECT count(*) FROM public.categories WHERE household_id = pg_temp.id('h1')) = 0, 'outsider sees no categories of another household');
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE household_id = pg_temp.id('h1')) = 0, 'outsider sees no transactions of another household');
SELECT pg_temp.assert((SELECT count(*) FROM public.transaction_events WHERE household_id = pg_temp.id('h1')) = 0, 'outsider sees no history of another household');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h1'), 'expense', 100, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'outsider cannot add transactions to another household'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h2'), 'expense', 100, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'a transaction cannot use an account of another household'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, category_id, occurred_on) VALUES (pg_temp.id('h2'), 'expense', 100, pg_temp.id('acc_dave'), pg_temp.id('cat_groceries'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'a transaction cannot use a category of another household'
);
UPDATE public.transactions SET amount_minor = 1 WHERE id = pg_temp.id('tx_ana');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tx_ana')) = 12345, 'outsider update changes nothing');

-- Member -------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('tx_bruno', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, category_id, occurred_on, description)
VALUES (pg_temp.id('tx_bruno'), pg_temp.id('h1'), 'expense', 5000, pg_temp.id('acc_main'), pg_temp.id('cat_groceries'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'Padaria');
SELECT pg_temp.assert((SELECT created_by FROM public.transactions WHERE id = pg_temp.id('tx_bruno')) = '00000000-0000-0000-0000-0000000000b2', 'member can add a transaction; author is the caller');
INSERT INTO ids VALUES ('tx_spoof', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, created_by, created_at, deleted_at)
VALUES (pg_temp.id('tx_spoof'), pg_temp.id('h1'), 'expense', 1, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date,
        '00000000-0000-0000-0000-0000000000a1', '2000-01-01', now());
SELECT pg_temp.assert(
  (SELECT created_by = '00000000-0000-0000-0000-0000000000b2' AND created_at > '2001-01-01' AND deleted_at IS NULL
   FROM public.transactions WHERE id = pg_temp.id('tx_spoof')),
  'author, timestamps and delete marker are forced on insert'
);
UPDATE public.transactions SET amount_minor = 1 WHERE id = pg_temp.id('tx_ana');
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tx_ana')) = 12345, 'member cannot edit someone else''s transaction');
UPDATE public.transactions SET amount_minor = 5500, description = 'Padaria e café' WHERE id = pg_temp.id('tx_bruno');
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tx_bruno')) = 5500, 'member can edit their own transaction');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, category_id, occurred_on) VALUES (pg_temp.id('h1'), 'expense', 100, pg_temp.id('acc_main'), pg_temp.id('cat_salary'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'an expense cannot use an income category'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h1'), 'transfer', 100, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'a transfer needs a destination account'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h1'), 'expense', 0, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'amounts must be positive'
);
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, to_account_id, occurred_on)
VALUES (pg_temp.id('h1'), 'transfer', 2000, pg_temp.id('acc_main'), pg_temp.id('acc_savings'), (now() AT TIME ZONE 'America/Sao_Paulo')::date);
SELECT pg_temp.assert(true, 'member can record a transfer between shared accounts');

-- Soft delete + restore with history
UPDATE public.transactions SET deleted_at = now() WHERE id = pg_temp.id('tx_bruno');
SELECT pg_temp.assert(
  (SELECT deleted_by FROM public.transactions WHERE id = pg_temp.id('tx_bruno')) = '00000000-0000-0000-0000-0000000000b2',
  'soft delete records who deleted'
);
UPDATE public.transactions SET deleted_at = NULL WHERE id = pg_temp.id('tx_bruno');
SELECT pg_temp.assert(
  (SELECT array_agg(action ORDER BY created_at, action) FROM public.transaction_events WHERE transaction_id = pg_temp.id('tx_bruno'))
    @> ARRAY['created', 'updated', 'deleted', 'restored'],
  'history records created, updated, deleted and restored'
);
SELECT pg_temp.assert(
  (SELECT changes -> 'amount_minor' FROM public.transaction_events WHERE transaction_id = pg_temp.id('tx_bruno') AND action = 'updated') = '[5000, 5500]'::jsonb,
  'history keeps before/after values'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transaction_events (household_id, transaction_id, action) VALUES (pg_temp.id('h1'), pg_temp.id('tx_bruno'), 'created')$$,
  'history cannot be written directly'
);
SELECT pg_temp.assert_fails($$DELETE FROM public.transactions WHERE id = pg_temp.id('tx_bruno')$$, 'transactions cannot be hard-deleted');

-- Accounts: shared vs personal
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.accounts (household_id, name, type) VALUES (pg_temp.id('h1'), 'Nope', 'cash')$$,
  'member cannot create shared accounts'
);
INSERT INTO ids VALUES ('acc_bruno', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type, ownership, owner_user_id)
VALUES (pg_temp.id('acc_bruno'), pg_temp.id('h1'), 'Carteira do Bruno', 'cash', 'personal', '00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert(true, 'member can create a personal account');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.accounts (household_id, name, type, ownership, owner_user_id) VALUES (pg_temp.id('h1'), 'Ana''s', 'cash', 'personal', '00000000-0000-0000-0000-0000000000a1')$$,
  'member cannot create a personal account for someone else'
);
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, category_id, occurred_on)
VALUES (pg_temp.id('h1'), 'expense', 700, pg_temp.id('acc_bruno'), pg_temp.id('cat_groceries'), (now() AT TIME ZONE 'America/Sao_Paulo')::date);
SELECT pg_temp.assert(true, 'member can use their own personal account');
UPDATE public.accounts SET name = 'Renamed' WHERE id = pg_temp.id('acc_main');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT name FROM public.accounts WHERE id = pg_temp.id('acc_main')) = 'Conta principal', 'member cannot rename shared accounts');

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.accounts WHERE id = pg_temp.id('acc_bruno')) = 1, 'personal accounts are visible to the household');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h1'), 'income', 100, pg_temp.id('acc_bruno'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'others cannot post to a member''s personal account'
);
UPDATE public.accounts SET name = 'Hacked' WHERE id = pg_temp.id('acc_bruno');
SELECT pg_temp.assert((SELECT name FROM public.accounts WHERE id = pg_temp.id('acc_bruno')) = 'Carteira do Bruno', 'owner cannot rename a member''s personal account');
UPDATE public.transactions SET amount_minor = 6000 WHERE id = pg_temp.id('tx_bruno');
SELECT pg_temp.assert((SELECT amount_minor FROM public.transactions WHERE id = pg_temp.id('tx_bruno')) = 6000, 'owner can edit any transaction');
SELECT pg_temp.assert(
  EXISTS (SELECT 1 FROM public.transaction_events WHERE transaction_id = pg_temp.id('tx_bruno') AND action = 'updated'
          AND actor_id = '00000000-0000-0000-0000-0000000000a1' AND changes -> 'amount_minor' = '[5500, 6000]'::jsonb),
  'history records the editor'
);
SELECT pg_temp.assert_fails($$UPDATE public.accounts SET type = 'cash' WHERE id = pg_temp.id('acc_savings')$$, 'account type is immutable');

-- Archived accounts and categories reject new entries
UPDATE public.accounts SET archived_at = now() WHERE id = pg_temp.id('acc_savings');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h1'), 'income', 100, pg_temp.id('acc_savings'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'archived accounts reject new transactions'
);
UPDATE public.categories SET archived_at = now() WHERE id = pg_temp.id('cat_salary');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, category_id, occurred_on) VALUES (pg_temp.id('h1'), 'income', 100, pg_temp.id('acc_main'), pg_temp.id('cat_salary'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'archived categories reject new transactions'
);

-- Credit cards
INSERT INTO ids VALUES ('acc_card', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('acc_card'), pg_temp.id('h1'), 'Cartão', 'credit_card');
INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day, limit_minor)
VALUES (pg_temp.id('acc_card'), pg_temp.id('h1'), 3, 10, 500000);
SELECT pg_temp.assert(true, 'owner can add credit card details');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day) VALUES (pg_temp.id('acc_main'), pg_temp.id('h1'), 3, 10)$$,
  'card details only for credit card accounts'
);
INSERT INTO ids VALUES ('acc_card2', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('acc_card2'), pg_temp.id('h1'), 'Cartão 2', 'credit_card');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day) VALUES (pg_temp.id('acc_card2'), pg_temp.id('h2'), 3, 10)$$,
  'card details cannot point across households'
);

-- Categories
INSERT INTO ids VALUES ('cat_market_sub', gen_random_uuid());
INSERT INTO public.categories (id, household_id, parent_id, kind, name, icon, color)
VALUES (pg_temp.id('cat_market_sub'), pg_temp.id('h1'), pg_temp.id('cat_groceries'), 'expense', 'Feira', 'carrot', 'green');
SELECT pg_temp.assert(true, 'owner can add a subcategory');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.categories (household_id, parent_id, kind, name) VALUES (pg_temp.id('h1'), pg_temp.id('cat_market_sub'), 'expense', 'Too deep')$$,
  'categories are at most two levels deep'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.categories (household_id, parent_id, kind, name) VALUES (pg_temp.id('h1'), pg_temp.id('cat_groceries'), 'income', 'Wrong kind')$$,
  'subcategories share the parent''s kind'
);
SELECT pg_temp.logout();

-- Viewer ---------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.transactions WHERE household_id = pg_temp.id('h1')) >= 3, 'viewer can read transactions');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on) VALUES (pg_temp.id('h1'), 'expense', 100, pg_temp.id('acc_main'), (now() AT TIME ZONE 'America/Sao_Paulo')::date)$$,
  'viewer cannot add transactions'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.categories (household_id, kind, name) VALUES (pg_temp.id('h1'), 'expense', 'X')$$,
  'viewer cannot add categories'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.accounts (household_id, name, type, ownership, owner_user_id) VALUES (pg_temp.id('h1'), 'Mine', 'cash', 'personal', '00000000-0000-0000-0000-0000000000c3')$$,
  'viewer cannot create personal accounts'
);
SELECT pg_temp.assert_fails($$INSERT INTO public.tags (household_id, name) VALUES (pg_temp.id('h1'), 'viewer-tag')$$, 'viewer cannot create tags');
UPDATE public.transactions SET deleted_at = now() WHERE id = pg_temp.id('tx_ana');
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT deleted_at FROM public.transactions WHERE id = pg_temp.id('tx_ana')) IS NULL, 'viewer cannot delete transactions');

-- Tags -----------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('tag_trip', gen_random_uuid());
INSERT INTO public.tags (id, household_id, name) VALUES (pg_temp.id('tag_trip'), pg_temp.id('h1'), 'Viagem');
SELECT pg_temp.assert_fails($$INSERT INTO public.tags (household_id, name) VALUES (pg_temp.id('h1'), 'viagem')$$, 'tag names are unique per household, ignoring case');
INSERT INTO public.transaction_tags (transaction_id, tag_id, household_id) VALUES (pg_temp.id('tx_bruno'), pg_temp.id('tag_trip'), pg_temp.id('h1'));
SELECT pg_temp.assert(true, 'member can tag their own transaction');
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.transaction_tags (transaction_id, tag_id, household_id) VALUES (pg_temp.id('tx_ana'), pg_temp.id('tag_trip'), pg_temp.id('h1'))$$,
  'member cannot tag someone else''s transaction'
);

-- Attachments + Storage ---------------------------------------------------------
INSERT INTO storage.objects (bucket_id, name) VALUES ('attachments', pg_temp.id('h1') || '/' || pg_temp.id('tx_bruno') || '/receipt.jpg');
SELECT pg_temp.assert(true, 'member can upload a receipt for their own transaction');
SELECT pg_temp.assert_fails(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('attachments', pg_temp.id('h1') || '/' || pg_temp.id('tx_ana') || '/x.jpg')$$,
  'member cannot upload to someone else''s transaction'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO storage.objects (bucket_id, name) VALUES ('attachments', pg_temp.id('h2') || '/' || pg_temp.id('tx_bruno') || '/x.jpg')$$,
  'object path must match the transaction''s household'
);
INSERT INTO public.attachments (household_id, transaction_id, storage_path, file_name, mime_type, size_bytes)
VALUES (pg_temp.id('h1'), pg_temp.id('tx_bruno'), pg_temp.id('h1') || '/' || pg_temp.id('tx_bruno') || '/receipt.jpg', 'receipt.jpg', 'image/jpeg', 1234);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.attachments (household_id, transaction_id, storage_path, file_name, mime_type, size_bytes) VALUES (pg_temp.id('h1'), pg_temp.id('tx_bruno'), 'elsewhere/x.jpg', 'x.jpg', 'image/jpeg', 1)$$,
  'attachment path must live under its transaction'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'attachments') = 1, 'viewer can read household receipts');
DELETE FROM storage.objects WHERE bucket_id = 'attachments';
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'attachments') = 1, 'viewer cannot delete receipts');

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM storage.objects WHERE bucket_id = 'attachments') = 0, 'outsider cannot read another household''s receipts');
SELECT pg_temp.assert((SELECT count(*) FROM public.attachments) = 0, 'outsider cannot list another household''s attachments');
SELECT pg_temp.logout();

-- Household deletion removes everything ---------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.delete_household(pg_temp.id('h1'));
SELECT pg_temp.logout();
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.transactions WHERE household_id = pg_temp.id('h1'))
    AND NOT EXISTS (SELECT 1 FROM public.accounts WHERE household_id = pg_temp.id('h1'))
    AND NOT EXISTS (SELECT 1 FROM public.categories WHERE household_id = pg_temp.id('h1')),
  'deleting a household removes its finance data'
);

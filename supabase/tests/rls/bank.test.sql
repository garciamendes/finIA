-- RLS tests for bank sync (Open Finance, ADR-056).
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
INSERT INTO ids VALUES ('shared', gen_random_uuid()), ('ana_personal', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('shared'), pg_temp.id('h1'), 'Conta', 'checking');
INSERT INTO public.accounts (id, household_id, name, type, ownership, owner_user_id)
VALUES (pg_temp.id('ana_personal'), pg_temp.id('h1'), 'Ana', 'checking', 'personal', '00000000-0000-0000-0000-0000000000a1');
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

-- Ana keeps her own credentials ---------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('ana_conn', gen_random_uuid());
INSERT INTO public.bank_connections (id, household_id, user_id, client_id, client_secret_enc, item_ids)
VALUES (pg_temp.id('ana_conn'), pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000b2', 'cid', 'v1.x.y.z', ARRAY['item-0001']);
SELECT pg_temp.assert((SELECT user_id FROM public.bank_connections WHERE id = pg_temp.id('ana_conn')) = '00000000-0000-0000-0000-0000000000a1', 'a connection always belongs to the caller');
SELECT pg_temp.assert_fails($$INSERT INTO public.bank_connections (household_id, client_id, client_secret_enc) VALUES (pg_temp.id('h1'), 'again', 'v1')$$, 'one connection per member and household');
SELECT pg_temp.assert_fails($$INSERT INTO public.bank_connections (household_id, client_id, client_secret_enc) VALUES (pg_temp.id('h2'), 'cid', 'v1')$$, 'not in someone else''s household');
INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label)
VALUES (pg_temp.id('h1'), pg_temp.id('ana_conn'), 'acc-1', pg_temp.id('ana_personal'), 'Nubank');
INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label)
VALUES (pg_temp.id('h1'), pg_temp.id('ana_conn'), 'acc-2', pg_temp.id('shared'), 'Itaú');
SELECT pg_temp.assert((SELECT count(*) FROM public.bank_account_links) = 2, 'owner links bank accounts to shared and own accounts');
UPDATE public.bank_connections SET auto_import = true WHERE id = pg_temp.id('ana_conn');
SELECT pg_temp.assert_fails($$UPDATE public.bank_connections SET user_id = '00000000-0000-0000-0000-0000000000b2' WHERE id = pg_temp.id('ana_conn')$$, 'the owner of a connection never changes');
SELECT pg_temp.logout();

-- Bruno sees none of it and cannot feed Ana's personal account -------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.bank_connections) = 0, 'members cannot see other members'' credentials');
SELECT pg_temp.assert((SELECT count(*) FROM public.bank_account_links) = 0, 'members cannot see other members'' links');
UPDATE public.bank_connections SET client_id = 'hacked';
DELETE FROM public.bank_account_links;
DELETE FROM public.bank_connections;
INSERT INTO ids VALUES ('bruno_conn', gen_random_uuid());
INSERT INTO public.bank_connections (id, household_id, client_id, client_secret_enc)
VALUES (pg_temp.id('bruno_conn'), pg_temp.id('h1'), 'bruno', 'v1.a.b.c');
SELECT pg_temp.assert_fails($$INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label) VALUES (pg_temp.id('h1'), pg_temp.id('bruno_conn'), 'b-1', pg_temp.id('ana_personal'), 'x')$$, 'cannot feed another member''s personal account');
SELECT pg_temp.assert_fails($$INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label) VALUES (pg_temp.id('h1'), pg_temp.id('ana_conn'), 'b-2', pg_temp.id('shared'), 'x')$$, 'cannot add links to another member''s connection');
INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label)
VALUES (pg_temp.id('h1'), pg_temp.id('bruno_conn'), 'b-3', pg_temp.id('shared'), 'Inter');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT client_id FROM public.bank_connections) = 'cid', 'others cannot change a member''s credentials');
SELECT pg_temp.assert((SELECT count(*) FROM public.bank_account_links) = 2, 'others cannot delete a member''s links');
SELECT pg_temp.logout();

-- Viewers cannot add entries, so they cannot link accounts ------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
INSERT INTO ids VALUES ('carla_conn', gen_random_uuid());
INSERT INTO public.bank_connections (id, household_id, client_id, client_secret_enc)
VALUES (pg_temp.id('carla_conn'), pg_temp.id('h1'), 'carla', 'v1.a.b.c');
SELECT pg_temp.assert_fails($$INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label) VALUES (pg_temp.id('h1'), pg_temp.id('carla_conn'), 'c-1', pg_temp.id('shared'), 'x')$$, 'viewers cannot link bank accounts');
SELECT pg_temp.logout();

-- The balance follows the bank (ADR-063) -----------------------------------
-- Bruno (member, cannot edit shared accounts) feeds the shared account; the
-- RPC moves its initial balance so today's balance is what the bank says.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('h1'), 'expense', 3000, pg_temp.id('shared'), (now() AT TIME ZONE 'America/Sao_Paulo')::date);
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('h1'), 'expense', 999, pg_temp.id('shared'), (now() AT TIME ZONE 'America/Sao_Paulo')::date + 5);
INSERT INTO ids VALUES ('card', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type) VALUES (pg_temp.id('card'), pg_temp.id('h1'), 'Cartão', 'credit_card');
INSERT INTO public.credit_card_details (account_id, household_id, closing_day, due_day, limit_minor)
VALUES (pg_temp.id('card'), pg_temp.id('h1'), 1, 10, 100000);
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on)
VALUES (pg_temp.id('h1'), 'expense', 2000, pg_temp.id('card'), (now() AT TIME ZONE 'America/Sao_Paulo')::date + 40);
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids SELECT 'bruno_link', id FROM public.bank_account_links WHERE provider_account_id = 'b-3';
SELECT pg_temp.assert(public.apply_bank_balance(pg_temp.id('bruno_link'), 150000, NULL) = 153000, 'the first sync moves the initial balance by the difference');
SELECT pg_temp.assert((SELECT b.balance_minor FROM public.account_balances(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date) b WHERE b.account_id = pg_temp.id('shared')) = 150000, 'today''s balance is the bank balance');
SELECT pg_temp.assert(public.apply_bank_balance(pg_temp.id('bruno_link'), 150000, NULL) = 0, 'a second sync with the same balance changes nothing');
SELECT pg_temp.assert((SELECT bank_balance_minor FROM public.bank_account_links WHERE id = pg_temp.id('bruno_link')) = 150000, 'the link keeps the last bank balance');
INSERT INTO public.bank_account_links (household_id, connection_id, provider_account_id, account_id, label)
VALUES (pg_temp.id('h1'), pg_temp.id('bruno_conn'), 'b-card', pg_temp.id('card'), 'Cartão');
INSERT INTO ids SELECT 'bruno_card_link', id FROM public.bank_account_links WHERE provider_account_id = 'b-card';
SELECT public.apply_bank_balance(pg_temp.id('bruno_card_link'), -45000, 500000);
SELECT pg_temp.assert((SELECT b.committed_minor FROM public.account_balances(pg_temp.id('h1'), (now() AT TIME ZONE 'America/Sao_Paulo')::date) b WHERE b.account_id = pg_temp.id('card')) = -45000, 'a card''s committed balance is minus the used limit');
SELECT pg_temp.assert((SELECT limit_minor FROM public.credit_card_details WHERE account_id = pg_temp.id('card')) = 500000, 'the card limit follows the bank');
SELECT pg_temp.assert_fails($$UPDATE public.bank_account_links SET bank_balance_minor = 1 WHERE id = pg_temp.id('bruno_link')$$, 'the bank balance cannot be written directly');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert_fails($$SELECT public.apply_bank_balance(pg_temp.id('bruno_link'), 1, NULL)$$, 'only the link''s owner can apply a bank balance');
SELECT pg_temp.logout();

-- Bank imports are a valid import source -------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.import_batches (household_id, account_id, source, file_name)
VALUES (pg_temp.id('h1'), pg_temp.id('shared'), 'bank', 'Open Finance · Itaú');
SELECT pg_temp.assert((SELECT count(*) FROM public.import_batches WHERE source = 'bank') = 1, 'bank is an import source');
DELETE FROM public.bank_connections WHERE id = pg_temp.id('ana_conn');
SELECT pg_temp.assert((SELECT count(*) FROM public.bank_account_links) = 0, 'disconnecting removes the links');
SELECT pg_temp.logout();

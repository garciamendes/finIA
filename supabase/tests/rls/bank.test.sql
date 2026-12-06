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

-- Bank imports are a valid import source -------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.import_batches (household_id, account_id, source, file_name)
VALUES (pg_temp.id('h1'), pg_temp.id('shared'), 'bank', 'Open Finance · Itaú');
SELECT pg_temp.assert((SELECT count(*) FROM public.import_batches WHERE source = 'bank') = 1, 'bank is an import source');
DELETE FROM public.bank_connections WHERE id = pg_temp.id('ana_conn');
SELECT pg_temp.assert((SELECT count(*) FROM public.bank_account_links) = 0, 'disconnecting removes the links');
SELECT pg_temp.logout();

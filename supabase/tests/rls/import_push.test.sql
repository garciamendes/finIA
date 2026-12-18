-- RLS tests for Phase 6: import batches, merchant map, push subscriptions,
-- notification preferences and the export audit.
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
INSERT INTO ids SELECT 'cat_exp', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND kind = 'expense' AND parent_id IS NULL ORDER BY sort_order LIMIT 1;
INSERT INTO ids SELECT 'cat_inc', id FROM public.categories WHERE household_id = pg_temp.id('h1') AND kind = 'income' AND parent_id IS NULL ORDER BY sort_order LIMIT 1;

-- Import batches ---------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('batch', gen_random_uuid()), ('bruno_personal', gen_random_uuid());
INSERT INTO public.import_batches (id, household_id, account_id, source, file_name, imported_count, created_by, undone_at)
VALUES (pg_temp.id('batch'), pg_temp.id('h1'), pg_temp.id('acc_main'), 'csv', 'nov.csv', 1, '00000000-0000-0000-0000-0000000000a1', now());
SELECT pg_temp.assert((SELECT created_by = '00000000-0000-0000-0000-0000000000b2' AND undone_at IS NULL FROM public.import_batches WHERE id = pg_temp.id('batch')), 'the server owns created_by and undone_at');
INSERT INTO public.transactions (household_id, type, amount_minor, account_id, occurred_on, import_batch_id, external_id)
VALUES (pg_temp.id('h1'), 'expense', 1000, pg_temp.id('acc_main'), '2026-11-01', pg_temp.id('batch'), 'csv:abc');
SELECT pg_temp.assert((SELECT external_id FROM public.transactions WHERE import_batch_id = pg_temp.id('batch')) = 'csv:abc', 'imported entries keep their bank id');
SELECT pg_temp.assert_fails($$UPDATE public.transactions SET external_id = 'x' WHERE import_batch_id = pg_temp.id('batch')$$, 'the bank id cannot be edited');
SELECT pg_temp.assert_fails($$UPDATE public.import_batches SET file_name = 'x' WHERE id = pg_temp.id('batch')$$, 'only undo can change a batch');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.import_batches WHERE household_id = pg_temp.id('h1')) = 1, 'viewers see imports');
SELECT pg_temp.assert_fails($$INSERT INTO public.import_batches (household_id, account_id, source, file_name) VALUES (pg_temp.id('h1'), pg_temp.id('acc_main'), 'csv', 'x.csv')$$, 'viewers cannot import');
UPDATE public.import_batches SET undone_at = now() WHERE id = pg_temp.id('batch');
SELECT pg_temp.assert((SELECT undone_at IS NULL FROM public.import_batches WHERE id = pg_temp.id('batch')), 'viewers cannot undo imports');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.import_batches WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see imports');
SELECT pg_temp.assert_fails($$INSERT INTO public.import_batches (household_id, account_id, source, file_name) VALUES (pg_temp.id('h1'), pg_temp.id('acc_main'), 'csv', 'x.csv')$$, 'other households cannot import');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.import_batches SET undone_at = now() WHERE id = pg_temp.id('batch');
SELECT pg_temp.assert((SELECT undone_at IS NOT NULL FROM public.import_batches WHERE id = pg_temp.id('batch')), 'the importer can undo');
SELECT pg_temp.assert_fails($$UPDATE public.import_batches SET undone_at = now() WHERE id = pg_temp.id('batch')$$, 'an import is undone only once');
-- A personal account of someone else cannot receive an import.
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('ana_personal', gen_random_uuid());
INSERT INTO public.accounts (id, household_id, name, type, ownership, owner_user_id) VALUES (pg_temp.id('ana_personal'), pg_temp.id('h1'), 'Ana', 'checking', 'personal', '00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert_fails($$INSERT INTO public.import_batches (household_id, account_id, source, file_name) VALUES (pg_temp.id('h1'), pg_temp.id('ana_personal'), 'ofx', 'x.ofx')$$, 'cannot import into another member''s personal account');
SELECT pg_temp.logout();

-- Merchant map -------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO public.merchant_category_map (household_id, merchant, kind, category_id) VALUES (pg_temp.id('h1'), 'ifood', 'expense', pg_temp.id('cat_exp'));
SELECT pg_temp.assert((SELECT count(*) FROM public.merchant_category_map WHERE household_id = pg_temp.id('h1')) = 1, 'members teach the merchant map');
SELECT pg_temp.assert_fails($$INSERT INTO public.merchant_category_map (household_id, merchant, kind, category_id) VALUES (pg_temp.id('h1'), 'salary', 'expense', pg_temp.id('cat_inc'))$$, 'the category kind must match');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert_fails($$INSERT INTO public.merchant_category_map (household_id, merchant, kind, category_id) VALUES (pg_temp.id('h1'), 'uber', 'expense', pg_temp.id('cat_exp'))$$, 'viewers cannot teach the map');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.merchant_category_map WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see the map');
SELECT pg_temp.logout();

-- Push subscriptions and preferences ---------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.save_push_subscription('https://fcm.googleapis.com/fcm/send/abc', 'key', 'auth', 'Safari');
SELECT pg_temp.assert((SELECT count(*) FROM public.push_subscriptions) = 1, 'users see their own device');
SELECT pg_temp.assert_fails($$INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ('00000000-0000-0000-0000-0000000000b2', 'https://push.example.com/x', 'k', 'a')$$, 'devices are saved only through the RPC');
SELECT pg_temp.assert_fails($$SELECT public.save_push_subscription('http://insecure.example.com', 'k', 'a')$$, 'endpoints must be https');
INSERT INTO public.notification_preferences (user_id, bills) VALUES ('00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.assert((SELECT user_id FROM public.notification_preferences) = '00000000-0000-0000-0000-0000000000a1', 'preferences are always the caller''s');
SELECT pg_temp.assert_fails($$SELECT * FROM public.notification_log$$, 'the notification log is server-only');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.push_subscriptions) = 0, 'other users'' devices are hidden');
SELECT pg_temp.assert((SELECT count(*) FROM public.notification_preferences) = 0, 'other users'' preferences are hidden');
DELETE FROM public.push_subscriptions;
-- Same browser, new user: the endpoint moves to whoever subscribed last.
SELECT public.save_push_subscription('https://fcm.googleapis.com/fcm/send/abc', 'key2', 'auth2');
SELECT pg_temp.assert((SELECT count(*) FROM public.push_subscriptions) = 1, 'the endpoint moves to the new user');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.push_subscriptions) = 0, 'and leaves the previous user');
SELECT pg_temp.logout();

-- Export audit -------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT public.log_export(pg_temp.id('h1'), 'transactions_csv');
SELECT pg_temp.assert_fails($$SELECT public.log_export(pg_temp.id('h1'), 'backup')$$, 'only owners take a full backup');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert_fails($$SELECT public.log_export(pg_temp.id('h1'), 'transactions_csv')$$, 'non-members cannot export');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT public.log_export(pg_temp.id('h1'), 'backup');
SELECT pg_temp.assert((SELECT count(*) FROM public.audit_log WHERE household_id = pg_temp.id('h1') AND action = 'data.exported') = 2, 'exports are audited');
SELECT pg_temp.logout();

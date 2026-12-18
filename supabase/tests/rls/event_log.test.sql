-- Audit trail (ADR-066) and app lock sessions (ADR-065).
-- Users: ana (owner of H1), bruno (member of H1), carla (viewer of H1), dave (owner of H2).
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

INSERT INTO ids SELECT 'acc', id FROM public.accounts WHERE household_id = pg_temp.id('h1');

-- Bruno adds a shared entry and a private one.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
INSERT INTO ids VALUES ('tx_shared', gen_random_uuid()), ('tx_private', gen_random_uuid());
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, description)
VALUES (pg_temp.id('tx_shared'), pg_temp.id('h1'), 'expense', 4321, pg_temp.id('acc'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'Padaria Secreta');
INSERT INTO public.transactions (id, household_id, type, amount_minor, account_id, occurred_on, description, is_private)
VALUES (pg_temp.id('tx_private'), pg_temp.id('h1'), 'expense', 999, pg_temp.id('acc'), (now() AT TIME ZONE 'America/Sao_Paulo')::date, 'Presente', true);
SELECT pg_temp.logout();

-- What was written (as the table owner).
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.event_log WHERE action = 'transactions.created' AND target_id = pg_temp.id('tx_shared')::text
     AND actor_id = '00000000-0000-0000-0000-0000000000b2' AND household_id = pg_temp.id('h1') AND category = 'data') = 1,
  'a new entry is logged with its author and household'
);
SELECT pg_temp.assert(
  (SELECT sensitive AND sensitive_fields @> ARRAY['amount_minor', 'description']
   FROM public.event_log WHERE action = 'transactions.created' AND target_id = pg_temp.id('tx_shared')::text),
  'the event is flagged as holding sensitive fields'
);
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.event_log WHERE details::text LIKE '%Padaria%' OR details::text LIKE '%4321%'),
  'sensitive values are never stored'
);
SELECT pg_temp.assert(
  (SELECT details #>> '{row,description}' FROM public.event_log WHERE action = 'transactions.created' AND target_id = pg_temp.id('tx_shared')::text) = '[sensitive]',
  'a sensitive field is replaced by a marker'
);
SELECT pg_temp.assert(
  (SELECT details #>> '{row,type}' FROM public.event_log WHERE action = 'transactions.created' AND target_id = pg_temp.id('tx_shared')::text) = 'expense',
  'plain fields keep their value'
);
SELECT pg_temp.assert(
  (SELECT household_id FROM public.event_log WHERE target_id = pg_temp.id('tx_private')::text) IS NULL,
  'a private entry is not shown to the household'
);
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.event_log WHERE action = 'invites.created' AND details::text LIKE '%' || repeat('a', 64) || '%'),
  'invite token hashes are masked'
);

-- Updates log only what changed; bookkeeping columns alone are not an event.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
UPDATE public.transactions SET amount_minor = 5000 WHERE id = pg_temp.id('tx_shared');
UPDATE public.transactions SET amount_minor = 5000 WHERE id = pg_temp.id('tx_shared');
SELECT pg_temp.logout();
SELECT pg_temp.assert(
  (SELECT count(*) FROM public.event_log WHERE action = 'transactions.updated' AND target_id = pg_temp.id('tx_shared')::text) = 1,
  'one event per real change'
);
SELECT pg_temp.assert(
  (SELECT details -> 'to' ->> 'amount_minor' FROM public.event_log WHERE action = 'transactions.updated' AND target_id = pg_temp.id('tx_shared')::text) = '[sensitive]'
  AND (SELECT sensitive_fields FROM public.event_log WHERE action = 'transactions.updated' AND target_id = pg_temp.id('tx_shared')::text) = ARRAY['amount_minor'],
  'an update lists the changed sensitive field without its values'
);

-- Who reads what.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert(
  EXISTS (SELECT 1 FROM public.event_log WHERE target_id = pg_temp.id('tx_shared')::text),
  'the owner sees the household''s events'
);
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.event_log WHERE target_id = pg_temp.id('tx_private')::text),
  'the owner does not see a member''s private entry'
);
SELECT pg_temp.assert_fails($$INSERT INTO public.event_log (category, action) VALUES ('data', 'fake')$$, 'nobody writes events through the API');
SELECT pg_temp.assert_fails($$UPDATE public.event_log SET action = 'x'$$, 'nobody edits events');
SELECT pg_temp.assert_fails($$DELETE FROM public.event_log$$, 'nobody deletes events');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert(
  EXISTS (SELECT 1 FROM public.event_log WHERE target_id = pg_temp.id('tx_private')::text),
  'a member sees their own events'
);
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.event_log WHERE actor_id IS DISTINCT FROM '00000000-0000-0000-0000-0000000000b2'),
  'a member sees only their own events'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.event_log WHERE actor_id IS DISTINCT FROM '00000000-0000-0000-0000-0000000000c3'),
  'a viewer sees only their own events'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert(
  NOT EXISTS (SELECT 1 FROM public.event_log WHERE household_id = pg_temp.id('h1')),
  'another household sees nothing'
);
SELECT pg_temp.logout();

SELECT pg_temp.login_anon();
SELECT pg_temp.assert_fails($$SELECT count(*) FROM public.event_log$$, 'anonymous users cannot read events');
SELECT pg_temp.logout();

-- App lock sessions are server-only.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert_fails($$SELECT count(*) FROM public.app_lock_sessions$$, 'app lock sessions are not readable');
SELECT pg_temp.assert_fails(
  $$DELETE FROM public.app_lock_sessions WHERE user_id = '00000000-0000-0000-0000-0000000000a1'$$,
  'a session cannot drop its own lock record'
);
SELECT pg_temp.logout();

-- Deleting a household still works and is logged.
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT public.delete_household(pg_temp.id('h2'));
SELECT pg_temp.logout();
SELECT pg_temp.assert(
  EXISTS (SELECT 1 FROM public.event_log WHERE action = 'households.deleted' AND target_id = pg_temp.id('h2')::text),
  'deleting a household is logged'
);

-- Every user table carries the trigger, including future ones.
SELECT pg_temp.assert(
  NOT EXISTS (
    SELECT 1
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND NOT c.relname = ANY (private.event_log_excluded_tables())
      AND NOT EXISTS (SELECT 1 FROM pg_trigger tg WHERE tg.tgrelid = c.oid AND tg.tgname = 'log_row_change')
  ),
  'every user table is logged (add new tables to the trigger or to the excluded list)'
);

-- pg_net is not callable by app roles.
SELECT pg_temp.assert(
  to_regnamespace('net') IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'net' AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  ),
  'anon and authenticated cannot call pg_net'
);

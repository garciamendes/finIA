-- RLS tests for investments tracked by hand (net worth, ADR-045).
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

-- Owner: shared investments --------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('shared', gen_random_uuid());
INSERT INTO public.investments (id, household_id, name, kind, archived_at, created_by)
VALUES (pg_temp.id('shared'), pg_temp.id('h1'), 'Tesouro Selic', 'fixed_income', now(), '00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT archived_at IS NULL AND created_by = '00000000-0000-0000-0000-0000000000a1' FROM public.investments WHERE id = pg_temp.id('shared')), 'server owns created_by and archived_at on insert');
INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor, contributed_minor, created_by)
VALUES (pg_temp.id('h1'), pg_temp.id('shared'), '2026-10-01', 100000, 100000, '00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT created_by FROM public.investment_entries WHERE investment_id = pg_temp.id('shared')) = '00000000-0000-0000-0000-0000000000a1', 'an entry is recorded as the caller''s');
SELECT pg_temp.assert_fails($$INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor) VALUES (pg_temp.id('h1'), pg_temp.id('shared'), '2026-10-02', -1)$$, 'a value cannot be negative');
SELECT pg_temp.assert_fails($$UPDATE public.investments SET ownership = 'personal', owner_user_id = '00000000-0000-0000-0000-0000000000a1' WHERE id = pg_temp.id('shared')$$, 'ownership never changes');
UPDATE public.investments SET name = 'Tesouro', kind = 'other' WHERE id = pg_temp.id('shared');
SELECT pg_temp.assert((SELECT name FROM public.investments WHERE id = pg_temp.id('shared')) = 'Tesouro', 'owners edit shared investments');
SELECT pg_temp.logout();

-- Member: only their own personal investments --------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) FROM public.investments WHERE household_id = pg_temp.id('h1')) = 1, 'members see shared investments');
SELECT pg_temp.assert_fails($$INSERT INTO public.investments (household_id, name, kind) VALUES (pg_temp.id('h1'), 'Shared', 'stocks')$$, 'members cannot create shared investments');
SELECT pg_temp.assert_fails($$INSERT INTO public.investments (household_id, name, kind, ownership, owner_user_id) VALUES (pg_temp.id('h1'), 'Ana''s', 'stocks', 'personal', '00000000-0000-0000-0000-0000000000a1')$$, 'members cannot create investments for someone else');
SELECT pg_temp.assert_fails($$INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor) VALUES (pg_temp.id('h1'), pg_temp.id('shared'), '2026-11-01', 1)$$, 'members cannot update shared investments');
UPDATE public.investments SET name = 'Hacked' WHERE id = pg_temp.id('shared');
DELETE FROM public.investments WHERE id = pg_temp.id('shared');
SELECT pg_temp.assert((SELECT name FROM public.investments WHERE id = pg_temp.id('shared')) = 'Tesouro', 'members cannot edit or delete shared investments');
DELETE FROM public.investment_entries WHERE investment_id = pg_temp.id('shared');
SELECT pg_temp.assert((SELECT count(*) FROM public.investment_entries WHERE investment_id = pg_temp.id('shared')) = 1, 'members cannot delete entries of shared investments');
INSERT INTO ids VALUES ('mine', gen_random_uuid());
INSERT INTO public.investments (id, household_id, name, kind, ownership, owner_user_id)
VALUES (pg_temp.id('mine'), pg_temp.id('h1'), 'Bitcoin', 'crypto', 'personal', '00000000-0000-0000-0000-0000000000b2');
INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor, contributed_minor)
VALUES (pg_temp.id('h1'), pg_temp.id('mine'), '2026-11-01', 5000, 5000);
DELETE FROM public.investment_entries WHERE investment_id = pg_temp.id('mine');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM public.investment_entries WHERE investment_id = pg_temp.id('mine')), 'members manage their own investments');
SELECT pg_temp.logout();

-- Owner cannot touch a member's personal investment, but sees it ------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) FROM public.investments WHERE household_id = pg_temp.id('h1')) = 2, 'owners see members'' personal investments');
UPDATE public.investments SET name = 'Hacked' WHERE id = pg_temp.id('mine');
SELECT pg_temp.assert((SELECT name FROM public.investments WHERE id = pg_temp.id('mine')) = 'Bitcoin', 'owners cannot edit a member''s personal investment');
SELECT pg_temp.assert_fails($$INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor) VALUES (pg_temp.id('h1'), pg_temp.id('mine'), '2026-11-02', 1)$$, 'owners cannot update a member''s personal investment');
UPDATE public.investments SET archived_at = now() WHERE id = pg_temp.id('shared');
SELECT pg_temp.assert_fails($$INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor) VALUES (pg_temp.id('h1'), pg_temp.id('shared'), '2026-11-02', 1)$$, 'archived investments take no entries');
SELECT pg_temp.logout();

-- Viewer and other households ------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT count(*) FROM public.investments WHERE household_id = pg_temp.id('h1')) = 2, 'viewers see investments');
SELECT pg_temp.assert_fails($$INSERT INTO public.investments (household_id, name, kind, ownership, owner_user_id) VALUES (pg_temp.id('h1'), 'Mine', 'stocks', 'personal', '00000000-0000-0000-0000-0000000000c3')$$, 'viewers cannot create investments');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.investments WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see investments');
SELECT pg_temp.assert((SELECT count(*) FROM public.investment_entries WHERE household_id = pg_temp.id('h1')) = 0, 'other households do not see entries');
SELECT pg_temp.assert_fails($$INSERT INTO public.investment_entries (household_id, investment_id, entered_on, value_minor) VALUES (pg_temp.id('h2'), pg_temp.id('mine'), '2026-11-03', 1)$$, 'entries cannot point across households');
SELECT pg_temp.logout();

-- The owner deletes a shared investment with its entries
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
DELETE FROM public.investments WHERE id = pg_temp.id('shared');
SELECT pg_temp.assert(NOT EXISTS (SELECT 1 FROM public.investment_entries WHERE investment_id = pg_temp.id('shared')), 'deleting an investment removes its entries');
SELECT pg_temp.logout();

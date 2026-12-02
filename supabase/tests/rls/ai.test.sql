-- RLS tests for Phase 7: the AI switch on profiles and the ai_usage table.
-- Users: ana (owner of H1), carla (viewer of H1), dave (owner of H2).

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'carla@example.com'),
  ('00000000-0000-0000-0000-0000000000d4', 'dave@example.com');

CREATE TEMP TABLE ids (k text PRIMARY KEY, v uuid);
GRANT ALL ON ids TO authenticated, anon;
CREATE FUNCTION pg_temp.id(p_key text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM ids WHERE k = p_key $$;

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO ids VALUES ('h1', public.create_household('Casa', 'BRL', 'America/Sao_Paulo'));
SELECT public.create_invite(pg_temp.id('h1'), 'viewer', repeat('b', 64), now() + interval '1 day', NULL);
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT public.accept_invite(repeat('b', 64));
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
INSERT INTO ids VALUES ('h2', public.create_household('Dave Home', 'USD', 'America/New_York'));
SELECT pg_temp.logout();

-- The server records usage (it bypasses RLS).
INSERT INTO public.ai_usage (household_id, month, feature, requests, input_tokens, output_tokens) VALUES
  (pg_temp.id('h1'), date_trunc('month', now())::date, 'chat', 2, 1500, 300),
  (pg_temp.id('h2'), date_trunc('month', now())::date, 'entry', 1, 400, 80);

-- AI switch -------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT ai_enabled FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a1'), 'AI is on by default');
UPDATE public.profiles SET ai_enabled = false WHERE id = '00000000-0000-0000-0000-0000000000a1';
SELECT pg_temp.assert(NOT (SELECT ai_enabled FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a1'), 'users turn AI off for themselves');
UPDATE public.profiles SET ai_enabled = false WHERE id = '00000000-0000-0000-0000-0000000000c3';
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT ai_enabled FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000c3'), 'nobody changes another user''s switch');

-- Usage -----------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.assert((SELECT sum(input_tokens + output_tokens) FROM public.ai_usage) = 1800, 'members (viewers too) read their household''s usage only');
SELECT pg_temp.assert_fails($$UPDATE public.ai_usage SET input_tokens = 0$$, 'members cannot reset usage');
SELECT pg_temp.assert_fails($$DELETE FROM public.ai_usage$$, 'members cannot delete usage');
SELECT pg_temp.assert_fails($$INSERT INTO public.ai_usage (household_id, month, feature) VALUES (pg_temp.id('h1'), date_trunc('month', now())::date, 'summary')$$, 'members cannot write usage');
SELECT pg_temp.logout();
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000d4');
SELECT pg_temp.assert((SELECT count(*) FROM public.ai_usage WHERE household_id = pg_temp.id('h1')) = 0, 'other households'' usage is hidden');
SELECT pg_temp.logout();
SELECT pg_temp.assert_fails($$INSERT INTO public.ai_usage (household_id, month, feature) VALUES (pg_temp.id('h1'), '2026-12-02', 'chat')$$, 'month is the first day');
SELECT pg_temp.assert_fails($$INSERT INTO public.ai_usage (household_id, month, feature) VALUES (pg_temp.id('h1'), '2026-11-01', 'sql')$$, 'features are a fixed list');

-- RLS tests for voice commands (ADR-058): the assistant name and personal voice keys.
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

-- Assistant name ---------------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
UPDATE public.profiles SET assistant_name = 'Júnior' WHERE id = '00000000-0000-0000-0000-0000000000a1';
SELECT pg_temp.assert((SELECT assistant_name = 'Júnior' FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000a1'), 'a user names their assistant');
SELECT pg_temp.assert_fails($$UPDATE public.profiles SET assistant_name = repeat('x', 31) WHERE id = '00000000-0000-0000-0000-0000000000a1'$$, 'the name is at most 30 characters');
UPDATE public.profiles SET assistant_name = 'Hacker' WHERE id = '00000000-0000-0000-0000-0000000000b2';
SELECT pg_temp.logout();
SELECT pg_temp.assert((SELECT assistant_name IS NULL FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000b2'), 'nobody renames another member''s assistant');

-- Voice keys ---------------------------------------------------------------------------------
SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.voice_tokens (household_id, user_id, token_hash)
VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000a1', repeat('a', 64));
SELECT pg_temp.assert((SELECT count(*) = 1 FROM public.voice_tokens), 'a member creates their own key');
SELECT pg_temp.assert_fails($$INSERT INTO public.voice_tokens (household_id, user_id, token_hash) VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000a1', repeat('c', 64))$$, 'one key per member and household');
SELECT pg_temp.assert_fails($$INSERT INTO public.voice_tokens (household_id, user_id, token_hash) VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000b2', repeat('b', 64))$$, 'nobody creates a key for another member');
SELECT pg_temp.assert_fails($$INSERT INTO public.voice_tokens (household_id, user_id, token_hash) VALUES (pg_temp.id('h2'), '00000000-0000-0000-0000-0000000000a1', repeat('b', 64))$$, 'not in a household one is not a member of');
SELECT pg_temp.assert_fails($$INSERT INTO public.voice_tokens (household_id, user_id, token_hash) VALUES (pg_temp.id('h1'), '00000000-0000-0000-0000-0000000000a1', 'short')$$, 'only a SHA-256 hex hash is stored');
SELECT pg_temp.assert_fails($$UPDATE public.voice_tokens SET token_hash = repeat('d', 64)$$, 'a key cannot be changed, only replaced');
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000b2');
SELECT pg_temp.assert((SELECT count(*) = 0 FROM public.voice_tokens), 'other members do not see someone''s key');
DELETE FROM public.voice_tokens;
SELECT pg_temp.logout();

SELECT pg_temp.login_as('00000000-0000-0000-0000-0000000000a1');
SELECT pg_temp.assert((SELECT count(*) = 1 FROM public.voice_tokens), 'and cannot delete it');
DELETE FROM public.voice_tokens;
SELECT pg_temp.assert((SELECT count(*) = 0 FROM public.voice_tokens), 'the owner turns the key off');
SELECT pg_temp.logout();

SELECT pg_temp.login_anon();
SELECT pg_temp.assert_fails($$SELECT * FROM public.voice_tokens$$, 'anonymous users cannot read keys');
SELECT pg_temp.logout();

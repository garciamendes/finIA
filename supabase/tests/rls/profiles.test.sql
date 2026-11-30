-- RLS tests for public.profiles and public.rate_limits.

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com', '{"locale":"pt-BR"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bruno@example.com', '{"locale":"xx"}');

SELECT pg_temp.assert(
  (SELECT locale FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000a') = 'pt-BR',
  'trigger creates profile with requested locale'
);
SELECT pg_temp.assert(
  (SELECT locale FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000b') = 'en',
  'trigger falls back to en for unsupported locale'
);

-- Ana can only see her own profile.
SELECT pg_temp.login_as('00000000-0000-0000-0000-00000000000a');
SELECT pg_temp.assert((SELECT count(*) FROM public.profiles) = 1, 'user sees exactly one profile');
SELECT pg_temp.assert(
  (SELECT id FROM public.profiles) = '00000000-0000-0000-0000-00000000000a',
  'user sees only their own profile'
);

-- Ana can update her own allowed columns.
UPDATE public.profiles SET display_name = 'Ana', theme = 'dark' WHERE id = '00000000-0000-0000-0000-00000000000a';
SELECT pg_temp.assert(
  (SELECT display_name FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000a') = 'Ana',
  'user updates own display name'
);

-- Ana cannot update Bruno (silently affects 0 rows under RLS).
WITH changed AS (
  UPDATE public.profiles SET display_name = 'Hacked'
  WHERE id = '00000000-0000-0000-0000-00000000000b' RETURNING 1
)
SELECT pg_temp.assert((SELECT count(*) FROM changed) = 0, 'user cannot update another profile');

-- Ana cannot change protected columns.
SELECT pg_temp.assert_fails(
  $$UPDATE public.profiles SET email = 'evil@example.com' WHERE id = '00000000-0000-0000-0000-00000000000a'$$,
  'user cannot change email column'
);
SELECT pg_temp.assert_fails(
  $$UPDATE public.profiles SET id = '00000000-0000-0000-0000-00000000000c' WHERE id = '00000000-0000-0000-0000-00000000000a'$$,
  'user cannot change id column'
);
SELECT pg_temp.assert_fails(
  $$INSERT INTO public.profiles (id, email) VALUES ('00000000-0000-0000-0000-00000000000c', 'x@example.com')$$,
  'user cannot insert profiles'
);
SELECT pg_temp.assert_fails(
  $$DELETE FROM public.profiles WHERE id = '00000000-0000-0000-0000-00000000000a'$$,
  'user cannot delete profiles'
);
SELECT pg_temp.assert_fails(
  $$UPDATE public.profiles SET locale = 'fr' WHERE id = '00000000-0000-0000-0000-00000000000a'$$,
  'check constraint rejects unsupported locale'
);
SELECT pg_temp.assert_fails(
  $$SELECT * FROM public.rate_limits$$,
  'authenticated cannot read rate limits'
);
SELECT pg_temp.logout();

-- Anonymous users see nothing.
SELECT pg_temp.login_anon();
SELECT pg_temp.assert_fails($$SELECT * FROM public.profiles$$, 'anon cannot read profiles');
SELECT pg_temp.assert_fails($$SELECT * FROM public.rate_limits$$, 'anon cannot read rate limits');
SELECT pg_temp.logout();

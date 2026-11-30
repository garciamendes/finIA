-- Test helpers shared by every RLS test file. Loaded before each test file,
-- inside the same transaction, and rolled back afterwards.

CREATE OR REPLACE FUNCTION pg_temp.login_as(user_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.login_anon() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  EXECUTE 'SET LOCAL ROLE anon';
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.logout() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.assert(condition boolean, message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF condition IS NOT TRUE THEN
    RAISE EXCEPTION 'ASSERTION FAILED: %', message;
  END IF;
  RAISE NOTICE 'ok - %', message;
END;
$$;

-- Runs a statement and asserts it fails (permission denied / RLS violation).
CREATE OR REPLACE FUNCTION pg_temp.assert_fails(statement text, message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'ok - % (%)', message, SQLERRM;
    RETURN;
  END;
  RAISE EXCEPTION 'ASSERTION FAILED: expected failure: %', message;
END;
$$;

#!/usr/bin/env bash
# Applies all migrations to a throwaway database and runs the SQL RLS tests.
#
# Usage:
#   RLS_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres scripts/test-rls.sh
#
# Modes:
#   - Plain Postgres (default): creates a fresh database, loads
#     supabase/tests/supabase-shim.sql, then applies supabase/migrations/*.sql.
#   - Supabase local stack (RLS_SUPABASE=1): assumes `supabase start`/`supabase db reset`
#     already applied the migrations, and only runs the tests.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_URL="${RLS_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
PSQL=(psql -v ON_ERROR_STOP=1 -q -X)
# The tests date entries with current_date while the money functions use the
# household's local day (America/Sao_Paulo). Run the sessions in that zone so
# both agree after 21:00 local time (midnight UTC).
export PGTZ="${PGTZ:-America/Sao_Paulo}"

if [[ "${RLS_SUPABASE:-0}" == "1" ]]; then
  DB_URL="$BASE_URL"
else
  DB_NAME="rls_test_$(date +%s)_$$"
  "${PSQL[@]}" "$BASE_URL" -c "CREATE DATABASE $DB_NAME" >/dev/null
  DB_URL="${BASE_URL%/*}/$DB_NAME"
  trap '"${PSQL[@]}" "$BASE_URL" -c "DROP DATABASE IF EXISTS $DB_NAME WITH (FORCE)" >/dev/null' EXIT
  "${PSQL[@]}" "$DB_URL" -f "$ROOT/supabase/tests/supabase-shim.sql" >/dev/null
  for migration in "$ROOT"/supabase/migrations/*.sql; do
    echo "applying $(basename "$migration")"
    "${PSQL[@]}" "$DB_URL" -f "$migration" >/dev/null
  done
fi

status=0
for test_file in "$ROOT"/supabase/tests/rls/*.test.sql; do
  echo "# $(basename "$test_file")"
  if output=$("${PSQL[@]}" "$DB_URL" \
    -c "BEGIN" \
    -f "$ROOT/supabase/tests/rls/_helpers.sql" \
    -f "$test_file" \
    -c "ROLLBACK" 2>&1); then
    echo "$output" | sed -n 's/^.*NOTICE:  //p'
  else
    echo "$output" | sed -n 's/^.*NOTICE:  //p; /ERROR/p'
    status=1
  fi
done

if [[ $status -ne 0 ]]; then
  echo "RLS tests FAILED"
  exit 1
fi
echo "RLS tests passed"

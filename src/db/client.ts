import "server-only";
import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { serverEnv } from "@/lib/env.server";
import * as schema from "./schema";

type Db = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __db?: Db };

/**
 * Privileged Drizzle connection (Postgres role, bypasses RLS). Use only for
 * server-internal tables (rate limits, cron) or via `withRls` for user data.
 */
export function db(): Db {
  if (!globalForDb.__db) {
    const client = postgres(serverEnv().DATABASE_URL, {
      // Supabase's transaction pooler (port 6543) does not support prepared statements.
      prepare: false,
      max: 5,
    });
    globalForDb.__db = drizzle(client, { schema });
  }
  return globalForDb.__db;
}

export type JwtClaims = { sub: string; role?: string; [key: string]: unknown };

/**
 * Runs `fn` in a transaction as the `authenticated` role with the user's JWT
 * claims, so every query is subject to RLS exactly like PostgREST requests.
 */
export async function withRls<T>(
  claims: JwtClaims,
  fn: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => Promise<T>,
) {
  return db().transaction(async (tx) => {
    await tx.execute(sql`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`);
    await tx.execute(sql`select set_config('request.jwt.claim.sub', ${claims.sub}, true)`);
    await tx.execute(sql`set local role authenticated`);
    return fn(tx);
  });
}

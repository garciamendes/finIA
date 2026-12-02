import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { withRls } from "@/db/client";
import { getCurrentHousehold } from "@/features/households/queries";
import { getCurrentUser } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export type LiveEntry = {
  id: string;
  type: "expense" | "income";
  amountMinor: number;
  description: string | null;
  category: string | null;
  author: string | null;
};

export type LiveResponse = { householdId: string; currency: string; cursor: string; entries: LiveEntry[] };

const CURSOR = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00$/;

/**
 * Expenses and income other members added since `?since` (a cursor from the
 * previous call), for the live updates in the app shell. Called without
 * `since` it only returns a fresh cursor. Reads go through RLS, so private
 * entries of others never show up.
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { current } = await getCurrentHousehold(user);
  if (!current) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const since = request.nextUrl.searchParams.get("since");
  if (since !== null && !CURSOR.test(since)) return NextResponse.json({ error: "invalid_input" }, { status: 400 });

  const result = await withRls(user.claims, async (tx) => {
    const [now] = await tx.execute<{ cursor: string }>(
      sql`select ((now() - interval '3 seconds') at time zone 'utc')::text || '+00' as cursor`,
    );
    if (since === null) return { cursor: now!.cursor, rows: [] };
    const rows = await tx.execute<{
      id: string;
      type: LiveEntry["type"];
      amount_minor: string;
      description: string | null;
      category: string | null;
      author: string | null;
    }>(sql`
      select t.id, t.type, t.amount_minor, t.description, c.name as category,
             coalesce(p.display_name, split_part(p.email, '@', 1)) as author
      from public.transactions t
      left join public.categories c on c.id = t.category_id
      left join public.profiles p on p.id = t.created_by
      where t.household_id = ${current.id}
        and t.deleted_at is null
        and t.type in ('expense', 'income')
        and t.created_by is distinct from ${user.id}
        and t.created_at > ${since}::timestamptz
        and t.created_at <= ${now!.cursor}::timestamptz
      order by t.created_at
      limit 20
    `);
    return { cursor: now!.cursor, rows };
  });

  const body: LiveResponse = {
    householdId: current.id,
    currency: current.currency,
    cursor: result.cursor,
    entries: result.rows.map((r) => ({
      id: r.id,
      type: r.type,
      amountMinor: Number(r.amount_minor),
      description: r.description,
      category: r.category,
      author: r.author,
    })),
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

import { sql } from "drizzle-orm";
import { after, NextResponse, type NextRequest } from "next/server";
import { AUTO_IMPORT_PREFIX } from "@/features/bank/connection";
import { syncMyBank } from "@/features/bank/sync";
import { sendNoticeReminders } from "@/features/notifications/events";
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
  /** Came in by itself from the reader's bank (ADR-063), not added by a person. */
  fromBank?: boolean;
};

/** A notice another member sent the reader (ADR-060). */
export type LiveNotice = { id: string; body: string; author: string | null };

export type LiveResponse = {
  householdId: string;
  currency: string;
  cursor: string;
  entries: LiveEntry[];
  notices: LiveNotice[];
};

/** Open apps poll every 5 s; about one poll a minute per open app also sweeps due notice reminders. */
const REMINDER_SWEEP_CHANCE = 1 / 12;

const CURSOR = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00$/;

/**
 * Expenses and income other members added, and notices sent to the reader, since `?since` (a cursor from the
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
    if (since === null) return { cursor: now!.cursor, rows: [], notices: [] };
    const rows = await tx.execute<{
      id: string;
      type: LiveEntry["type"];
      amount_minor: string;
      description: string | null;
      category: string | null;
      author: string | null;
      from_bank: boolean;
    }>(sql`
      select t.id, t.type, t.amount_minor, t.description, c.name as category,
             coalesce(p.display_name, split_part(p.email, '@', 1)) as author,
             coalesce(b.file_name like ${`${AUTO_IMPORT_PREFIX}%`}, false) as from_bank
      from public.transactions t
      left join public.categories c on c.id = t.category_id
      left join public.profiles p on p.id = t.created_by
      left join public.import_batches b on b.id = t.import_batch_id and b.source = 'bank'
      where t.household_id = ${current.id}
        and t.deleted_at is null
        and t.type in ('expense', 'income')
        and (t.created_by is distinct from ${user.id} or b.file_name like ${`${AUTO_IMPORT_PREFIX}%`})
        and t.created_at > ${since}::timestamptz
        and t.created_at <= ${now!.cursor}::timestamptz
      order by t.created_at
      limit 20
    `);
    const notices = await tx.execute<{ id: string; body: string; author: string | null }>(sql`
      select n.id, n.body, coalesce(nullif(p.display_name, ''), split_part(p.email, '@', 1)) as author
      from public.household_notices n
      left join public.profiles p on p.id = n.sender_id
      where n.household_id = ${current.id}
        and n.recipient_id = ${user.id}
        and n.read_at is null
        and n.created_at > ${since}::timestamptz
        and n.created_at <= ${now!.cursor}::timestamptz
      order by n.created_at
      limit 5
    `);
    return { cursor: now!.cursor, rows, notices };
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
      ...(r.from_bank ? { fromBank: true } : {}),
    })),
    notices: result.notices.map((n) => ({ id: n.id, body: n.body, author: n.author })),
  };
  // Fallback for "remind if not seen" (ADR-060) when no frequent schedule calls /api/cron/notices:
  // an open app sweeps its own household now and then, after answering.
  if (since !== null && Math.random() < REMINDER_SWEEP_CHANCE) {
    after(() =>
      sendNoticeReminders(current.id).catch((error) => console.error("[live] notice reminders failed", error)),
    );
  }
  // Opening the app (first poll) brings the member's bank up to date
  // (ADR-063), and so does about one poll a minute while it stays open; at
  // most every 30 minutes, after answering. New entries arrive on a later poll.
  if (since === null || Math.random() < REMINDER_SWEEP_CHANCE) {
    after(() => syncMyBank(user.id, current.id).catch((error) => console.error("[live] bank sync failed", error)));
  }
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

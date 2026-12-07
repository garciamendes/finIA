import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";

export type ReceivedNotice = {
  id: string;
  batchId: string;
  body: string;
  toAll: boolean;
  createdAt: string;
  readAt: string | null;
  sender: { id: string | null; name: string | null };
};

export type SentNotice = {
  batchId: string;
  body: string;
  toAll: boolean;
  createdAt: string;
  /** "Remind if not seen" asked: when it goes out, and whether it already did. */
  reminder: { at: string; sent: boolean } | null;
  recipients: { id: string; name: string; readAt: string | null }[];
};

const NAME = sql.raw(`coalesce(nullif(p.display_name, ''), split_part(p.email, '@', 1))`);

/** Notices sent to the reader in this household, newest first. RLS keeps everything else out. */
export async function listReceivedNotices(
  claims: JwtClaims,
  householdId: string,
  limit = 50,
): Promise<ReceivedNotice[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      id: string;
      batch_id: string;
      body: string;
      to_all: boolean;
      created_at: string;
      read_at: string | null;
      sender_id: string | null;
      sender_name: string | null;
    }>(sql`
      select n.id, n.batch_id, n.body, n.to_all, to_json(n.created_at) #>> '{}' as created_at, to_json(n.read_at) #>> '{}' as read_at,
             n.sender_id, ${NAME} as sender_name
      from public.household_notices n
      left join public.profiles p on p.id = n.sender_id
      where n.household_id = ${householdId} and n.recipient_id = ${claims.sub}
      order by n.created_at desc
      limit ${limit}
    `),
  );
  return rows.map((r) => ({
    id: r.id,
    batchId: r.batch_id,
    body: r.body,
    toAll: r.to_all,
    createdAt: r.created_at,
    readAt: r.read_at,
    sender: { id: r.sender_id, name: r.sender_name },
  }));
}

/** What the reader sent in this household, one item per send, with who has read it. */
export async function listSentNotices(claims: JwtClaims, householdId: string, limit = 30): Promise<SentNotice[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      batch_id: string;
      body: string;
      to_all: boolean;
      created_at: string;
      remind_at: string | null;
      reminded: boolean;
      recipients: { id: string; name: string; readAt: string | null }[];
    }>(sql`
      select n.batch_id, min(n.body) as body, bool_or(n.to_all) as to_all, to_json(min(n.created_at)) #>> '{}' as created_at,
             to_json(min(n.remind_at)) #>> '{}' as remind_at, bool_or(n.reminded_at is not null) as reminded,
             json_agg(json_build_object('id', n.recipient_id, 'name', ${NAME}, 'readAt', n.read_at)
                      order by ${NAME}) as recipients
      from public.household_notices n
      left join public.profiles p on p.id = n.recipient_id
      where n.household_id = ${householdId} and n.sender_id = ${claims.sub}
      group by n.batch_id
      order by min(n.created_at) desc
      limit ${limit}
    `),
  );
  return rows.map((r) => ({
    batchId: r.batch_id,
    body: r.body,
    toAll: r.to_all,
    createdAt: r.created_at,
    reminder: r.remind_at ? { at: r.remind_at, sent: r.reminded } : null,
    recipients: r.recipients,
  }));
}

/** How many notices the reader has not opened yet in this household. */
export async function unreadNoticeCount(claims: JwtClaims, householdId: string): Promise<number> {
  const [row] = await withRls(claims, (tx) =>
    tx.execute<{ n: number }>(sql`
      select count(*)::int as n from public.household_notices
      where household_id = ${householdId} and recipient_id = ${claims.sub} and read_at is null
    `),
  );
  return row?.n ?? 0;
}

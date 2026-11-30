import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS, TRANSACTION_TYPES } from "@/db/schema";
import type { TransactionFilters } from "./schemas";

export const PAGE_SIZE = 30;

export type TransactionListItem = {
  id: string;
  type: (typeof TRANSACTION_TYPES)[number];
  amountMinor: number;
  occurredOn: string;
  description: string | null;
  category: { id: string; name: string; icon: string; color: (typeof COLOR_KEYS)[number] } | null;
  account: { id: string; name: string };
  toAccount: { id: string; name: string } | null;
  createdBy: { id: string | null; name: string | null };
  tags: string[];
  attachmentCount: number;
};

export type TransactionPage = { items: TransactionListItem[]; nextCursor: string | null };

type ListRow = {
  id: string;
  type: TransactionListItem["type"];
  amount_minor: string;
  occurred_on: string;
  created_at_text: string;
  description: string | null;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: (typeof COLOR_KEYS)[number];
  account_id: string;
  account_name: string;
  to_account_id: string | null;
  to_account_name: string | null;
  created_by: string | null;
  created_by_name: string | null;
  tags: string[] | null;
  attachment_count: string;
};

function encodeCursor(row: ListRow) {
  return Buffer.from(JSON.stringify([row.occurred_on, row.created_at_text, row.id])).toString("base64url");
}

function decodeCursor(cursor: string | null | undefined): [string, string, string] | null {
  if (!cursor) return null;
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === "string")) {
      return value as [string, string, string];
    }
  } catch {
    // fall through
  }
  return null;
}

function filterSql(householdId: string, f: TransactionFilters): SQL {
  const parts: SQL[] = [sql`t.household_id = ${householdId}`, sql`t.deleted_at is null`];
  if (f.type) parts.push(sql`t.type = ${f.type}`);
  if (f.accountId) parts.push(sql`(t.account_id = ${f.accountId} or t.to_account_id = ${f.accountId})`);
  if (f.categoryId) {
    parts.push(
      sql`(t.category_id = ${f.categoryId} or t.category_id in (select id from public.categories where parent_id = ${f.categoryId}))`,
    );
  }
  if (f.memberId) parts.push(sql`t.created_by = ${f.memberId}`);
  if (f.tagId)
    parts.push(
      sql`exists (select 1 from public.transaction_tags tt where tt.transaction_id = t.id and tt.tag_id = ${f.tagId})`,
    );
  if (f.from) parts.push(sql`t.occurred_on >= ${f.from}::date`);
  if (f.to) parts.push(sql`t.occurred_on <= ${f.to}::date`);
  if (f.min !== undefined) parts.push(sql`t.amount_minor >= ${f.min}`);
  if (f.max !== undefined) parts.push(sql`t.amount_minor <= ${f.max}`);
  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    parts.push(sql`(t.description ilike ${like} or t.notes ilike ${like} or c.name ilike ${like})`);
  }
  return sql.join(parts, sql` and `);
}

export async function listTransactions(
  claims: JwtClaims,
  householdId: string,
  filters: TransactionFilters,
  cursor?: string | null,
  limit = PAGE_SIZE,
): Promise<TransactionPage> {
  const after = decodeCursor(cursor);
  const where = after
    ? sql`${filterSql(householdId, filters)} and (t.occurred_on, t.created_at, t.id) < (${after[0]}::date, ${after[1]}::timestamptz, ${after[2]}::uuid)`
    : filterSql(householdId, filters);

  const rows = await withRls(claims, (tx) =>
    tx.execute<ListRow>(sql`
      select t.id, t.type, t.amount_minor, t.occurred_on::text as occurred_on, t.created_at::text as created_at_text,
             t.description,
             c.id as category_id, c.name as category_name, c.icon as category_icon, c.color as category_color,
             a.id as account_id, a.name as account_name,
             ta.id as to_account_id, ta.name as to_account_name,
             t.created_by, coalesce(p.display_name, p.email) as created_by_name,
             (select array_agg(g.name order by g.name) from public.transaction_tags tt
                join public.tags g on g.id = tt.tag_id where tt.transaction_id = t.id) as tags,
             (select count(*) from public.attachments at where at.transaction_id = t.id) as attachment_count
      from public.transactions t
      join public.accounts a on a.id = t.account_id
      left join public.accounts ta on ta.id = t.to_account_id
      left join public.categories c on c.id = t.category_id
      left join public.profiles p on p.id = t.created_by
      where ${where}
      order by t.occurred_on desc, t.created_at desc, t.id desc
      limit ${limit + 1}
    `),
  );

  const page = rows.slice(0, limit);
  return {
    items: page.map(toListItem),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

function toListItem(r: ListRow): TransactionListItem {
  return {
    id: r.id,
    type: r.type,
    amountMinor: Number(r.amount_minor),
    occurredOn: r.occurred_on,
    description: r.description,
    category:
      r.category_id && r.category_name
        ? { id: r.category_id, name: r.category_name, icon: r.category_icon ?? "tag", color: r.category_color }
        : null,
    account: { id: r.account_id, name: r.account_name },
    toAccount: r.to_account_id ? { id: r.to_account_id, name: r.to_account_name ?? "" } : null,
    createdBy: { id: r.created_by, name: r.created_by_name },
    tags: r.tags ?? [],
    attachmentCount: Number(r.attachment_count),
  };
}

export type TransactionDetail = {
  id: string;
  householdId: string;
  type: TransactionListItem["type"];
  amountMinor: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  occurredOn: string;
  description: string | null;
  notes: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  deletedAt: string | null;
  tags: string[];
  attachments: Array<{ id: string; fileName: string; mimeType: string; sizeBytes: number }>;
  events: Array<{
    id: string;
    action: "created" | "updated" | "deleted" | "restored";
    actorName: string | null;
    changes: Record<string, [unknown, unknown]>;
    createdAt: string;
  }>;
};

export async function getTransaction(claims: JwtClaims, id: string): Promise<TransactionDetail | null> {
  return withRls(claims, async (tx) => {
    const [row] = await tx.execute<{
      id: string;
      household_id: string;
      type: TransactionDetail["type"];
      amount_minor: string;
      account_id: string;
      to_account_id: string | null;
      category_id: string | null;
      occurred_on: string;
      description: string | null;
      notes: string | null;
      created_by: string | null;
      created_by_name: string | null;
      created_at: string;
      deleted_at: string | null;
    }>(sql`
      select t.id, t.household_id, t.type, t.amount_minor, t.account_id, t.to_account_id, t.category_id,
             t.occurred_on::text as occurred_on, t.description, t.notes, t.created_by,
             coalesce(p.display_name, p.email) as created_by_name, t.created_at::text as created_at, t.deleted_at::text as deleted_at
      from public.transactions t
      left join public.profiles p on p.id = t.created_by
      where t.id = ${id}
    `);
    if (!row) return null;
    const [tagRows, attachmentRows, eventRows] = await Promise.all([
      tx.execute<{ name: string }>(sql`
        select g.name from public.transaction_tags tt join public.tags g on g.id = tt.tag_id
        where tt.transaction_id = ${id} order by g.name`),
      tx.execute<{ id: string; file_name: string; mime_type: string; size_bytes: number }>(sql`
        select id, file_name, mime_type, size_bytes from public.attachments
        where transaction_id = ${id} order by created_at`),
      tx.execute<{
        id: string;
        action: TransactionDetail["events"][number]["action"];
        actor_name: string | null;
        changes: Record<string, [unknown, unknown]>;
        created_at: string;
      }>(sql`
        select e.id, e.action, coalesce(p.display_name, p.email) as actor_name, e.changes, e.created_at::text as created_at
        from public.transaction_events e left join public.profiles p on p.id = e.actor_id
        where e.transaction_id = ${id} order by e.created_at desc, e.id limit 50`),
    ]);
    return {
      id: row.id,
      householdId: row.household_id,
      type: row.type,
      amountMinor: Number(row.amount_minor),
      accountId: row.account_id,
      toAccountId: row.to_account_id,
      categoryId: row.category_id,
      occurredOn: row.occurred_on,
      description: row.description,
      notes: row.notes,
      createdBy: row.created_by,
      createdByName: row.created_by_name,
      createdAt: row.created_at,
      deletedAt: row.deleted_at,
      tags: tagRows.map((t) => t.name),
      attachments: attachmentRows.map((a) => ({
        id: a.id,
        fileName: a.file_name,
        mimeType: a.mime_type,
        sizeBytes: Number(a.size_bytes),
      })),
      events: eventRows.map((e) => ({
        id: e.id,
        action: e.action,
        actorName: e.actor_name,
        changes: e.changes,
        createdAt: e.created_at,
      })),
    };
  });
}

export async function listTags(claims: JwtClaims, householdId: string) {
  return withRls(claims, (tx) =>
    tx.execute<{ id: string; name: string }>(sql`
      select id, name from public.tags where household_id = ${householdId} order by lower(name)`),
  ).then((rows) => rows.map((r) => ({ id: r.id, name: r.name })));
}

/** The account this user last posted to (quick-entry default). */
export async function lastUsedAccountId(claims: JwtClaims, householdId: string): Promise<string | null> {
  const [row] = await withRls(claims, (tx) =>
    tx.execute<{ account_id: string }>(sql`
      select account_id from public.transactions
      where household_id = ${householdId} and created_by = ${claims.sub} and deleted_at is null
      order by created_at desc limit 1`),
  );
  return row?.account_id ?? null;
}

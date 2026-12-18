import { sql } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { NextResponse, type NextRequest } from "next/server";
import { withRls } from "@/db/client";
import { dbErrorCode } from "@/db/errors";
import { csvConventions, decimalAmount, toCsv } from "@/features/export/csv";
import { exportTransactions } from "@/features/export/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { routing } from "@/i18n/routing";
import { getCurrentUser } from "@/lib/auth/session";
import { currencyDigits } from "@/lib/money";
import { logEvent } from "@/lib/audit/log";

export const dynamic = "force-dynamic";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** CSV of the current household's entries the member can see. `?from&to` (YYYY-MM-DD) and `?locale`. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.export.transactions", outcome: "denied" });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { current } = await getCurrentHousehold(user);
  if (!current) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const params = request.nextUrl.searchParams;
  const from = params.get("from");
  const to = params.get("to");
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }
  const requested = params.get("locale");
  const locale = routing.locales.find((l) => l === requested) ?? routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: "export" });
  const { delimiter, decimal } = csvConventions(locale);
  const digits = currencyDigits(current.currency);

  try {
    const rows = await withRls(user.claims, async (tx) => {
      await tx.execute(sql`select public.log_export(${current.id}, 'transactions_csv')`);
      return exportTransactions(tx, current.id, from, to);
    });
    const header = [
      t("columns.date"),
      t("columns.type"),
      t("columns.amount"),
      t("columns.currency"),
      t("columns.account"),
      t("columns.toAccount"),
      t("columns.category"),
      t("columns.description"),
      t("columns.notes"),
      t("columns.tags"),
      t("columns.author"),
      t("columns.installment"),
    ];
    const body = rows.map((r) => {
      const minor = Number(r.amount_minor);
      return [
        r.occurred_on,
        t(`types.${r.type}`),
        decimalAmount(r.type === "expense" ? -minor : minor, digits, decimal),
        current.currency,
        r.account,
        r.to_account,
        r.category,
        r.description,
        r.notes,
        r.tags,
        r.author,
        r.installment,
      ];
    });
    await logEvent({
      category: "api",
      action: "api.export.transactions",
      actorId: user.id,
      householdId: current.id,
      details: { from, to, rows: rows.length },
    });
    const name = `byemoney-${t("fileTransactions")}-${new Date().toISOString().slice(0, 10)}.csv`;
    return new NextResponse(toCsv(header, body, delimiter), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const code = dbErrorCode(error);
    if (code === "unexpected") console.error("[export] csv failed", error);
    return NextResponse.json({ error: code }, { status: code === "forbidden" ? 403 : 400 });
  }
}

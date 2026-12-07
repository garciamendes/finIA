import { getFormatter, getTranslations } from "next-intl/server";
import type { TransactionDetail } from "../queries";

const FIELDS = [
  "type",
  "amount_minor",
  "account_id",
  "to_account_id",
  "category_id",
  "occurred_on",
  "description",
  "notes",
  "paid_on",
  "affects_balance",
  "awaiting_receipt",
] as const;

/** Edit history from the transaction_events trigger (server component). */
export async function TransactionHistory({ events }: { events: TransactionDetail["events"] }) {
  const t = await getTranslations("transactions");
  const format = await getFormatter();
  return (
    <ol className="flex flex-col gap-3" aria-label={t("history")}>
      {events.map((e) => {
        const changed = FIELDS.filter((f) => f in e.changes);
        return (
          <li key={e.id} className="flex flex-col gap-0.5 border-l-2 pl-3" data-testid="history-row">
            <span className="text-sm">
              {t(`events.${e.action}`, { actor: e.actorName ?? t("someone") })}
              {changed.length > 0 ? `: ${changed.map((f) => t(`fields.${f}`)).join(", ")}` : null}
            </span>
            <time className="text-xs text-muted-foreground" dateTime={e.createdAt}>
              {format.dateTime(new Date(e.createdAt), { dateStyle: "medium", timeStyle: "short" })}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

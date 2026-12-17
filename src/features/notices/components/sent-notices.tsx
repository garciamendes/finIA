"use client";

import { BellRing, Check, CheckCheck, Undo2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRunAction } from "@/features/households/use-run-action";
import { useRouter } from "@/i18n/navigation";
import { unsendNotice } from "../actions";
import { localInputValue } from "../remind-time";
import type { SentNotice } from "../queries";

/** What the reader sent, with who has seen it, and "take back". */
export function SentNotices({
  notices,
  now,
  timeZone,
}: {
  notices: SentNotice[];
  now: string;
  /** The household time zone, so the reminder time reads the same on the server and the phone. */
  timeZone: string;
}) {
  const t = useTranslations("notices");
  const format = useFormatter();
  const router = useRouter();
  const { pending, run } = useRunAction();

  /** "Reminder at 15:30", or with the day when it is not today ("tomorrow at 08:00", "Tue at 19:30"). */
  const reminderText = (at: string) => {
    const when = new Date(at);
    const time = format.dateTime(when, { timeStyle: "short", timeZone });
    const day = localInputValue(when, timeZone).slice(0, 10);
    const today = localInputValue(new Date(now), timeZone).slice(0, 10);
    if (day === today) return t("reminderAt", { time });
    const tomorrow = localInputValue(new Date(new Date(now).getTime() + 86_400_000), timeZone).slice(0, 10);
    return t("reminderOn", {
      day: day === tomorrow ? t("tomorrow") : format.dateTime(when, { weekday: "short", day: "numeric", timeZone }),
      time,
    });
  };

  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface shadow-xs">
      {notices.map((n) => {
        const seen = n.recipients.filter((r) => r.readAt);
        const allSeen = seen.length === n.recipients.length;
        const status =
          seen.length === 0
            ? t("notSeen")
            : allSeen
              ? n.recipients.length === 1
                ? t("seenBy", { names: seen[0]!.name })
                : t("seenByAll")
              : t("seenBy", { names: format.list(seen.map((r) => r.name)) });
        return (
          <li key={n.batchId} className="flex flex-col gap-1.5 p-4" data-testid="notice-sent">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate text-sm font-medium">
                {n.toAll ? t("toEveryone") : t("toName", { name: format.list(n.recipients.map((r) => r.name)) })}
              </span>
              <span className="ml-auto text-xs text-muted-foreground">
                {format.relativeTime(new Date(n.createdAt), new Date(now))}
              </span>
            </div>
            <p className="text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">{n.body}</p>
            {n.reminder && !allSeen ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground" data-testid="notice-reminder">
                <BellRing className="size-4" aria-hidden />
                {n.reminder.sent ? t("reminderSent") : reminderText(n.reminder.at)}
              </span>
            ) : null}
            <div className="-mb-2 flex items-center justify-between gap-2">
              <span
                className={
                  seen.length
                    ? "flex items-center gap-1 text-xs text-income"
                    : "flex items-center gap-1 text-xs text-muted-foreground"
                }
                data-testid="notice-status"
              >
                {allSeen ? <CheckCheck className="size-4" aria-hidden /> : <Check className="size-4" aria-hidden />}
                {status}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="-mr-3 text-muted-foreground"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(t("unsendConfirm"))) return;
                  run(
                    () => unsendNotice({ batchId: n.batchId }),
                    () => {
                      toast.success(t("unsent"));
                      router.refresh();
                    },
                  );
                }}
              >
                <Undo2 aria-hidden />
                {t("unsend")}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

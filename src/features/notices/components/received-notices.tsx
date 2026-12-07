"use client";

import { Reply, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRunAction } from "@/features/households/use-run-action";
import { Link, useRouter } from "@/i18n/navigation";
import { deleteNotice, markNoticesRead } from "../actions";
import type { ReceivedNotice } from "../queries";
import { NoticeAvatar } from "./notice-avatar";

/**
 * Notices sent to the reader. Opening the list marks them read (the "new"
 * marks stay until the next visit, so the reader still sees what was new).
 */
export function ReceivedNotices({
  householdId,
  notices,
  memberIds,
  now,
}: {
  householdId: string;
  notices: ReceivedNotice[];
  /** Senders still in the household (a reply needs one). */
  memberIds: string[];
  now: string;
}) {
  const t = useTranslations("notices");
  const format = useFormatter();
  const router = useRouter();
  const { pending, run } = useRunAction();
  const unread = notices.filter((n) => !n.readAt).map((n) => n.id);
  const unreadKey = unread.join(",");

  useEffect(() => {
    if (!unreadKey) return;
    void markNoticesRead({ householdId, ids: unreadKey.split(",") }).catch(() => undefined);
  }, [householdId, unreadKey]);

  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface shadow-xs">
      {notices.map((n) => (
        <li key={n.id} className="flex gap-3 p-4" data-testid="notice-received">
          <NoticeAvatar name={n.sender.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium">{n.sender.name ?? t("someone")}</span>
              {n.toAll ? <Badge variant="outline">{t("toEveryoneBadge")}</Badge> : null}
              {!n.readAt ? <Badge data-testid="notice-new">{t("new")}</Badge> : null}
              <span className="ml-auto text-xs text-muted-foreground">
                {format.relativeTime(new Date(n.createdAt), new Date(now))}
              </span>
            </div>
            <p className="text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">{n.body}</p>
            <div className="-mb-2 -ml-3 flex items-center gap-1">
              {n.sender.id && memberIds.includes(n.sender.id) ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href={{ pathname: "/notices", query: { to: n.sender.id } }} scroll>
                    <Reply aria-hidden />
                    {t("reply")}
                  </Link>
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                disabled={pending}
                onClick={() =>
                  run(
                    () => deleteNotice({ id: n.id }),
                    () => {
                      toast.success(t("cleared"));
                      router.refresh();
                    },
                  )
                }
              >
                <Trash2 aria-hidden />
                {t("clear")}
              </Button>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

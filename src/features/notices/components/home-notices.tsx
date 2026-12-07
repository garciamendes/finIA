"use client";

import { Check, Megaphone, Reply } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useRunAction } from "@/features/households/use-run-action";
import { Link, useRouter } from "@/i18n/navigation";
import { markNoticesRead } from "../actions";
import type { ReceivedNotice } from "../queries";
import { NoticeAvatar } from "./notice-avatar";

/** Home: notices the reader has not seen yet, with "Got it" and "Reply". */
export function HomeNotices({
  householdId,
  notices,
  total,
  memberIds,
  now,
}: {
  householdId: string;
  /** The newest unread ones. */
  notices: ReceivedNotice[];
  /** All unread ones. */
  total: number;
  memberIds: string[];
  now: string;
}) {
  const t = useTranslations("notices");
  const format = useFormatter();
  const router = useRouter();
  const { pending, run } = useRunAction();
  if (notices.length === 0) return null;

  return (
    <section
      className="flex flex-col gap-3 rounded-card border border-primary/30 bg-primary/5 p-4"
      aria-labelledby="home-notices-heading"
      data-testid="home-notices"
    >
      <div className="flex items-center gap-2">
        <Megaphone className="size-5 text-primary" aria-hidden />
        <h2 id="home-notices-heading" className="flex-1 text-base font-semibold">
          {t("homeTitle", { count: total })}
        </h2>
        <Link href="/notices" className="text-sm font-medium text-primary">
          {t("seeAll")}
        </Link>
      </div>
      <ul className="flex flex-col gap-3">
        {notices.map((n) => (
          <li key={n.id} className="flex gap-3 rounded-card border bg-surface p-3 shadow-xs" data-testid="home-notice">
            <NoticeAvatar name={n.sender.name} className="size-9 text-sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-baseline gap-2">
                <span className="truncate text-sm font-medium">
                  {n.toAll ? t("fromToAll", { name: n.sender.name ?? t("someone") }) : (n.sender.name ?? t("someone"))}
                </span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {format.relativeTime(new Date(n.createdAt), new Date(now))}
                </span>
              </div>
              <p className="line-clamp-4 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">{n.body}</p>
              <div className="-mb-1 -ml-3 flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => markNoticesRead({ householdId, ids: [n.id] }),
                      () => router.refresh(),
                    )
                  }
                >
                  <Check aria-hidden />
                  {t("gotIt")}
                </Button>
                {n.sender.id && memberIds.includes(n.sender.id) ? (
                  <Button asChild variant="ghost" size="sm">
                    <Link href={{ pathname: "/notices", query: { to: n.sender.id } }}>
                      <Reply aria-hidden />
                      {t("reply")}
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

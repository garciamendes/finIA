import { Megaphone } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** Header button to the notices page, with the unread count. */
export async function NoticesBell({ unread, className }: { unread: number; className?: string }) {
  const t = await getTranslations("notices");
  return (
    <Link
      href="/notices"
      aria-label={unread ? t("bellUnread", { count: unread }) : t("title")}
      data-testid="notices-bell"
      className={cn(
        "relative inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-muted-foreground transition-base hover:bg-surface-muted hover:text-foreground",
        className,
      )}
    >
      <Megaphone className="size-5" aria-hidden />
      {unread ? (
        <span className="absolute top-1.5 right-1.5 flex min-w-4.5 items-center justify-center rounded-pill bg-destructive px-1 text-[11px] leading-4.5 font-semibold text-white tabular-nums">
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
    </Link>
  );
}

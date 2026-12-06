"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DiscreetToggle } from "@/features/discreet/components/discreet-toggle";
import { AddButton } from "./add-button";
import { isActive, PRIMARY_NAV, SIDEBAR_EXTRA } from "./nav-items";

/** Desktop navigation (md and up). */
export function Sidebar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const items = [...PRIMARY_NAV.filter((i) => i.href !== "/more"), ...SIDEBAR_EXTRA];
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 border-r bg-surface p-4 md:flex">
      <div className="flex items-center justify-between px-2 pt-2">
        <span className="text-lg font-semibold">{APP_NAME}</span>
        <DiscreetToggle className="-mr-2" />
      </div>
      <nav aria-label={t("label")} className="flex flex-col gap-1">
        {items.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-pill px-4 text-sm font-medium transition-colors transition-base",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
              )}
            >
              <Icon className="size-5" aria-hidden />
              {t(item.labelKey)}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex justify-center pb-2">
        <AddButton />
      </div>
    </aside>
  );
}

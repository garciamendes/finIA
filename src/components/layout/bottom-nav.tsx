"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { AddButton } from "./add-button";
import { isActive, PRIMARY_NAV, type NavItem } from "./nav-items";

function Tab({ item, active }: { item: NavItem; active: boolean }) {
  const t = useTranslations("nav");
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <Icon className={cn("size-6", active && "tab-pop")} aria-hidden />
      {t(item.labelKey)}
    </Link>
  );
}

/** Mobile bottom bar: Home · Transactions · (+) · Goals · More. */
export function BottomNav() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const [home, transactions, goals, more] = PRIMARY_NAV as [NavItem, NavItem, NavItem, NavItem];
  return (
    <nav
      aria-label={t("label")}
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-surface/95 pb-safe backdrop-blur supports-[backdrop-filter]:bg-surface/80 md:hidden"
    >
      <div className="mx-auto flex h-[var(--bottom-nav-height)] max-w-lg items-center px-2">
        <Tab item={home} active={isActive(pathname, home.href)} />
        <Tab item={transactions} active={isActive(pathname, transactions.href)} />
        <div className="flex flex-1 justify-center">
          <AddButton className="-mt-6" />
        </div>
        <Tab item={goals} active={isActive(pathname, goals.href)} />
        <Tab item={more} active={isActive(pathname, more.href)} />
      </div>
    </nav>
  );
}

import { Home, Menu, PiggyBank, ReceiptText, Settings, Users, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: "/" | "/transactions" | "/goals" | "/more" | "/settings" | "/household";
  labelKey: "home" | "transactions" | "goals" | "more" | "settings" | "household";
  icon: LucideIcon;
};

export const PRIMARY_NAV: NavItem[] = [
  { href: "/", labelKey: "home", icon: Home },
  { href: "/transactions", labelKey: "transactions", icon: ReceiptText },
  { href: "/goals", labelKey: "goals", icon: PiggyBank },
  { href: "/more", labelKey: "more", icon: Menu },
];

export const SIDEBAR_EXTRA: NavItem[] = [
  { href: "/household", labelKey: "household", icon: Users },
  { href: "/settings", labelKey: "settings", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

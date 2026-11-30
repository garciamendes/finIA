import { Home, Menu, PiggyBank, ReceiptText, Settings, Shapes, Users, Wallet, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: "/" | "/transactions" | "/goals" | "/more" | "/settings" | "/household" | "/accounts" | "/categories";
  labelKey: "home" | "transactions" | "goals" | "more" | "settings" | "household" | "accounts" | "categories";
  icon: LucideIcon;
};

export const PRIMARY_NAV: NavItem[] = [
  { href: "/", labelKey: "home", icon: Home },
  { href: "/transactions", labelKey: "transactions", icon: ReceiptText },
  { href: "/goals", labelKey: "goals", icon: PiggyBank },
  { href: "/more", labelKey: "more", icon: Menu },
];

export const SIDEBAR_EXTRA: NavItem[] = [
  { href: "/accounts", labelKey: "accounts", icon: Wallet },
  { href: "/categories", labelKey: "categories", icon: Shapes },
  { href: "/household", labelKey: "household", icon: Users },
  { href: "/settings", labelKey: "settings", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

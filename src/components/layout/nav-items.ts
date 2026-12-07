import {
  Activity,
  Coins,
  Gauge,
  HandCoins,
  Home,
  Landmark,
  Megaphone,
  Menu,
  PiggyBank,
  ReceiptText,
  Repeat,
  Settings,
  Shapes,
  Sparkles,
  TvMinimalPlay,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href:
    | "/"
    | "/transactions"
    | "/goals"
    | "/more"
    | "/settings"
    | "/household"
    | "/accounts"
    | "/wallet"
    | "/wealth"
    | "/categories"
    | "/recurring"
    | "/subscriptions"
    | "/budgets"
    | "/splits"
    | "/insights"
    | "/assistant"
    | "/notices";
  labelKey:
    | "home"
    | "transactions"
    | "goals"
    | "more"
    | "settings"
    | "household"
    | "accounts"
    | "wallet"
    | "wealth"
    | "categories"
    | "recurring"
    | "subscriptions"
    | "budgets"
    | "splits"
    | "insights"
    | "assistant"
    | "notices";
  icon: LucideIcon;
};

export const PRIMARY_NAV: NavItem[] = [
  { href: "/", labelKey: "home", icon: Home },
  { href: "/transactions", labelKey: "transactions", icon: ReceiptText },
  { href: "/goals", labelKey: "goals", icon: PiggyBank },
  { href: "/more", labelKey: "more", icon: Menu },
];

export const SIDEBAR_EXTRA: NavItem[] = [
  { href: "/insights", labelKey: "insights", icon: Activity },
  { href: "/assistant", labelKey: "assistant", icon: Sparkles },
  { href: "/accounts", labelKey: "accounts", icon: Wallet },
  { href: "/wallet", labelKey: "wallet", icon: Coins },
  { href: "/wealth", labelKey: "wealth", icon: Landmark },
  { href: "/budgets", labelKey: "budgets", icon: Gauge },
  { href: "/recurring", labelKey: "recurring", icon: Repeat },
  { href: "/subscriptions", labelKey: "subscriptions", icon: TvMinimalPlay },
  { href: "/splits", labelKey: "splits", icon: HandCoins },
  { href: "/categories", labelKey: "categories", icon: Shapes },
  { href: "/household", labelKey: "household", icon: Users },
  { href: "/notices", labelKey: "notices", icon: Megaphone },
  { href: "/settings", labelKey: "settings", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

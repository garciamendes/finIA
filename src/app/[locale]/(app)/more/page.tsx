import {
  Activity,
  FileUp,
  ChevronRight,
  Coins,
  CreditCard,
  Download,
  Gauge,
  HandCoins,
  Landmark,
  Megaphone,
  NotebookPen,
  Palette,
  PartyPopper,
  Repeat,
  Settings,
  ShieldCheck,
  Shapes,
  Sparkles,
  Trophy,
  TvMinimalPlay,
  Users,
  Wallet,
} from "lucide-react";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { DiscreetToggle } from "@/features/discreet/components/discreet-toggle";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { Link } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";

export default async function MorePage({ params }: { params: Promise<{ locale: string }> }) {
  await initLocale(params);
  const t = await getTranslations("more");
  const links = [
    { href: "/insights", label: t("insights"), icon: Activity },
    { href: "/challenges", label: t("challenges"), icon: Trophy },
    { href: "/recap", label: t("recap"), icon: PartyPopper },
    { href: "/assistant", label: t("assistant"), icon: Sparkles },
    { href: "/accounts", label: t("accounts"), icon: Wallet },
    { href: "/wallet", label: t("wallet"), icon: Coins },
    { href: "/tabs", label: t("tabs"), icon: NotebookPen },
    { href: "/installments", label: t("installments"), icon: CreditCard },
    { href: "/wealth", label: t("wealth"), icon: Landmark },
    { href: "/import", label: t("import"), icon: FileUp },
    { href: "/budgets", label: t("budgets"), icon: Gauge },
    { href: "/recurring", label: t("recurring"), icon: Repeat },
    { href: "/subscriptions", label: t("subscriptions"), icon: TvMinimalPlay },
    { href: "/splits", label: t("splits"), icon: HandCoins },
    { href: "/categories", label: t("categories"), icon: Shapes },
    { href: "/household", label: t("household"), icon: Users },
    { href: "/notices", label: t("notices"), icon: Megaphone },
    { href: "/settings", label: t("settings"), icon: Settings },
    { href: "/settings/security", label: t("security"), icon: ShieldCheck },
    { href: "/install", label: t("install"), icon: Download },
    ...(process.env.NODE_ENV !== "production"
      ? [{ href: "/dev/styleguide", label: t("styleguide"), icon: Palette }]
      : []),
  ] as const;

  return (
    <>
      <PageHeader title={t("title")} action={<DiscreetToggle className="-my-2 -mr-2 md:hidden" />} />
      <ul className="flex flex-col divide-y rounded-card border bg-surface">
        {links.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-14 items-center gap-3 px-4 hover:bg-surface-muted">
              <Icon className="size-5 text-muted-foreground" aria-hidden />
              <span className="flex-1 font-medium">{label}</span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <SignOutButton />
    </>
  );
}

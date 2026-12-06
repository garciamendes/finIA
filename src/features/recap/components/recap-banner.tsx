import { ChevronRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

/** Home invite to the year in review (December and January). */
export async function RecapBanner({ year }: { year: number }) {
  const t = await getTranslations("recap");
  return (
    <Link
      href={{ pathname: "/recap", query: { year } }}
      className="relative flex items-center gap-3 overflow-hidden rounded-card bg-[linear-gradient(135deg,var(--recap-indigo-from),var(--recap-fuchsia-to))] p-4 text-white shadow-xs"
      data-testid="recap-banner"
    >
      <span aria-hidden className="recap-glow pointer-events-none absolute inset-0" />
      <span aria-hidden className="relative text-3xl">
        ✨
      </span>
      <span className="relative flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-semibold">{t("bannerTitle", { year })}</span>
        <span className="text-sm text-white/85">{t("bannerBody")}</span>
      </span>
      <ChevronRight className="relative size-5 shrink-0 text-white/80" aria-hidden />
    </Link>
  );
}

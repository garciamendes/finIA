"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

/** The global "+" action. Opens the quick-entry sheet (Phase 3). */
export function AddButton({ className }: { className?: string }) {
  const t = useTranslations();
  return (
    <button
      type="button"
      aria-label={t("nav.add")}
      onClick={() => toast(t("common.comingSoon"), { description: t("quickEntry.comingSoon") })}
      className={cn(
        "flex size-14 items-center justify-center rounded-pill bg-primary text-primary-foreground shadow-lg transition-transform transition-base active:scale-95 motion-reduce:active:scale-100",
        className,
      )}
    >
      <Plus className="size-7" aria-hidden />
    </button>
  );
}

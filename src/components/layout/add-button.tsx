"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useQuickEntry } from "@/features/transactions/components/quick-entry/quick-entry-provider";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/** The global "+" action: opens the quick-entry sheet. */
export function AddButton({ className }: { className?: string }) {
  const t = useTranslations();
  const quickEntry = useQuickEntry();
  const router = useRouter();

  function onClick() {
    const state = quickEntry?.data.state;
    if (state === "ready") quickEntry!.open();
    else if (state === "no_household") router.push("/households/new");
    else toast(t("quickEntry.readOnly"));
  }

  return (
    <button
      type="button"
      aria-label={t("nav.add")}
      aria-haspopup="dialog"
      onClick={onClick}
      className={cn(
        "flex size-14 items-center justify-center rounded-pill bg-primary text-primary-foreground shadow-lg transition-transform transition-base active:scale-95 motion-reduce:active:scale-100",
        className,
      )}
    >
      <Plus className="size-7" aria-hidden />
    </button>
  );
}

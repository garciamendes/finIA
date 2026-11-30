"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { toast } from "sonner";
import type { BudgetAlert } from "@/features/budgets/alerts";

/** Toast shown when an entry pushes a category past 80% or 100% of its budget. */
export function useBudgetAlertToast() {
  const t = useTranslations("budgets");
  return useCallback(
    (alert: BudgetAlert | null | undefined) => {
      if (!alert) return;
      const message =
        alert.threshold === 100
          ? t("alertOver", { category: alert.categoryName, percent: alert.percent })
          : t("alertWarning", { category: alert.categoryName, percent: alert.percent });
      (alert.threshold === 100 ? toast.error : toast.warning)(message, { duration: 8000 });
    },
    [t],
  );
}

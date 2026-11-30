"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import type { ActionErrorCode } from "@/lib/action-result";

/** Translates an ActionResult error code into a user-facing message. */
export function useActionErrorMessage() {
  const t = useTranslations("errors");
  return useCallback(
    (error: ActionErrorCode, retryAfterSeconds?: number) =>
      error === "rate_limited" ? t("rate_limited", { seconds: retryAfterSeconds ?? 60 }) : t(error),
    [t],
  );
}

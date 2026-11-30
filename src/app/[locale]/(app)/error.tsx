"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className="flex flex-col items-center gap-4 rounded-card border bg-surface p-8 text-center">
      <p>{t("errors.unexpected")}</p>
      <Button onClick={reset}>{t("common.retry")}</Button>
    </div>
  );
}
